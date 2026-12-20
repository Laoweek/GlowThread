// The pinned old browser builds. setup.mjs downloads them, run.mjs launches them.
// All come from Playwright's CDN, which still serves the builds that old playwright-core releases
// pinned. Google's Mac_Arm snapshot bucket only goes back to r882387 (Chrome 92).
//
// chromium90 is close to the oldest engine GlowThread supports (client/scripts/targets.mjs:
// Chrome 87, Safari 14, Firefox 78), and lacks Array#at and Object.hasOwn, so it runs the
// polyfills (client/src/lib/polyfills.ts). The others are Baseline 2021: Chrome 96, Firefox 95
// and Safari 15.2, per web-platform-dx's baseline-browser-mapping. Playwright never built Safari
// 15.2's WebKit: webkit15 is the closest, the WebKit of playwright-core 1.15.2 (it reports
// Safari 15.0, but already has Array#at, Object.hasOwn and structuredClone from Safari 15.4).
// The Chromium builds run on macOS (Apple Silicon). firefox95 and webkit15 run in Docker: their
// macOS builds no longer start on current macOS.
//
// Chromium is driven by puppeteer-core 8, Firefox and WebKit by the playwright-core release that
// pinned the build: their protocols are patched into those builds and change between releases.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const CHROMIUM = ['chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'];
// Microsoft's Playwright image for playwright-core 1.15.2 (Ubuntu 20.04, linux/amd64), which also
// holds Node.js and the system libraries the Linux builds need. run.mjs runs it with Docker.
const LINUX_IMAGE = 'mcr.microsoft.com/playwright:v1.15.2-focal@sha256:d6d6919fe9878ad080e8b525029c0dacf8dc000732de35a604875d5aa790f6ac';

export const BROWSERS = {
  // playwright-core 1.10.0, the Chrome 90 branch point
  chromium90: {
    engine: 'chromium',
    version: '90.0.4430.0',
    url: 'https://cdn.playwright.dev/builds/chromium/857950/chromium-mac-arm64.zip',
    sha256: '32bca9f6e2d1aa871a323e07d0136bb5086d465bf44672d5dad261425823fddf',
    executable: CHROMIUM,
  },
  // playwright-core 1.15.2
  chromium96: {
    engine: 'chromium',
    version: '96.0.4641.0',
    url: 'https://cdn.playwright.dev/builds/chromium/920619/chromium-mac-arm64.zip',
    sha256: '39252f62941712df967b90e4dbdd01a5ba577e3b29f747a63655703cc3d1ec22',
    executable: CHROMIUM,
  },
  // playwright-core 1.18.1. Its macOS build cannot open its profile on current macOS: the Linux
  // build runs in the playwright-core 1.15.2 image (LINUX_IMAGE), which has its libraries.
  firefox95: {
    engine: 'firefox',
    driver: 'playwright-core-1.18',
    version: '95.0',
    url: 'https://cdn.playwright.dev/builds/firefox/1313/firefox-ubuntu-20.04.zip',
    sha256: 'd10185d29cb5c3ab539095528723e4a9c1fb56a21702632674538d010b666851',
    executable: ['firefox', 'firefox'],
    image: LINUX_IMAGE,
  },
  // playwright-core 1.15.2. Its macOS build's web process is killed at launch on current macOS:
  // this runs the Linux build that comes with the image.
  webkit15: {
    engine: 'webkit',
    driver: 'playwright-core-1.15',
    version: '15.0',
    image: LINUX_IMAGE,
    imageExecutable: '/ms-playwright/webkit-1550/pw_run.sh',
  },
};

export const CACHE_DIR = path.join(here, '.cache');

/**
 * The browser's folder in .cache/ (for a downloaded build) and where its executable is: on this
 * machine, or in the container for a browser that runs in an image (this folder is /harness there).
 */
export function install(name) {
  const browser = BROWSERS[name];
  if (!browser) {
    throw new Error(`Unknown browser ${name}. Pinned: ${Object.keys(BROWSERS).join(', ')}`);
  }
  const dir = path.join(CACHE_DIR, name);
  const downloaded = browser.url ? path.join(dir, ...browser.executable) : null;
  const executablePath = browser.imageExecutable
    ?? (browser.image ? path.posix.join('/harness/.cache', name, ...browser.executable) : downloaded);
  return { ...browser, dir, downloaded, executablePath };
}
