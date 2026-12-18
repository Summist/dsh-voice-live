#!/usr/bin/env node
/** Run each plugin package's tests from its own directory so pinned native dependencies resolve normally. */
import { readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const packages = ['voice-live-tts', 'voice-live'];
let failed = false;
for (const name of packages) {
  const directory = join(root, 'packages', name);
  const testDirectory = join(directory, 'test');
  if (!existsSync(testDirectory)) { console.error(`Missing test directory: ${name}`); failed = true; continue; }
  const files = readdirSync(testDirectory).filter(file => file.endsWith('.test.js')).sort().map(file => join('test', file));
  if (files.length === 0) { console.error(`No tests found in ${name}`); failed = true; continue; }
  console.log(`\n▶ ${name}: ${files.length} test files`);
  const result = spawnSync(process.execPath, ['--test', ...files], { cwd: directory, stdio: 'inherit' });
  if (result.error !== undefined) { console.error(result.error.message); failed = true; }
  else if (result.status !== 0) failed = true;
}
const docs = spawnSync(process.execPath, [join(root, 'scripts', 'check-docs.mjs')], { cwd: root, stdio: 'inherit' });
if (docs.error !== undefined) { console.error(docs.error.message); failed = true; }
else if (docs.status !== 0) failed = true;
process.exitCode = failed ? 1 : 0;
