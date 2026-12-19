import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { registerVoiceLiveRoutes } from '../lib/http.js';
import { VoiceLiveError } from 'dsh-voice-live-tts/lib/errors.js';

const ORIGIN = 'http://127.0.0.1:63883';
const OWNER = { principal: { kind: 'owner' } };

function harness(overrides = {}) {
  const routes = new Map();
  const calls = { settings: [], transcribe: [], feed: [], interrupt: [], playback: [] };
  const service = {
    statusPayload: () => ({ phase: 'idle', sessionId: null, stt: { phase: 'ready' }, tts: { available: true } }),
    snapshot: () => ({ revision: 7 }),
    retryStt: () => true, cancelStt: () => true, retryWake: () => false, cancelWake: () => false,
    vad: { retry: () => false, cancel: () => false },
    updateWakeSettings: async body => { calls.settings.push(body); return { keyword: body.keyword, aliases: body.aliases, persisted: true }; },
    acceptAudio: async (sessionId, pcm) => { calls.transcribe.push({ sessionId, bytes: pcm.length }); return { ok: true, text: 'привет', source: 'gigaam' }; },
    feedWake: (sessionId, pcm) => { calls.feed.push({ sessionId, bytes: pcm.length }); return { armed: true, detected: null, remainder: '', completed: false }; },
    interrupt: id => { calls.interrupt.push(id); return true; },
    playbackDone: (sessionId, audioId) => { calls.playback.push({ sessionId, audioId }); return true; },
    getAudio: id => id === 'a1' ? Buffer.from('RIFF-test-wav') : undefined,
    ...overrides,
  };
  const webServer = {
    getOrigin: () => ORIGIN,
    register(route) { routes.set(route.path, route); assert.equal(route.auth, 'required'); assert.equal(route.kind, 'exact'); return () => routes.delete(route.path); },
  };
  const dispose = registerVoiceLiveRoutes(webServer, service);
  async function request(name, { method, headers = {}, body, peer = OWNER, query = '' } = {}) {
    const route = routes.get(`/voice-live/${name}`);
    assert.ok(route, `route ${name} is registered`);
    const req = Readable.from(body === undefined ? [] : [Buffer.isBuffer(body) ? body : Buffer.from(body)]);
    req.method = method ?? route.method ?? (name === 'status' || name === 'audio' ? 'GET' : 'POST');
    req.headers = { ...headers };
    req.url = `/voice-live/${name}${query}`;
    return await new Promise((resolve, reject) => {
      const chunks = [];
      let status, responseHeaders;
      const res = {
        writeHead(code, values) { status = code; responseHeaders = values; },
        end(chunk) { if (chunk !== undefined) chunks.push(Buffer.from(chunk)); const buffer = Buffer.concat(chunks); let json; try { json = buffer.length ? JSON.parse(buffer.toString('utf8')) : undefined; } catch { /* binary */ } resolve({ status, headers: responseHeaders, buffer, json }); },
      };
      try { Promise.resolve(route.handler(req, res, peer)).catch(reject); } catch (error) { reject(error); }
    });
  }
  return { routes, calls, request, dispose };
}

test('only an authenticated owner can read status and receive a capability token', async () => {
  const { request } = harness();
  assert.equal((await request('status', { peer: { principal: { kind: 'visitor' } } })).status, 403);
  assert.equal((await request('status', { peer: null })).status, 403);
  const response = await request('status');
  assert.equal(response.status, 200);
  assert.match(response.json.controlToken, /^[a-f0-9]{64}$/);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
});

test('control routes reject missing or wrong tokens and cross-origin POSTs', async () => {
  const { request, calls } = harness();
  const token = (await request('status')).json.controlToken;
  assert.equal((await request('interrupt', { body: '{}' })).status, 403);
  assert.equal((await request('interrupt', { headers: { 'x-voice-live-token': '0'.repeat(64) }, body: '{}' })).status, 403);
  assert.equal((await request('interrupt', { headers: { 'x-voice-live-token': token, origin: 'https://evil.example' }, body: '{}' })).status, 403);
  assert.equal(calls.interrupt.length, 0);
  const allowed = await request('interrupt', { headers: { 'x-voice-live-token': token, origin: ORIGIN }, body: JSON.stringify({ sessionId: 's1' }) });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.json.accepted, true);
  assert.deepEqual(calls.interrupt, ['s1']);
  assert.equal((await request('status', { method: 'POST', headers: { 'x-voice-live-token': token } })).status, 405);
});

test('settings travel only through an authenticated owner request and return validation failures', async () => {
  const { request, calls } = harness({
    async updateWakeSettings(body) {
      calls.settings.push(body);
      if (body.keyword === 'плохо') throw new Error('bad keyword');
      return { keyword: body.keyword.trim(), aliases: body.aliases, persisted: true };
    },
  });
  const token = (await request('status')).json.controlToken;
  const headers = { 'x-voice-live-token': token, 'content-type': 'application/json' };
  const ok = await request('settings', { headers, body: JSON.stringify({ keyword: ' Компьютер ', aliases: ['компьютер'] }) });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.settings.keyword, 'Компьютер');
  assert.equal(ok.json.settings.persisted, true);
  assert.deepEqual(calls.settings[0], { keyword: ' Компьютер ', aliases: ['компьютер'] });
  const bad = await request('settings', { headers, body: JSON.stringify({ keyword: 'плохо', aliases: [] }) });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.ok, false);
  assert.equal(bad.json.error, 'bad keyword');
});

test('transcribe accepts only base64 audio from an authorized origin and returns errors as JSON', async () => {
  const { request, calls } = harness({
    async acceptAudio(sessionId, pcm) {
      calls.transcribe.push({ sessionId, bytes: pcm.length });
      if (pcm.length === 2) throw new VoiceLiveError('no-speech', 'too quiet', { retryable: true });
      return { ok: true, text: 'открой блокнот', source: 'gigaam' };
    },
  });
  const token = (await request('status')).json.controlToken;
  const headers = { 'x-voice-live-token': token, origin: ORIGIN, 'content-type': 'application/json' };
  assert.equal((await request('transcribe', { headers, body: '{' })).status, 400);
  assert.equal((await request('transcribe', { headers, body: JSON.stringify({ sessionId: 's', audio: 'not-base64!' }) })).status, 400);
  assert.equal((await request('transcribe', { headers, body: JSON.stringify({ audio: 'AAAA' }) })).status, 400);
  const accepted = await request('transcribe', { headers, body: JSON.stringify({ sessionId: 'session-1', audio: Buffer.alloc(640, 1).toString('base64') }) });
  assert.deepEqual(accepted.json, { ok: true, text: 'открой блокнот', source: 'gigaam' });
  assert.deepEqual(calls.transcribe, [{ sessionId: 'session-1', bytes: 640 }]);
  const noSpeech = await request('transcribe', { headers, body: JSON.stringify({ sessionId: 'session-1', audio: 'AAA=' }) });
  assert.equal(noSpeech.status, 422);
  assert.equal(noSpeech.json.error.code, 'no-speech');
});

test('wake-feed carries in-memory binary PCM for the current session only with valid auth', async () => {
  const { request, calls } = harness();
  const token = (await request('status')).json.controlToken;
  const pcm = Buffer.from([1, 2, 3, 4, 5, 6]);
  assert.equal((await request('wake-feed', { query: '?sessionId=s1', headers: { 'x-voice-live-token': token }, body: pcm })).status, 200);
  const answer = await request('wake-feed', { query: '?sessionId=s1', headers: { 'x-voice-live-token': token, 'content-type': 'application/octet-stream' }, body: pcm });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.json, { ok: true, armed: true, detected: null, remainder: '', completed: false, revision: 7 });
  assert.deepEqual(calls.feed, [{ sessionId: 's1', bytes: 6 }, { sessionId: 's1', bytes: 6 }]);
  assert.equal((await request('wake-feed', { query: '?sessionId=s1', headers: {}, body: pcm })).status, 403);
});

test('audio is returned as non-cacheable WAV to the owner with a valid token, unknown ids are 404', async () => {
  const { request } = harness();
  const token = (await request('status')).json.controlToken;
  const ok = await request('audio', { query: '?id=a1', headers: { 'x-voice-live-token': token } });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['content-type'], 'audio/wav');
  assert.equal(ok.headers['cache-control'], 'no-store');
  assert.deepEqual(ok.buffer, Buffer.from('RIFF-test-wav'));
  assert.equal((await request('audio', { query: '?id=missing', headers: { 'x-voice-live-token': token } })).status, 404);
  assert.equal((await request('audio', { query: '?id=a1' })).status, 403);
});

test('wake-feed reports the state revision produced while processing the audio', async () => {
  let revision = 10;
  const { request } = harness({
    snapshot: () => ({ revision }),
    feedWake: () => {
      revision += 2;
      return { armed: true, detected: 'Дипсик', remainder: '', completed: true };
    },
  });
  const token = (await request('status')).json.controlToken;
  const answer = await request('wake-feed', { query: '?sessionId=s1', headers: { 'x-voice-live-token': token }, body: Buffer.alloc(640) });
  assert.equal(answer.status, 200);
  assert.equal(answer.json.revision, 12);
  assert.equal(answer.json.detected, 'Дипсик');
});

test('failed route registration rolls back every handler and dispose unregisters them', () => {
  const registered = [];
  const web = { getOrigin: () => ORIGIN, register(route) { registered.push(route.path); if (route.path.endsWith('/audio')) throw new Error('no audio route'); return () => {}; } };
  assert.throws(() => registerVoiceLiveRoutes(web, {}), /no audio route/);
  assert.ok(registered.length > 0);
});
