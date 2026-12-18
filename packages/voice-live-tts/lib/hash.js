/** Streaming SHA-256 checks for cached files. */

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { throwIfAborted, isStorageCode, storageError } from './errors.js';

/**
 * @param {string} path regular file to hash
 * @param {AbortSignal} [signal]
 * @returns {Promise<string>} lowercase hex SHA-256
 */
export async function sha256File(path, signal) {
  throwIfAborted(signal);
  const hash = createHash('sha256');
  try {
    const stream = createReadStream(path, { signal });
    for await (const chunk of stream) {
      throwIfAborted(signal);
      hash.update(chunk);
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    if (isStorageCode(error?.code)) throw storageError(error, 'read a cached voice file');
    throw error;
  }
  return hash.digest('hex');
}

/**
 * Verify a regular file against the pinned byte length and digest. Missing files are simply a mismatch.
 * Symlinks are never accepted as cached artifacts.
 * @param {string} path
 * @param {{bytes: number, sha256: string}} expected
 * @param {AbortSignal} [signal]
 */
export async function matchesFile(path, expected, signal) {
  throwIfAborted(signal);
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    if (isStorageCode(error?.code)) throw storageError(error, 'inspect a cached voice file');
    throw error;
  }
  if (!info.isFile() || info.size !== expected.bytes) return false;
  return await sha256File(path, signal) === expected.sha256;
}

/**
 * @param {string} path
 * @param {AbortSignal} [signal]
 */
export async function pathState(path, signal) {
  throwIfAborted(signal);
  try {
    const info = await lstat(path);
    return { exists: true, isFile: info.isFile(), size: info.size };
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, isFile: false, size: 0 };
    if (isStorageCode(error?.code)) throw storageError(error, 'inspect the model cache');
    throw error;
  }
}
