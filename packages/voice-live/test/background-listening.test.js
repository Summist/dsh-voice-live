import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const client = await readFile(new URL('../client.js', import.meta.url), 'utf8');

test('continuous wake capture is driven by audio callbacks instead of throttled timers', () => {
  const start = client.indexOf('const startWake = async () => {');
  const end = client.indexOf('const openSettings = async () => {', start);
  assert.ok(start > 0 && end > start, 'startWake is present');
  const wake = client.slice(start, end);
  assert.doesNotMatch(wake, /\bsetInterval\s*\(/);
  assert.doesNotMatch(wake, /\bsetTimeout\s*\(/);
  assert.match(wake, /processor\.onaudioprocess = event => \{/);
  assert.match(wake, /capture\.queue\.push\(pcm16Bytes\(chunk\)\)\s+void flushWake\(\)/);
  assert.match(wake, /capture\.queue\.reduce\(\(sum, part\) => sum \+ part\.length, 0\) < capture\.minBytes/);
});

test('wake responses refresh status by revision and completion without relying on the polling timer', () => {
  const start = client.indexOf('const flushWake = async () => {');
  const end = client.indexOf('processor.onaudioprocess = event => {', start);
  assert.ok(start > 0 && end > start, 'flushWake is present');
  const flush = client.slice(start, end);
  assert.match(flush, /answer\.revision !== statusRevisionRef\.current/);
  assert.match(flush, /answer\.completed \|\| changed/);
  assert.match(flush, /await fetch\(`\$\{BASE\}\/status`/);
  assert.match(flush, /setSnap\(\{ data: latest, offline: false \}\)/);
  assert.match(client, /statusRevisionRef\.current = data\.revision \?\? null/);
});
