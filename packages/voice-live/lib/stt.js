/** Automatic GigaAM v4 Ru-En preparation and CPU transcription for Voice Live. */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { TtsPreparation } from 'dsh-voice-live-tts/lib/preparation.js';
import { VoiceLiveError, throwIfAborted, isAbort } from 'dsh-voice-live-tts/lib/errors.js';

const required = createRequire(import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('../assets/stt-models.json', import.meta.url), 'utf8'));

export class GigaAmEngine {
  constructor({ cacheDir, numThreads = 4 }) {
    this.cacheDir = cacheDir;
    this.numThreads = numThreads;
    this.modules = undefined;
    this.model = undefined;
    this.loading = undefined;
  }

  checkRuntime() {
    if (this.modules !== undefined) return this.modules;
    let sherpa;
    try { sherpa = required('sherpa-onnx-node'); } catch (cause) {
      throw new VoiceLiveError('runtime-missing', 'GigaAM needs the bundled sherpa-onnx-node dependency.', { cause, retryable: false });
    }
    const version = required('sherpa-onnx-node/package.json').version;
    if (version !== manifest.runtime.sherpaOnnxNode) {
      throw new VoiceLiveError('runtime-version', `sherpa-onnx-node@${version} does not match pinned ${manifest.runtime.sherpaOnnxNode}`, { retryable: false });
    }
    this.modules = sherpa;
    return sherpa;
  }

  async warm(ids, signal) {
    if (ids.length !== 1 || ids[0] !== 'gigaam-v4') throw new VoiceLiveError('runtime', 'Unexpected STT voice in manifest', { retryable: false });
    await this.load(signal);
  }

  async load(signal) {
    throwIfAborted(signal);
    if (this.model !== undefined) return this.model;
    if (this.loading !== undefined) return await this.loading;
    const sherpa = this.checkRuntime();
    const voice = manifest.voices[0];
    const dir = join(this.cacheDir, 'models', voice.id);
    const pathOf = role => join(dir, voice.files.find(file => file.role === role).path);
    const config = {
      featConfig: { sampleRate: manifest.sampleRate, featureDim: 80 },
      modelConfig: {
        transducer: { encoder: pathOf('encoder'), decoder: pathOf('decoder'), joiner: pathOf('joiner') },
        tokens: pathOf('tokens'),
        numThreads: this.numThreads,
        provider: 'cpu',
        debug: 0,
      },
      decodingMethod: 'greedy_search',
      maxActivePaths: 4,
    };
    const loading = (async () => {
      const recognizer = await sherpa.OfflineRecognizer.createAsync(config);
      this.model = { recognizer };
      return this.model;
    })();
    this.loading = loading;
    try { return await loading; } catch (cause) {
      throw new VoiceLiveError('runtime', `Could not load GigaAM v4: ${cause?.message ?? String(cause)}`, { cause, retryable: false });
    } finally {
      if (this.loading === loading) this.loading = undefined;
      if (signal?.aborted) this.model = undefined;
    }
  }

  /**
   * @param {Buffer} pcm mono signed 16-bit little-endian 16 kHz
   * @param {AbortSignal} [signal]
   */
  async transcribe(pcm, signal) {
    throwIfAborted(signal);
    const model = await this.load(signal);
    throwIfAborted(signal);
    const samples = new Float32Array(pcm.length / 2);
    for (let i = 0; i < samples.length; i += 1) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    try {
      const stream = model.recognizer.createStream();
      stream.acceptWaveform({ samples, sampleRate: manifest.sampleRate });
      const result = await model.recognizer.decodeAsync(stream);
      throwIfAborted(signal);
      return String(result.text ?? '').replace(/\s+/g, ' ').trim();
    } catch (error) {
      if (isAbort(error, signal)) throw error;
      throw new VoiceLiveError('engine', `GigaAM transcription failed: ${error?.message ?? String(error)}`, { cause: error });
    }
  }

  dispose() { this.model = undefined; this.loading = undefined; }
}

export class LocalSttRuntime {
  constructor({ cacheDir = join(homedir(), '.dsh', 'voice-live', 'stt'), numThreads = 4 } = {}) {
    this.cacheDir = resolve(cacheDir);
    this.modelId = manifest.voices[0].id;
    this.engine = new GigaAmEngine({ cacheDir: this.cacheDir, numThreads });
    this.preparation = new TtsPreparation({ manifest, cacheDir: this.cacheDir, engine: this.engine });
    this.preparation.version = '0.1.0';
    let lastPhase;
    this.unsubscribeStatus = this.preparation.subscribe(() => {
      const state = this.preparation.snapshot();
      if (state.phase === lastPhase) return;
      lastPhase = state.phase;
      try {
        mkdirSync(this.cacheDir, { recursive: true });
        const destination = join(this.cacheDir, 'preparation-state.json');
        const temporary = `${destination}.${process.pid}.tmp`;
        writeFileSync(temporary, `${JSON.stringify({ phase: state.phase, percent: state.percent, readyVoices: state.readyVoices, error: state.error, version: '0.1.0', updatedAt: new Date().toISOString() }, null, 2)}\n`, 'utf8');
        renameSync(temporary, destination);
      } catch { /* diagnostics never block preparation */ }
    });
  }

  get ready() { return this.preparation.snapshot().phase === 'ready'; }

  async transcribe(pcm, signal) {
    if (!this.ready) throw new VoiceLiveError('stt-unavailable', 'GigaAM is still being prepared', { retryable: true });
    return await this.engine.transcribe(pcm, signal);
  }

  async dispose() {
    this.unsubscribeStatus();
    await this.preparation.dispose();
    this.engine.dispose();
  }
}

/**
 * First-run state: no speech model has been chosen or downloaded yet. The Client renders model cards
 * from /status; selecting one persists preferences.sttEngine through configEditor and hot-restarts
 * this plugin row with the real runtime.
 */
export class UnconfiguredSttRuntime {
  constructor() {
    this.modelId = null;
    this.ready = false;
    this.preparation = {
      start: () => false,
      retry: () => false,
      cancel: () => false,
      subscribe: () => () => {},
      dispose: async () => {},
      snapshot: () => ({
        phase: 'unconfigured', percent: 0, completedBytes: 0, totalBytes: 0, currentVoice: null, readyVoices: [],
        error: null, updatedAt: Date.now(), revision: 0, canCancel: false, retryable: false,
      }),
    };
  }

  async transcribe() {
    throw new VoiceLiveError('stt-unconfigured', 'Сначала выберите модель распознавания речи в настройках Voice Live.', { retryable: true });
  }

  async dispose() {}
}
