/** Idempotent, resumable downloads verified against a pinned SHA-256 before publication. */

import { createHash } from 'node:crypto';
import { lstat, mkdir, open, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  VoiceLiveError, abortReason, throwIfAborted, isAbort, isStorageCode, storageError,
} from './errors.js';
import { matchesFile, sha256File } from './hash.js';

/** @param {import('node:fs/promises').FileHandle} handle @param {Buffer} buffer */
async function writeAll(handle, buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset, null);
    if (bytesWritten <= 0) throw new Error('The cache file accepted no bytes');
    offset += bytesWritten;
  }
}

/** @param {Response} response */
async function discard(response) {
  try { await response.body?.cancel(); } catch { /* the response is already unusable */ }
}

function networkError(error) {
  const cause = error?.cause;
  const code = cause?.code ?? error?.code;
  const detail = code ? `${code}: ${cause?.message ?? error?.message}` : (error?.message ?? String(error));
  return new VoiceLiveError('network', `Download failed: ${detail}`, { cause: error });
}

function rangeStart(header) {
  if (typeof header !== 'string') return undefined;
  const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(header.trim());
  if (!match) return undefined;
  return { start: Number(match[1]), end: Number(match[2]), total: match[3] === '*' ? undefined : Number(match[3]) };
}

/**
 * Download one pinned HTTPS resource to `destination`.
 *
 * A deterministic sibling `.part` file holds unverified bytes. Interrupted transfers resume with HTTP Range;
 * a server that ignores the range restarts cleanly. The destination is published only after size and SHA-256 match.
 * A mismatching `.part` is deleted and never renamed.
 *
 * @param {{
 *   url: string,
 *   destination: string,
 *   bytes: number,
 *   sha256: string,
 *   signal?: AbortSignal,
 *   fetchImpl?: typeof fetch,
 *   offline?: boolean,
 *   userAgent?: string,
 *   onProgress?: (progress: {completedBytes: number, totalBytes: number, resumedFrom: number}) => void,
 *   allowHttp?: boolean testing-only escape hatch for a loopback fixture
 * }} options
 */
export async function downloadVerifiedFile(options) {
  const {
    url, destination, bytes, sha256, signal, fetchImpl = globalThis.fetch,
    offline = false, userAgent = 'dsh-voice-live', onProgress = () => {}, allowHttp = false,
  } = options;
  if (!Number.isSafeInteger(bytes) || bytes <= 0) throw new TypeError('Pinned byte length must be a positive safe integer');
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new TypeError('Pinned SHA-256 must be lowercase hex');
  if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required');
  const expected = { bytes, sha256 };
  const partial = `${destination}.part`;

  throwIfAborted(signal);
  try {
    if (await matchesFile(destination, expected, signal)) {
      onProgress({ completedBytes: bytes, totalBytes: bytes, resumedFrom: bytes });
      return { path: destination, downloaded: false, resumedFrom: bytes };
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof VoiceLiveError) throw error;
    throw storageError(error, 'verify the downloaded voice');
  }

  if (offline) throw new VoiceLiveError('offline', 'The voice is not cached and downloads are disabled');
  try {
    await mkdir(dirname(destination), { recursive: true });
    await rm(destination, { recursive: true, force: true });
  } catch (error) {
    throw storageError(error, 'prepare the model cache');
  }

  let resumedFrom = 0;
  try {
    const partialInfo = await lstat(partial);
    if (!partialInfo.isFile()) await rm(partial, { recursive: true, force: true });
    else if (partialInfo.size > bytes) await rm(partial, { force: true });
    else resumedFrom = partialInfo.size;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw storageError(error, 'inspect the partial download');
  }

  if (resumedFrom === bytes) {
    let complete = false;
    try { complete = await matchesFile(partial, expected, signal); } catch (error) {
      if (signal?.aborted) throw error;
      if (!(error instanceof VoiceLiveError)) throw storageError(error, 'verify the partial download');
    }
    if (complete) {
      try {
        await rm(destination, { force: true });
        await rename(partial, destination);
      } catch (error) { throw storageError(error, 'publish the verified voice archive'); }
      onProgress({ completedBytes: bytes, totalBytes: bytes, resumedFrom });
      return { path: destination, downloaded: true, resumedFrom };
    }
    try { await rm(partial, { force: true }); } catch (error) { throw storageError(error, 'discard a corrupt partial download'); }
    resumedFrom = 0;
  }

  const headers = { 'accept-encoding': 'identity', 'user-agent': userAgent };
  if (resumedFrom > 0) headers.range = `bytes=${resumedFrom}-`;
  let response;
  try {
    response = await fetchImpl(url, { method: 'GET', headers, redirect: 'follow', signal });
  } catch (error) {
    if (isAbort(error, signal)) throw abortReason(signal ?? undefined);
    throw networkError(error);
  }

  let startOffset = 0;
  if (resumedFrom > 0 && response.status === 206) {
    const range = rangeStart(response.headers.get('content-range'));
    if (range === undefined || range.start !== resumedFrom || range.end !== bytes - 1
      || (range.total !== undefined && range.total !== bytes)) {
      await discard(response);
      try { await rm(partial, { force: true }); } catch { /* a later retry starts from scratch */ }
      throw new VoiceLiveError('integrity', 'The server returned an unexpected byte range for the voice archive', { status: 206 });
    }
    startOffset = resumedFrom;
  } else if (response.status === 200) {
    startOffset = 0;
  } else {
    const status = response.status;
    if (status === 416) {
      try { await rm(partial, { force: true }); } catch { /* the next attempt removes an unusable partial */ }
    }
    await discard(response);
    throw new VoiceLiveError('http', `Download failed with HTTP ${status}`, { status, retryable: status === 408 || status === 429 || status >= 500 });
  }

  if (!allowHttp && response.url && !response.url.startsWith('https://')) {
    await discard(response);
    throw new VoiceLiveError('http', 'Download was redirected away from HTTPS', { status: response.status, retryable: false });
  }
  const declaredLength = response.headers.get('content-length');
  if (declaredLength !== null && Number(declaredLength) !== bytes - startOffset) {
    await discard(response);
    throw new VoiceLiveError('integrity', 'The announced download length does not match the pinned size');
  }
  if (response.body === null) throw new VoiceLiveError('network', 'The download returned no body');

  let completed = startOffset;
  let handle;
  try {
    handle = await open(partial, startOffset > 0 ? 'a' : 'w', 0o600);
  } catch (error) {
    await discard(response);
    throw storageError(error, 'open the partial download for writing');
  }

  try {
    onProgress({ completedBytes: completed, totalBytes: bytes, resumedFrom });
    for await (const raw of response.body) {
      throwIfAborted(signal);
      const chunk = Buffer.from(raw);
      if (completed + chunk.length > bytes) {
        throw new VoiceLiveError('integrity', 'The download is larger than the pinned size');
      }
      await writeAll(handle, chunk);
      completed += chunk.length;
      onProgress({ completedBytes: completed, totalBytes: bytes, resumedFrom });
    }
  } catch (error) {
    if (isAbort(error, signal)) throw abortReason(signal ?? undefined);
    if (error instanceof VoiceLiveError) throw error;
    if (isStorageCode(error?.code)) throw storageError(error, 'write the partial download');
    throw networkError(error);
  } finally {
    try { await handle.close(); } catch (error) {
      if (error?.code && isStorageCode(error.code)) throw storageError(error, 'close the partial download');
      throw error;
    }
  }

  throwIfAborted(signal);
  if (completed !== bytes) {
    throw new VoiceLiveError('network', `The download ended early at ${completed} of ${bytes} bytes`);
  }

  let digest;
  try { digest = await sha256File(partial, signal); } catch (error) {
    if (isAbort(error, signal)) throw abortReason(signal ?? undefined);
    if (error instanceof VoiceLiveError) throw error;
    throw storageError(error, 'verify the downloaded voice');
  }
  if (digest !== sha256) {
    try { await rm(partial, { force: true }); } catch { /* an invalid partial is never used */ }
    throw new VoiceLiveError('integrity', 'The downloaded voice archive failed SHA-256 verification');
  }

  throwIfAborted(signal);
  try {
    await rm(destination, { force: true });
    await rename(partial, destination);
  } catch (error) {
    throw storageError(error, 'publish the verified voice archive');
  }
  return { path: destination, downloaded: true, resumedFrom: startOffset };
}
