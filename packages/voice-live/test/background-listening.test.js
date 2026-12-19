import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const client = await readFile(new URL('../client.js', import.meta.url), 'utf8');

test('continuous wake capture is driven by audio callbacks instead of throttled timers', () => {
  const start = client.indexOf('const wakeController = (() => {');
  const end = client.indexOf('function VoiceControl(props)', start);
  assert.ok(start > 0 && end > start, 'module-level wake controller is present');
  const runtime = client.slice(start, end);
  assert.doesNotMatch(runtime, /\bsetInterval\s*\(/);
  assert.doesNotMatch(runtime, /\bsetTimeout\s*\(/);
  assert.match(runtime, /processor\.onaudioprocess = event => \{/);
  assert.match(runtime, /current\.queue\.push\(pcm16Bytes\(chunk\)\)\s+void flushWake\(\)/);
  assert.match(runtime, /current\.queue\.reduce\(\(sum, part\) => sum \+ part\.length, 0\) < current\.minBytes/);
});

test('wake responses refresh status by revision and completion without relying on the polling timer', () => {
  const start = client.indexOf('const wakeController = (() => {');
  const end = client.indexOf('function VoiceControl(props)', start);
  assert.ok(start > 0 && end > start, 'flushWake is present');
  const flush = client.slice(start, end);
  assert.match(flush, /answer\.revision !== current\.revision/);
  assert.match(flush, /answer\.completed \|\| changed/);
  assert.match(flush, /await fetch\(`\$\{BASE\}\/status`/);
  assert.match(flush, /snapHandlers\.get\(sessionId\)\?\.\(latest\)/);
  assert.match(client, /statusRevisionRef\.current = data\.revision \?\? null/);
});

test('one persistent controller outlives tab views and detaches only when Host reassigns the microphone', () => {
  const start = client.indexOf('const wakeController = (() => {');
  const end = client.indexOf('function VoiceControl(props)', start);
  const runtime = client.slice(start, end);
  assert.match(runtime, /let capture = null/, 'capture lives outside a React component');
  assert.match(runtime, /answer\.armed === false && answer\.completed === undefined/);
  assert.match(runtime, /await stop\(\{ disarm: false \}\)/);
  const component = client.slice(end, client.indexOf('return {\n      inject:', end));
  assert.doesNotMatch(component, /wakeRef/);
  assert.match(client, /wakeBoundElsewhere:/);
  assert.match(component, /wakeOwnerId === sessionId/);
});
