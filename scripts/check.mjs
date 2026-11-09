import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
if (manifest.version !== pkg.version || manifest.version !== lock.version || manifest.version !== lock.packages[''].version) {
  throw new Error('manifest.json, package.json and package-lock.json versions must match');
}

async function* scripts(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* scripts(path);
    else if (entry.isFile() && /\.(?:js|mjs)$/.test(entry.name)) yield path;
  }
}

let count = 0;
for (const directory of ['content', 'popup', 'scripts', 'tests']) {
  for await (const path of scripts(join(root, directory))) {
    const result = spawnSync(process.execPath, ['--check', path], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Syntax check failed: ${relative(root, path)}`);
    count++;
  }
}
const config = spawnSync(process.execPath, ['--check', join(root, 'playwright.config.js')], { stdio: 'inherit' });
if (config.error) throw config.error;
if (config.status !== 0) throw new Error('Syntax check failed: playwright.config.js');
console.log(`Checked ${count + 1} JavaScript files and synchronized version ${manifest.version}.`);
