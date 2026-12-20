// Downloads the pinned old browser builds (browsers.mjs) into .cache/. Linux builds run in
// Docker, but are unpacked here like the others.
//   node setup.mjs                  all of them, about 100 MB each
//   node setup.mjs firefox95 ...    only these
// Each archive is untrusted: it is saved into its own empty directory, checked against the
// pinned SHA-256, and unpacked with ditto. Nothing from it runs except the browser.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { BROWSERS, CACHE_DIR, install } from './browsers.mjs';

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  console.error(
    `The pinned builds are for macOS on Apple Silicon. This machine is ${process.platform}-${process.arch}.`
  );
  process.exit(1);
}

const names = process.argv.slice(2);
for (const name of names.length ? names : Object.keys(BROWSERS)) {
  const browser = install(name);
  if (!browser.url) {
    console.log(`${name} comes with ${browser.image}, which run.mjs pulls`);
    continue;
  }
  if (!existsSync(browser.downloaded)) {
    const downloadDir = path.join(CACHE_DIR, `download-${name}`);
    const zipPath = path.join(downloadDir, 'browser.zip');
    await rm(downloadDir, { recursive: true, force: true });
    await mkdir(downloadDir, { recursive: true });

    console.log(`Downloading ${name} (${browser.version}) from ${browser.url}`);
    const response = await fetch(browser.url);
    if (!response.ok) {
      throw new Error(`Download failed: HTTP ${response.status} for ${browser.url}`);
    }
    await pipeline(Readable.fromWeb(response.body), createWriteStream(zipPath));

    const sha256 = createHash('sha256').update(await readFile(zipPath)).digest('hex');
    if (sha256 !== browser.sha256) {
      throw new Error(`SHA-256 mismatch, not unpacking ${zipPath}: got ${sha256}, want ${browser.sha256}`);
    }

    // Unpack next to the final location, then rename, so a failed unpack never looks installed.
    const partialDir = `${browser.dir}.partial`;
    await rm(partialDir, { recursive: true, force: true });
    await rm(browser.dir, { recursive: true, force: true });
    execFileSync('/usr/bin/ditto', ['-x', '-k', zipPath, partialDir]);
    await rename(partialDir, browser.dir);
    await rm(downloadDir, { recursive: true, force: true });
  }
  console.log(`${name} ready at ${browser.downloaded}`);
}
