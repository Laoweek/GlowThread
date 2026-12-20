// Loads a page in an old browser (browsers.mjs) and reports what broke.
//
// Setup, once, from this folder:
//   pnpm install      puppeteer-core 8.0.0 for Chromium, old playwright-core releases for the others
//   pnpm run setup    downloads the pinned macOS arm64 builds (~100 MB each) into .cache/
// webkit15 runs in Docker instead (linux/amd64, emulated on Apple silicon): the first run pulls
// its image, and the dev stack must be up, because the container joins its network.
//
// Run:
//   node run.mjs <url> [--browser chromium90] [--width 1440 --height 900] [--mobile] [--dpr 2]
//                [--out shot.png] [--scenario examples/scroll-bottom.mjs] [--ua "..."]
//                [--cookies cookies.json] [--dark]
//
//   --browser    a name from browsers.mjs (default chromium90)
//   --mobile     390x844 at 2x with touch. In Chromium, also an Android WebView user agent.
//   --ua         replaces the user agent (default: the browser's, without "Headless")
//   --cookies    JSON array of cookie objects (name, value, url). Cookies without url or domain
//                get <url>.
//   --dark       emulates prefers-color-scheme: dark
//   --scenario   module whose default export is `async function (page, helpers)`.
//                page has the puppeteer API, or for Firefox and WebKit the part of it the
//                scenarios use (playwrightPage below).
//                helpers = { sleep(ms), screenshot(path), viewport(path), options }. Its return
//                value is printed as scenarioResult. If it throws, the exit code is 1.
//                screenshot() takes the full page, viewport() what is on screen (on a desktop
//                viewport, at the host display's pixel ratio: 2x on a Retina Mac).
//
// Prints JSON: { browser, browserVersion, userAgent, consoleErrors, pageErrors, scenarioResult,
// screenshot }. The full-page screenshot is taken after the scenario, even when it throws.
// In it, fixed elements (such as Citizen's mobile bottom bar) are drawn where they sit in the
// current viewport, which can be mid-image on long pages. Use helpers.viewport() in a
// scenario to see them as a reader would.
// Prefer helpers.viewport() to page.screenshot(): puppeteer 8 always captures with
// captureBeyondViewport, which makes Chromium 90 re-match media queries and restart any CSS
// animation whose name changes at a breakpoint, so the shot shows it at its first frames.
//
// Example:
//   node run.mjs http://localhost:8151/wiki/Sandbox --browser firefox95 --mobile --out shots/sandbox-mobile.png
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import puppeteer from 'puppeteer-core';
import { install } from './browsers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    browser: { type: 'string', default: 'chromium90' },
    width: { type: 'string' },
    height: { type: 'string' },
    dpr: { type: 'string' },
    mobile: { type: 'boolean', default: false },
    out: { type: 'string', default: 'shot.png' },
    scenario: { type: 'string' },
    ua: { type: 'string' },
    cookies: { type: 'string' },
    dark: { type: 'boolean', default: false },
  },
});

const url = positionals[0];
if (!url) {
  console.error('Usage: node run.mjs <url> [--browser name --width N --height N --mobile --dpr N --out shot.png --scenario file.mjs --ua "..." --cookies file.json --dark]');
  process.exit(2);
}
const target = install(options.browser);
if (target.url && !existsSync(target.downloaded)) {
  console.error(`${options.browser} is not installed. Run \`pnpm install && pnpm run setup\` in this folder first.`);
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const viewport = {
  width: Number(options.width ?? (options.mobile ? 390 : 1440)),
  height: Number(options.height ?? (options.mobile ? 844 : 900)),
  deviceScaleFactor: Number(options.dpr ?? (options.mobile ? 2 : 1)),
};
const cookies = options.cookies
  ? JSON.parse(await readFile(options.cookies, 'utf8')).map((cookie) => (cookie.url || cookie.domain ? cookie : { ...cookie, url }))
  : [];

const consoleErrors = [];
const pageErrors = [];
function listen(page) {
  page.on('console', (message) => {
    if (message.type() === 'error') {
      const { url: source, lineNumber } = message.location();
      consoleErrors.push({ text: message.text(), source, line: lineNumber });
    }
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
}

/** Chromium with puppeteer-core 8. */
async function openChromium() {
  const browser = await puppeteer.launch({ executablePath: target.executablePath, headless: true, args: ['--disable-gpu'] });
  const browserVersion = await browser.version();
  const page = await browser.newPage();
  listen(page);
  const chromeVersion = browserVersion.split('/')[1];
  const userAgent =
    options.ua ??
    (options.mobile
      ? `Mozilla/5.0 (Linux; Android 11; Pixel 5 Build/RQ3A.211001.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/${chromeVersion} Mobile Safari/537.36`
      : (await browser.userAgent()).replace('HeadlessChrome/', 'Chrome/'));
  await page.setUserAgent(userAgent);
  await page.setViewport({ ...viewport, isMobile: options.mobile, hasTouch: options.mobile });
  if (options.dark) {
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  }
  if (cookies.length) {
    await page.setCookie(...cookies);
  }
  return {
    browserVersion,
    page,
    viewportShot: async (file) => {
      const cdp = await page.target().createCDPSession();
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await cdp.detach();
      await writeFile(file, Buffer.from(data, 'base64'));
    },
    close: () => browser.close(),
  };
}

/** Firefox and WebKit with the playwright-core release that pinned the build. */
async function openPlaywright() {
  const engine = require(target.driver)[target.engine];
  let browser;
  let stopContainer = () => {};
  if (target.image) {
    const { wsEndpoint, stop } = await startContainer();
    stopContainer = stop;
    browser = await engine.connect({ wsEndpoint });
  } else {
    browser = await engine.launch({ executablePath: target.executablePath });
  }
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.deviceScaleFactor,
    // Firefox has no mobile emulation
    isMobile: target.engine === 'firefox' ? undefined : options.mobile,
    hasTouch: options.mobile,
    userAgent: options.ua,
    colorScheme: options.dark ? 'dark' : 'light',
  });
  if (cookies.length) {
    await context.addCookies(cookies);
  }
  const page = await context.newPage();
  listen(page);
  return {
    browserVersion: `${target.engine}/${browser.version()}`,
    page: playwrightPage(page),
    viewportShot: (file) => page.screenshot({ path: file }),
    close: async () => {
      await browser.close();
      stopContainer();
    },
  };
}

/**
 * The puppeteer calls the scenarios make, on a Playwright page. Puppeteer's waitForSelector
 * waits for the element to exist, Playwright's for it to be visible; waitForFunction takes the
 * options before the argument in puppeteer, after it in Playwright.
 */
function playwrightPage(page) {
  const waitUntil = (value) => (value === 'networkidle0' || value === 'networkidle2' ? 'networkidle' : value);
  return {
    $: (selector) => page.$(selector),
    $$: (selector) => page.$$(selector),
    $eval: (selector, fn, arg) => page.$eval(selector, fn, arg),
    click: (selector, clickOptions) => page.click(selector, clickOptions),
    evaluate: (fn, arg) => page.evaluate(fn, arg),
    goBack: (navOptions = {}) => page.goBack({ ...navOptions, waitUntil: waitUntil(navOptions.waitUntil) }),
    goto: (to, navOptions = {}) => page.goto(to, { ...navOptions, waitUntil: waitUntil(navOptions.waitUntil) }),
    keyboard: page.keyboard,
    screenshot: (shotOptions) => page.screenshot(shotOptions),
    url: () => page.url(),
    waitForFunction: (fn, waitOptions = {}, arg) => page.waitForFunction(fn, arg, { timeout: waitOptions.timeout }),
    waitForSelector: (selector, waitOptions = {}) =>
      page.waitForSelector(selector, { timeout: waitOptions.timeout, state: waitOptions.visible ? 'visible' : 'attached' }),
  };
}

/**
 * The image's browser behind a Playwright server, in a container on the dev stack's network.
 * The container sees this folder read-only, for playwright-core and linux-server.cjs.
 */
async function startContainer() {
  const name = `glowthread-old-${options.browser}-${process.pid}`;
  const port = '9315';
  const docker = spawn(
    'docker',
    [
      'run', '--rm', '--init', '--name', name, '--platform', 'linux/amd64',
      '--network', 'glowthread_default', '-p', `127.0.0.1:${port}:${port}`,
      '-v', `${here}:/harness:ro`, target.image,
      'node', '/harness/linux-server.cjs', `/harness/node_modules/${target.driver}`, target.engine, target.executablePath, port,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] }
  );
  const stop = () => execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
  for await (const line of createInterface({ input: docker.stdout })) {
    if (line.startsWith('ready ')) {
      return { wsEndpoint: `ws://127.0.0.1:${port}/${target.engine}`, stop };
    }
  }
  throw new Error(`The ${target.image} container stopped before its browser was ready`);
}

const session = target.engine === 'chromium' ? await openChromium() : await openPlaywright();
let exitCode = 0;
try {
  const { page } = session;
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 60_000 });
  let scenarioResult = null;
  if (options.scenario) {
    const { default: scenario } = await import(pathToFileURL(path.resolve(options.scenario)).href);
    const helpers = {
      sleep,
      screenshot: (file) => page.screenshot({ path: file, fullPage: true }),
      viewport: session.viewportShot,
      options,
    };
    try {
      scenarioResult = (await scenario(page, helpers)) ?? null;
    } catch (error) {
      scenarioResult = { error: error.message, stack: error.stack };
      exitCode = 1;
    }
  }

  await mkdir(path.dirname(path.resolve(options.out)), { recursive: true });
  await page.screenshot({ path: options.out, fullPage: true });

  const report = {
    browser: options.browser,
    browserVersion: session.browserVersion,
    userAgent: await page.evaluate(() => navigator.userAgent),
    consoleErrors,
    pageErrors,
    scenarioResult,
    screenshot: path.resolve(options.out),
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await session.close();
}
process.exit(exitCode);
