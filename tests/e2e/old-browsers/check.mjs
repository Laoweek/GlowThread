// Runs every scenario in every pinned old browser (browsers.mjs) against the dev wiki, or only
// the browsers named. Fails when a scenario throws, or when the page logs a console error or
// throws. Reports, screenshots and the session cookies it needs go to shots/ and .cache/.
//   node check.mjs                      all browsers
//   node check.mjs firefox95 webkit15   only these
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { BROWSERS } from './browsers.mjs';
import { WIKI } from '../lib/wiki.mjs';

const SCENARIOS = {
  reader: { page: 'Sourdough_starter', skin: 'vector' },
  theming: { page: 'Sourdough_starter', skin: 'vector-2022' },
  writer: { page: 'Sandbox', skin: 'vector', user: 'Alice' },
  admin: { page: 'Special:GlowThread/queue', skin: 'vector', user: 'Moderator', query: '&tab=all' },
};

const browsers = process.argv.slice(2);
const users = [...new Set(Object.values(SCENARIOS).map((s) => s.user).filter(Boolean))];
const cookieFiles = users.map((user) => execFileSync('node', ['login-cookies.mjs', user], { encoding: 'utf8' }).trim());
mkdirSync('shots', { recursive: true });

const rows = [];
try {
  for (const browser of browsers.length ? browsers : Object.keys(BROWSERS)) {
    for (const [name, s] of Object.entries(SCENARIOS)) {
      const url = `${WIKI}/index.php?title=${encodeURIComponent(s.page)}${s.query || ''}&useskin=${s.skin}`;
      const args = ['run.mjs', url, '--browser', browser, '--scenario', `scenarios/${name}.mjs`, '--out', `shots/${browser}-${name}.png`];
      if (s.user) args.push('--cookies', `.cache/${s.user}.cookies.json`);
      const run = spawnSync('node', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
      writeFileSync(`shots/${browser}-${name}.json`, run.stdout);
      let report = null;
      try {
        report = JSON.parse(run.stdout);
      } catch {
        // no report: run.mjs failed before the page loaded
      }
      const problems = [];
      if (!report) problems.push(`no report (exit code ${run.status})`);
      else {
        if (report.scenarioResult?.error) problems.push(report.scenarioResult.error);
        for (const e of report.pageErrors) problems.push('page error: ' + e);
        for (const e of report.consoleErrors) problems.push('console error: ' + e.text);
      }
      rows.push({ browser, version: report?.browserVersion ?? '?', scenario: name, ok: !problems.length && run.status === 0, problems });
      console.log(`${rows.at(-1).ok ? 'ok  ' : 'FAIL'} ${browser} ${name}${problems.length ? ': ' + problems.join(' | ') : ''}`);
    }
  }
} finally {
  for (const file of cookieFiles) rmSync(file, { force: true });
}

console.log('\n' + rows.map((r) => `${r.ok ? 'ok  ' : 'FAIL'}  ${r.browser.padEnd(11)} ${r.version.padEnd(30)} ${r.scenario}`).join('\n'));
const failed = rows.filter((r) => !r.ok).length;
console.log(`\n${rows.length - failed} passed, ${failed} failed. Reports and screenshots: shots/`);
process.exit(failed ? 1 : 0);
