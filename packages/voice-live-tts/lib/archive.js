/** Verified archive extraction restricted to the pinned voice root. */

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  VoiceLiveError, abortReason, throwIfAborted, isAbort,
} from './errors.js';
import { matchesFile } from './hash.js';

const MAX_LISTING_BYTES = 2 * 1024 * 1024;
const MAX_ERROR_BYTES = 64 * 1024;

function tarExecutable() {
  if (process.platform === 'win32' && process.env.SystemRoot) {
    return join(process.env.SystemRoot, 'System32', 'tar.exe');
  }
  return 'tar';
}

/**
 * Reject absolute paths, drive-qualified paths, and parent traversal. Every member must belong to the pinned root.
 * @param {string} listing newline-separated `tar -t` output
 * @param {{root: string, files: readonly {path: string}[]}} voice
 */
export function validateArchiveListing(listing, voice) {
  const root = voice.archive.root;
  if (!/^[a-z0-9._-]+$/i.test(root)) throw new VoiceLiveError('extraction', 'The archive root name is not safe');
  const members = listing.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (members.length === 0) throw new VoiceLiveError('extraction', 'The voice archive is empty');
  const seen = new Set();
  for (const raw of members) {
    const normalized = raw.replace(/\\/g, '/').replace(/\/+$/, '');
    if (normalized.length === 0 || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)
      || normalized.split('/').includes('..') || normalized.includes('\0')) {
      throw new VoiceLiveError('extraction', `The voice archive contains an unsafe member path: ${raw.slice(0, 160)}`);
    }
    if (normalized !== root && !normalized.startsWith(`${root}/`)) {
      throw new VoiceLiveError('extraction', 'The voice archive contains a member outside its declared root');
    }
    seen.add(normalized);
  }
  for (const file of voice.files) {
    if (!seen.has(`${root}/${file.path}`)) {
      throw new VoiceLiveError('extraction', `The voice archive is missing ${file.path}`);
    }
  }
  return members.length;
}

function runTar(args, signal) {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(tarExecutable(), args, {
        signal,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(isAbort(error, signal) ? abortReason(signal) : new VoiceLiveError('extraction', `Could not start tar: ${error.message}`, { cause: error }));
      return;
    }
    const out = [];
    const err = [];
    let outBytes = 0;
    let errBytes = 0;
    let overflow = false;
    child.stdout.on('data', chunk => {
      if (outBytes + chunk.length > MAX_LISTING_BYTES) { overflow = true; child.kill(); return; }
      outBytes += chunk.length;
      out.push(chunk);
    });
    child.stderr.on('data', chunk => {
      if (errBytes < MAX_ERROR_BYTES) {
        const kept = chunk.subarray(0, MAX_ERROR_BYTES - errBytes);
        errBytes += kept.length;
        err.push(kept);
      }
    });
    child.on('error', error => {
      if (isAbort(error, signal)) reject(abortReason(signal));
      else reject(new VoiceLiveError('extraction', `Could not run tar: ${error.message}`, { cause: error }));
    });
    child.on('close', (code, termSignal) => {
      if (signal?.aborted) { reject(abortReason(signal)); return; }
      if (overflow) { reject(new VoiceLiveError('extraction', 'The voice archive listing is unexpectedly large')); return; }
      if (code !== 0) {
        const detail = Buffer.concat(err).toString('utf8').trim().replace(/\s+/g, ' ').slice(0, 400);
        reject(new VoiceLiveError('extraction', `Could not extract the voice archive (${code ?? termSignal ?? 'signal'}): ${detail || 'tar failed'}`));
        return;
      }
      resolve(Buffer.concat(out).toString('utf8'));
    });
  });
}

/**
 * Verify and unpack a pinned `.tar.bz2` archive into a unique staging directory.
 * @param {{archivePath: string, cacheDir: string, voice: object, signal?: AbortSignal, numThreads?: number}} options
 * @returns {Promise<{stagingRoot: string, rootPath: string}>}
 */
export async function extractVerifiedArchive(options) {
  const { archivePath, cacheDir, voice, signal, extractOnly = false } = options;
  throwIfAborted(signal);
  const stagingBase = join(cacheDir, 'staging');
  const stagingRoot = join(stagingBase, randomUUID());
  const rootPath = join(stagingRoot, voice.archive.root);
  try {
    await mkdir(stagingRoot, { recursive: true });
    const listing = await runTar(['-tjf', archivePath], signal);
    validateArchiveListing(listing, voice);
    const members = extractOnly ? voice.files.map(file => `${voice.archive.root}/${file.path}`) : [];
    await runTar(['-xjf', archivePath, '-C', stagingRoot, '--no-same-owner', '--no-same-permissions', ...members], signal);
    for (const file of voice.files) {
      if (!await matchesFile(join(rootPath, file.path), file, signal)) {
        throw new VoiceLiveError('integrity', `Extracted ${file.path} does not match its pinned SHA-256`);
      }
    }
    return { stagingRoot, rootPath };
  } catch (error) {
    try { await rm(stagingRoot, { recursive: true, force: true }); } catch { /* best-effort cleanup of our own staging directory */ }
    if (isAbort(error, signal)) throw abortReason(signal);
    if (error instanceof VoiceLiveError) throw error;
    throw new VoiceLiveError('extraction', `Could not unpack the voice archive: ${error.message}`, { cause: error });
  }
}
