import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { registerStatusRoutes, ROUTE_PREFIX } from '../lib/status-http.js';

const manifest = {
  providerId: 'voice-live-local',
  voices: [
    { id: 'dmitri', names: { ru: 'Дмитрий', en: 'Dmitri' }, language: 'ru-RU', quality: 'medium-int8' },
    { id: 'denis', names: { ru: 'Денис', en: 'Denis' }, language: 'ru-RU', quality: 'medium-int8' },
  ],
};

async function fixture() {
  const routes = new Map();
  const calls = { retry: 0, cancel: 0, selected: [] };
  let selected = 'dmitri';
  let origin;
  const state = {
    phase: 'downloading', completedBytes: 1024, totalBytes: 4096, percent: 25, currentVoice: 'dmitri',
    readyVoices: [], canCancel: true, retryable: false, error: null, revision: 4,
  };
  const manager = {
    snapshot: () => ({ ...state, readyVoices: [...state.readyVoices] }),
    retry: () => { calls.retry += 1; return true; },
    cancel: () => { calls.cancel += 1; return true; },
  };
  const selection = {
    current: () => selected,
    select: async voice => { selected = voice; calls.selected.push(voice); },
  };
  const webServer = {
    getOrigin: () => origin,
    register(route) {
      if (routes.has(route.path)) throw new Error(`duplicate path ${route.path}`);
      routes.set(route.path, route);
      return () => { routes.delete(route.path); };
    },
  };
  const server = createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    const route = routes.get(pathname);
    if (route === undefined) { res.writeHead(404); res.end(); return; }
    const role = req.headers['x-test-role'];
    const peer = role === 'owner' ? { principal: { kind: 'owner' } } : role === 'viewer' ? { principal: { kind: 'viewer' } } : undefined;
    Promise.resolve(route.handler(req, res, peer)).catch(error => { res.writeHead(500); res.end(String(error)); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const dispose = registerStatusRoutes(webServer, { manager, manifest, version: '0.1.0', selection });
  return {
    origin, routes, state, calls, dispose,
    async close() { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); },
  };
}

test('status requires an owner, returns a detached progress snapshot and a control capability', async () => {
  const f = await fixture();
  try {
    const anonymous = await fetch(`${f.origin}${ROUTE_PREFIX}/status`);
    assert.equal(anonymous.status, 403);
    const viewer = await fetch(`${f.origin}${ROUTE_PREFIX}/status`, { headers: { 'x-test-role': 'viewer' } });
    assert.equal(viewer.status, 403);
    const response = await fetch(`${f.origin}${ROUTE_PREFIX}/status`, { headers: { 'x-test-role': 'owner' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    const body = await response.json();
    assert.equal(body.version, '0.1.0');
    assert.equal(body.providerId, 'voice-live-local');
    assert.equal(body.phase, 'downloading');
    assert.equal(body.percent, 25);
    assert.equal(body.completedBytes, 1024);
    assert.equal(body.totalBytes, 4096);
    assert.equal(body.selectedVoice, 'dmitri');
    assert.match(body.controlToken, /^[0-9a-f]{64}$/);
    assert.deepEqual(body.voices.map(voice => voice.id), ['dmitri', 'denis']);
    assert.equal('cacheDir' in body, false);
    const wrongMethod = await fetch(`${f.origin}${ROUTE_PREFIX}/status`, { method: 'POST', headers: { 'x-test-role': 'owner' } });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get('allow'), 'GET');
  } finally { await f.dispose(); await f.close(); }
});

test('control routes require POST, an owner, the capability token, and same origin', async () => {
  const f = await fixture();
  try {
    const status = await (await fetch(`${f.origin}${ROUTE_PREFIX}/status`, { headers: { 'x-test-role': 'owner' } })).json();
    const token = status.controlToken;
    const request = (action, headers = {}, method = 'POST') => fetch(`${f.origin}${ROUTE_PREFIX}/${action}`, { method, headers });
    assert.equal((await request('retry', { 'x-voice-live-control': token })).status, 403, 'owner is required');
    assert.equal((await request('retry', { 'x-test-role': 'viewer', 'x-voice-live-control': token })).status, 403);
    assert.equal((await request('retry', { 'x-test-role': 'owner' })).status, 403);
    assert.equal((await request('retry', { 'x-test-role': 'owner', 'x-voice-live-control': 'f'.repeat(64) })).status, 403);
    const wrongOrigin = await request('retry', { 'x-test-role': 'owner', 'x-voice-live-control': token, origin: 'https://attacker.example' });
    assert.equal(wrongOrigin.status, 403);
    assert.equal((await wrongOrigin.json()).error, 'origin-rejected');
    assert.equal(f.calls.retry, 0);
    assert.equal((await request('retry', { 'x-test-role': 'owner', 'x-voice-live-control': token }, 'GET')).status, 405);

    const retry = await request('retry', { 'x-test-role': 'owner', 'x-voice-live-control': token, origin: f.origin });
    const retryBody = await retry.json();
    assert.equal(retry.status, 202, JSON.stringify(retryBody));
    assert.deepEqual(retryBody, { accepted: true, action: 'retry' });
    assert.equal(f.calls.retry, 1);
    const cancel = await request('cancel', { 'x-test-role': 'owner', 'x-voice-live-control': token });
    assert.equal(cancel.status, 202);
    assert.equal(f.calls.cancel, 1);
  } finally { await f.dispose(); await f.close(); }
});

test('voice selection validates its bounded JSON body and persists through the DSH registry', async () => {
  const f = await fixture();
  try {
    const token = (await (await fetch(`${f.origin}${ROUTE_PREFIX}/status`, { headers: { 'x-test-role': 'owner' } })).json()).controlToken;
    const choose = (body, extra = {}) => fetch(`${f.origin}${ROUTE_PREFIX}/select-voice`, {
      method: 'POST',
      headers: { 'x-test-role': 'owner', 'x-voice-live-control': token, 'content-type': 'application/json', ...extra },
      body,
    });
    assert.equal((await choose('{bad')).status, 400);
    assert.equal((await choose(JSON.stringify({ voice: 'silero' }))).status, 400);
    assert.equal((await choose(JSON.stringify({ voice: 'denis' }), { origin: 'https://attacker.example' })).status, 403);
    const accepted = await choose(JSON.stringify({ voice: 'denis' }), { origin: f.origin });
    assert.equal(accepted.status, 200);
    assert.deepEqual(await accepted.json(), { voice: 'denis' });
    assert.deepEqual(f.calls.selected, ['denis']);
    const refreshed = await (await fetch(`${f.origin}${ROUTE_PREFIX}/status`, { headers: { 'x-test-role': 'owner' } })).json();
    assert.equal(refreshed.selectedVoice, 'denis');
  } finally { await f.dispose(); await f.close(); }
});

test('disposal removes every status route and a registration collision rolls back earlier routes', async () => {
  const f = await fixture();
  await f.dispose();
  try {
    for (const path of ['status', 'retry', 'cancel', 'select-voice']) {
      assert.equal((await fetch(`${f.origin}${ROUTE_PREFIX}/${path}`, { headers: { 'x-test-role': 'owner' } })).status, 404);
    }
  } finally { await f.close(); }

  const registered = [];
  let calls = 0;
  const colliding = {
    register() {
      calls += 1;
      if (calls === 2) throw new Error('collision');
      registered.push('route');
      return () => registered.pop();
    },
  };
  assert.throws(() => registerStatusRoutes(colliding, { manager: { snapshot: () => ({}) }, manifest, version: '0.1.0' }), /collision/);
  assert.deepEqual(registered, []);
});
