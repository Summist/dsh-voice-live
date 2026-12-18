#!/usr/bin/env node
/** Verify local Markdown links and reject accidental CJK characters in the project-owned documentation. */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ignored = new Set(['.git', 'node_modules', '.dsh', 'dist', 'lib']);
function markdown(directory) {
  const result = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.github') continue;
    if (ignored.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...markdown(path));
    else if (extname(entry.name).toLowerCase() === '.md') result.push(path);
  }
  return result;
}
let localLinks = 0, errors = 0;
const files = markdown(root);
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const rel = relative(root, file).replaceAll('\\', '/');
  const body = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
  if (/[\u3400-\u9fff]/.test(body)) { console.error(`${rel}: unexpected CJK text in project documentation`); errors += 1; }
  for (const match of body.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    let target = match[1].trim();
    if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1);
    if (/^(https?:|mailto:|data:|#)/i.test(target)) continue;
    if (/^[a-zA-Z]:[\\/]/.test(target)) continue; // explicit host-absolute links are not repository links
    target = target.split('#')[0].split('?')[0];
    if (target.length === 0) continue;
    localLinks += 1;
    let decoded;
    try { decoded = decodeURIComponent(target); } catch { console.error(`${rel}: malformed URL encoding in ${match[0]}`); errors += 1; continue; }
    const destination = resolve(dirname(file), decoded);
    if (!existsSync(destination)) { console.error(`${rel}: broken local link ${target}`); errors += 1; continue; }
    if (decoded.endsWith('/') && !statSync(destination).isDirectory()) { console.error(`${rel}: ${target} should name a directory`); errors += 1; }
  }
}
console.log(`Docs: ${files.length} Markdown files, ${localLinks} local links, ${errors} errors`);
process.exitCode = errors === 0 ? 0 : 1;
