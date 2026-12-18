/** Automatic background preparation with observable progress, cancellation, resume and integrity checks. */

import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { downloadVerifiedFile } from './download.js';
import { extractVerifiedArchive } from './archive.js';
import { matchesFile } from './hash.js';
import {
  VoiceLiveError, abortReason, throwIfAborted, isAbort, errorSummary, storageError,
} from './errors.js';

function archivePath(cacheDir, voice) {
  return join(cacheDir, 'archives', `${voice.archive.root}.tar.bz2`);
}

function modelDir(cacheDir, voice) {
  return join(cacheDir, 'models', voice.id);
}

export class TtsPreparation {
  /**
   * @param {{
   *   manifest: object,
   *   cacheDir: string,
   *   engine: {checkRuntime(): unknown, warm(ids: string[], signal?: AbortSignal): Promise<void>},
   *   downloader?: typeof downloadVerifiedFile,
   *   extractor?: typeof extractVerifiedArchive,
   * }} options
   */
  constructor({ manifest, cacheDir, engine, downloader = downloadVerifiedFile, extractor = extractVerifiedArchive }) {
    this.manifest = manifest;
    this.cacheDir = cacheDir;
    this.engine = engine;
    this.downloader = downloader;
    this.extractor = extractor;
    this.listeners = new Set();
    this.run = undefined;
    this.controller = undefined;
    this.revision = 0;
    this.totalBytes = manifest.voices.reduce((sum, voice) => sum + voice.archive.bytes, 0);
    this.state = {
      phase: 'idle',
      completedBytes: 0,
      totalBytes: this.totalBytes,
      percent: 0,
      currentVoice: null,
      readyVoices: [],
      canCancel: false,
      retryable: false,
      error: null,
      updatedAt: Date.now(),
    };
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  snapshot() {
    const state = this.state;
    return {
      ...state,
      readyVoices: [...state.readyVoices],
      error: state.error === null ? null : { ...state.error },
    };
  }

  emit(patch) {
    const next = { ...this.state, ...patch };
    next.percent = next.totalBytes > 0 ? Math.max(0, Math.min(100, Math.round((next.completedBytes / next.totalBytes) * 1000) / 10)) : 0;
    if (next.phase === 'ready') next.percent = 100;
    next.revision = ++this.revision;
    next.updatedAt = Date.now();
    this.state = next;
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* an observer must not break preparation */ }
    }
  }

  /** Start preparation if it is not already running. @returns whether a new run started. */
  start() {
    if (this.run !== undefined) return false;
    const run = this.prepare();
    this.run = run;
    void run.finally(() => { if (this.run === run) this.run = undefined; });
    return true;
  }

  retry() {
    return this.start();
  }

  cancel() {
    if (this.controller === undefined || this.controller.signal.aborted) return false;
    this.controller.abort(new DOMException('Voice preparation cancelled', 'AbortError'));
    return true;
  }

  async waitUntilSettled() {
    await this.run;
  }

  async dispose() {
    this.cancel();
    await this.run;
    this.listeners.clear();
  }

  async filesMatch(voice, signal) {
    for (const file of voice.files) {
      if (!await matchesFile(join(modelDir(this.cacheDir, voice), file.path), file, signal)) return false;
    }
    return true;
  }

  async prepare() {
    const controller = new AbortController();
    this.controller = controller;
    const { signal } = controller;
    try {
      this.emit({
        phase: 'checking', completedBytes: 0, currentVoice: null, readyVoices: [],
        canCancel: true, retryable: false, error: null,
      });
      throwIfAborted(signal);
      this.engine.checkRuntime();
      let completedBytes = 0;
      const readyVoices = [];
      for (const voice of this.manifest.voices) {
        throwIfAborted(signal);
        this.emit({ phase: 'checking', currentVoice: voice.id, completedBytes, readyVoices: [...readyVoices] });
        let modelsReady;
        try {
          modelsReady = await this.filesMatch(voice, signal);
        } catch (error) {
          if (isAbort(error, signal)) throw abortReason(signal);
          throw error;
        }
        const archive = archivePath(this.cacheDir, voice);
        if (modelsReady) {
          completedBytes += voice.archive.bytes;
          readyVoices.push(voice.id);
          this.emit({ completedBytes, readyVoices: [...readyVoices] });
          continue;
        }

        let archiveReady = false;
        try { archiveReady = await matchesFile(archive, { bytes: voice.archive.bytes, sha256: voice.archive.sha256 }, signal); } catch (error) {
          if (isAbort(error, signal)) throw abortReason(signal);
          throw error;
        }
        if (!archiveReady) {
          this.emit({ phase: 'downloading', currentVoice: voice.id, completedBytes });
          await this.downloader({
            url: voice.archive.url,
            destination: archive,
            bytes: voice.archive.bytes,
            sha256: voice.archive.sha256,
            signal,
            offline: this.offline,
            fetchImpl: this.fetchImpl,
            userAgent: `dsh-voice-live-tts/${this.version ?? '0.1.0'}`,
            onProgress: progress => {
              const nextCompleted = completedBytes + Math.min(voice.archive.bytes, Math.max(0, progress.completedBytes));
              this.emit({ phase: 'downloading', currentVoice: voice.id, completedBytes: nextCompleted });
            },
          });
        }
        const downloadedBytes = completedBytes + voice.archive.bytes;
        throwIfAborted(signal);
        this.emit({ phase: 'extracting', currentVoice: voice.id, completedBytes: downloadedBytes });
        let extracted;
        try {
          extracted = await this.extractor({
            archivePath: archive, cacheDir: this.cacheDir, voice, signal,
            numThreads: this.numThreads,
            extractOnly: voice.extractOnly === true,
          });
        } catch (error) {
          if (isAbort(error, signal)) throw abortReason(signal);
          throw error;
        }
        const destination = modelDir(this.cacheDir, voice);
        try {
          await mkdir(dirname(destination), { recursive: true });
          await rm(destination, { recursive: true, force: true });
          await rename(extracted.rootPath, destination);
        } catch (error) {
          throw storageError(error, `install the voice ${voice.id} into the cache`);
        } finally {
          try { await rm(extracted.stagingRoot, { recursive: true, force: true }); } catch { /* stale staging is harmless */ }
        }
        completedBytes = downloadedBytes;
        readyVoices.push(voice.id);
        this.emit({ completedBytes, readyVoices: [...readyVoices], currentVoice: voice.id });
      }

      throwIfAborted(signal);
      this.emit({
        phase: 'loading', currentVoice: null, completedBytes: this.totalBytes, readyVoices: [...readyVoices], canCancel: true,
      });
      await this.engine.warm(this.manifest.voices.map(voice => voice.id), signal);
      throwIfAborted(signal);
      this.emit({
        phase: 'ready', currentVoice: null, completedBytes: this.totalBytes, readyVoices: [...readyVoices],
        canCancel: false, retryable: false, error: null,
      });
    } catch (error) {
      if (isAbort(error, signal)) {
        this.emit({
          phase: 'cancelled', canCancel: false, retryable: true, currentVoice: null,
          error: { code: 'cancelled', message: 'Voice preparation was cancelled. Verified bytes are kept for resume.', retryable: true },
        });
      } else {
        const summary = errorSummary(error);
        this.emit({
          phase: 'failed', canCancel: false, retryable: summary.retryable, currentVoice: null,
          error: summary,
        });
      }
    } finally {
      if (this.controller === controller) this.controller = undefined;
    }
  }
}
