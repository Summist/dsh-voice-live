/** Shared composition used by the DSH Host plugin and by the standalone CLI. */

import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { LocalTtsEngine } from './engine.js';
import { TtsPreparation } from './preparation.js';
import { createLocalTtsProvider } from './provider.js';

const manifestUrl = new URL('../assets/models.json', import.meta.url);
const packageUrl = new URL('../package.json', import.meta.url);

export function loadManifest() {
  const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8'));
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.voices) || manifest.voices.length === 0) {
    throw new Error('The Voice Live model manifest has an unsupported format');
  }
  return manifest;
}

export function packageVersion() {
  return JSON.parse(readFileSync(packageUrl, 'utf8')).version;
}

export function defaultCacheDir() {
  return join(homedir(), '.dsh', 'voice-live', 'tts');
}

export class LocalTtsRuntime {
  /**
   * @param {{cacheDir?: string, manifest?: object, numThreads?: number, fetchImpl?: typeof fetch, offline?: boolean, requireImpl?: NodeRequire}} [options]
   */
  constructor(options = {}) {
    this.cacheDir = resolve(options.cacheDir ?? defaultCacheDir());
    this.manifest = options.manifest ?? loadManifest();
    this.shutdownController = new AbortController();
    this.shutdownSignal = this.shutdownController.signal;
    this.engine = new LocalTtsEngine({
      manifest: this.manifest,
      cacheDir: this.cacheDir,
      numThreads: options.numThreads ?? 4,
      requireImpl: options.requireImpl,
    });
    this.preparation = new TtsPreparation({
      manifest: this.manifest,
      cacheDir: this.cacheDir,
      engine: this.engine,
      downloader: options.downloader,
      extractor: options.extractor,
    });
    Object.assign(this.preparation, {
      offline: options.offline ?? false,
      fetchImpl: options.fetchImpl,
      numThreads: options.numThreads ?? 2,
      version: packageVersion(),
    });
    this.statusFile = join(this.cacheDir, 'preparation-state.json');
    this.statusWrite = Promise.resolve();
    let lastPhase;
    this.unsubscribeStatus = this.preparation.subscribe(() => {
      const state = this.preparation.snapshot();
      if (state.phase === lastPhase) return;
      lastPhase = state.phase;
      const payload = `${JSON.stringify({
        phase: state.phase,
        percent: state.percent,
        readyVoices: state.readyVoices,
        error: state.error,
        pid: process.pid,
        version: this.preparation.version,
        updatedAt: new Date().toISOString(),
      }, null, 2)}\n`;
      this.statusWrite = this.statusWrite.then(async () => {
        try {
          await mkdir(this.cacheDir, { recursive: true });
          const temporary = `${this.statusFile}.${process.pid}.tmp`;
          await writeFile(temporary, payload, 'utf8');
          await rename(temporary, this.statusFile);
        } catch { /* a diagnostic snapshot must never break preparation */ }
      });
    });
  }

  createProvider() {
    return createLocalTtsProvider({ manifest: this.manifest, preparation: this.preparation, engine: this.engine });
  }

  async dispose() {
    this.shutdownController.abort(new DOMException('Voice Live runtime disposed', 'AbortError'));
    this.unsubscribeStatus();
    await this.preparation.dispose();
    await this.statusWrite;
    this.engine.dispose();
  }
}
