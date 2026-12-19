/** Owner-authenticated, same-origin HTTP bridge used by the Voice Live Client control. */

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { errorSummary } from 'dsh-voice-live-tts/lib/errors.js';

export const BASE = '/voice-live';
const MAX_BODY = 4_500_000;

function json(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(body.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(body);
}
function owner(peer) { return peer?.principal?.kind === 'owner'; }
function tokenOk(req, wanted) {
  const got = req.headers['x-voice-live-token'];
  if (typeof got !== 'string') return false;
  const a = Buffer.from(got); const b = Buffer.from(wanted);
  return a.length === b.length && timingSafeEqual(a, b);
}
function sameOrigin(req, webServer) {
  if (req.headers.origin === undefined) return true;
  try { return req.headers.origin === webServer.getOrigin(); } catch { return false; }
}
async function readJson(req, limit = 16384) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('body-too-large'), { status: 413 });
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw Object.assign(new Error('invalid-json'), { status: 400 }); }
}
async function readBinary(req, limit = 262144) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('body-too-large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function registerVoiceLiveRoutes(webServer, service) {
  const token = randomBytes(32).toString('hex');
  const reject = (res, status, error) => json(res, status, { ok: false, error });
  const guard = (req, res, peer, { method = 'GET', control = true } = {}) => {
    if (!owner(peer)) { reject(res, 403, 'owner-required'); return false; }
    if (req.method !== method) { json(res, 405, { ok: false, error: 'method-not-allowed' }, { allow: method }); return false; }
    if (method === 'POST' && !sameOrigin(req, webServer)) { reject(res, 403, 'origin-rejected'); return false; }
    if (control && !tokenOk(req, token)) { reject(res, 403, 'token-rejected'); return false; }
    return true;
  };
  const status = (req, res, peer) => {
    // Bootstrap for the UI: owner-only, same-origin GET returns the fresh control token; it exposes no audio.
    if (!guard(req, res, peer, { control: false })) return;
    json(res, 200, { ...service.statusPayload(), controlToken: token });
  };
  const transcribe = async (req, res, peer) => {
    if (!guard(req, res, peer, { method: 'POST' })) return;
    try {
      const body = await readJson(req, MAX_BODY);
      if (typeof body.sessionId !== 'string' || typeof body.audio !== 'string' || body.audio.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.audio)) {
        reject(res, 400, 'bad-audio-request'); return;
      }
      const pcm = Buffer.from(body.audio, 'base64');
      const result = await service.acceptAudio(body.sessionId, pcm, AbortSignal.timeout(35000));
      json(res, 200, result);
    } catch (error) {
      const statusCode = error?.code === 'bad-audio' || error?.code === 'no-speech' || error?.code === 'text-too-long' ? 422 : (error?.status ?? 500);
      reject(res, statusCode, errorSummary(error));
    }
  };
  const action = name => async (req, res, peer) => {
    if (!guard(req, res, peer, { method: 'POST' })) return;
    try {
      const body = await readJson(req);
      let accepted = false;
      if (name === 'retry') accepted = service.retryStt();
      else if (name === 'cancel') accepted = service.cancelStt();
      else if (name === 'wake-retry') accepted = service.retryWake();
      else if (name === 'wake-cancel') accepted = service.cancelWake();
      else if (name === 'vad-retry') accepted = service.vad?.retry() ?? false;
      else if (name === 'vad-cancel') accepted = service.vad?.cancel() ?? false;
      else if (name === 'wake-arm') accepted = service.armWake(body.sessionId);
      else if (name === 'wake-disarm') accepted = service.disarmWake(body.sessionId);
      else if (name === 'interrupt') accepted = service.interrupt(body.sessionId);
      else if (name === 'playback-done') accepted = service.playbackDone(body.sessionId, body.audioId);
      else if (name === 'settings') { json(res, 200, { ok: true, settings: await service.updateWakeSettings(body) }); return; }
      json(res, 200, { ok: true, accepted });
    } catch (error) { reject(res, error.status ?? 400, error.message); }
  };
  const wakeFeed = async (req, res, peer) => {
    if (!guard(req, res, peer, { method: 'POST' })) return;
    try {
      const sessionId = new URL(req.url, 'http://127.0.0.1').searchParams.get('sessionId');
      const result = service.feedWake(sessionId, await readBinary(req));
      json(res, 200, { ok: true, ...result, revision: service.snapshot().revision });
    } catch (error) { reject(res, error.status ?? 422, errorSummary(error)); }
  };
  const audio = (req, res, peer) => {
    if (!guard(req, res, peer)) return;
    const id = new URL(req.url, 'http://127.0.0.1').searchParams.get('id');
    const wav = service.getAudio(id);
    if (wav === undefined) { reject(res, 404, 'audio-not-found'); return; }
    res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': String(wav.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(wav);
  };
  const routes = [
    ['status', status], ['transcribe', transcribe], ['interrupt', action('interrupt')], ['playback-done', action('playback-done')],
    ['retry', action('retry')], ['cancel', action('cancel')], ['wake-retry', action('wake-retry')], ['wake-cancel', action('wake-cancel')],
    ['wake-arm', action('wake-arm')], ['wake-disarm', action('wake-disarm')], ['wake-feed', wakeFeed], ['vad-retry', action('vad-retry')], ['vad-cancel', action('vad-cancel')], ['settings', action('settings')], ['audio', audio],
  ];
  const disposers = [];
  try {
    for (const [name, handler] of routes) disposers.push(webServer.register({ kind: 'exact', path: `${BASE}/${name}`, auth: 'required', handler }));
  } catch (error) {
    for (const dispose of disposers.reverse()) { try { dispose(); } catch { /* rollback */ } }
    throw error;
  }
  return () => { for (const dispose of disposers.reverse()) dispose(); };
}
