/** Owner-only same-origin status and control routes for the Voice Live preparation card. */

import { randomBytes, timingSafeEqual } from 'node:crypto';

export const ROUTE_PREFIX = '/voice-live-tts';

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function isOwner(peer) {
  return peer?.principal?.kind === 'owner';
}

function sameToken(req, expected) {
  const provided = req.headers['x-voice-live-control'];
  if (typeof provided !== 'string') return false;
  const actual = Buffer.from(provided, 'utf8');
  const wanted = Buffer.from(expected, 'utf8');
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

function sameOrigin(req, webServer) {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try { return origin === webServer.getOrigin(); } catch { return false; }
}

async function readSmallJson(req, limit = 2048) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('body-too-large');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Error('invalid-json'); }
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {unknown} peer
 * @param {'GET'|'POST'} method
 */
function refuse(res, req, peer, method) {
  if (!isOwner(peer)) { sendJson(res, 403, { error: 'owner-required' }); return true; }
  if (req.method !== method) {
    sendJson(res, 405, { error: 'method-not-allowed' }, { allow: method });
    return true;
  }
  return false;
}

/**
 * Register the exact routes used by the composer and plugin-detail status card.
 * State-changing routes require both DSH owner authentication and an in-memory capability token read from status.
 * @param {import('node:http').Server & { getOrigin(): string }} webServer
 * @param {{manager: import('./preparation.js').TtsPreparation, manifest: object, version: string, selection?: {current(): string, select(voice: string): Promise<void>}}} options
 */
export function registerStatusRoutes(webServer, { manager, manifest, version, selection }) {
  const token = randomBytes(32).toString('hex');
  const statusPath = `${ROUTE_PREFIX}/status`;
  const retryPath = `${ROUTE_PREFIX}/retry`;
  const cancelPath = `${ROUTE_PREFIX}/cancel`;
  const voicePath = `${ROUTE_PREFIX}/select-voice`;

  const status = (req, res, peer) => {
    if (refuse(res, req, peer, 'GET')) return;
    sendJson(res, 200, {
      ...manager.snapshot(),
      version,
      providerId: manifest.providerId,
      voices: manifest.voices.map(voice => ({ id: voice.id, names: voice.names, language: voice.language, quality: voice.quality })),
      selectedVoice: selection?.current() ?? manifest.voices[0].id,
      controlToken: token,
    });
  };

  const authorizeControl = (req, res, peer) => {
    if (!isOwner(peer)) { sendJson(res, 403, { error: 'owner-required' }); return false; }
    if (req.method !== 'POST') { sendJson(res, 405, { error: 'method-not-allowed' }, { allow: 'POST' }); return false; }
    if (!sameOrigin(req, webServer)) { sendJson(res, 403, { error: 'origin-rejected' }); return false; }
    if (!sameToken(req, token)) { sendJson(res, 403, { error: 'control-token-rejected' }); return false; }
    return true;
  };

  const control = action => (req, res, peer) => {
    if (!authorizeControl(req, res, peer)) return;
    const accepted = action === 'retry' ? manager.retry() : manager.cancel();
    sendJson(res, 202, { accepted, action });
  };

  const chooseVoice = async (req, res, peer) => {
    if (!authorizeControl(req, res, peer)) return;
    if (selection === undefined) { sendJson(res, 503, { error: 'selection-unavailable' }); return; }
    try {
      const body = await readSmallJson(req);
      if (typeof body.voice !== 'string' || !manifest.voices.some(voice => voice.id === body.voice)) {
        sendJson(res, 400, { error: 'invalid-voice' });
        return;
      }
      await selection.select(body.voice);
      sendJson(res, 200, { voice: selection.current() });
    } catch (error) {
      if (error?.message === 'invalid-json' || error?.message === 'body-too-large') sendJson(res, 400, { error: error.message });
      else sendJson(res, 500, { error: 'voice-selection-failed' });
    }
  };

  const disposers = [];
  try {
    disposers.push(webServer.register({ kind: 'exact', path: statusPath, auth: 'required', handler: status }));
    disposers.push(webServer.register({ kind: 'exact', path: retryPath, auth: 'required', handler: control('retry') }));
    disposers.push(webServer.register({ kind: 'exact', path: cancelPath, auth: 'required', handler: control('cancel') }));
    disposers.push(webServer.register({ kind: 'exact', path: voicePath, auth: 'required', handler: chooseVoice }));
  } catch (error) {
    for (const dispose of disposers.reverse()) {
      try { dispose(); } catch { /* roll back any routes registered before the collision */ }
    }
    throw error;
  }
  return () => { for (const dispose of disposers.reverse()) dispose(); };
}
