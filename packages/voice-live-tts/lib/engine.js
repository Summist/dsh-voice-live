/** In-process Russian speech synthesis using sherpa-onnx and the pinned piper-phonemize addon. */

import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  VoiceLiveError, abortReason, throwIfAborted, isAbort,
} from './errors.js';

const requireFromHere = createRequire(import.meta.url);

/**
 * Convert normalized mono float samples to signed 16-bit little-endian PCM.
 * @param {Float32Array} samples
 * @returns {Buffer}
 */
export function floatToPcm16(samples) {
  const pcm = Buffer.allocUnsafe(samples.length * 2);
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Number.isFinite(samples[i]) ? Math.max(-1, Math.min(1, samples[i])) : 0;
    pcm.writeInt16LE(Math.round(sample < 0 ? sample * 0x8000 : sample * 0x7fff), i * 2);
  }
  return pcm;
}

export class LocalTtsEngine {
  /**
   * @param {{manifest: object, cacheDir: string, numThreads?: number, requireImpl?: NodeRequire}} options
   */
  constructor({ manifest, cacheDir, numThreads = 4, requireImpl = requireFromHere }) {
    this.manifest = manifest;
    this.cacheDir = cacheDir;
    this.numThreads = numThreads;
    this.requireImpl = requireImpl;
    this.modules = undefined;
    this.models = new Map();
    this.loading = new Map();
  }

  /** Validate bundled dependency versions without opening a model. */
  checkRuntime() {
    if (this.modules !== undefined) return this.modules;
    let sherpa;
    let phonemizer;
    try {
      sherpa = this.requireImpl('sherpa-onnx-node');
      phonemizer = this.requireImpl('piper-phonemize-node');
    } catch (cause) {
      throw new VoiceLiveError('runtime-missing', 'The local TTS native dependencies are not installed. Reinstall the plugin bundle.', { cause, retryable: false });
    }
    try {
      const sherpaVersion = this.requireImpl('sherpa-onnx-node/package.json').version;
      const phonemizerVersion = this.requireImpl('piper-phonemize-node/package.json').version;
      if (sherpaVersion !== this.manifest.runtime.sherpaOnnxNode) {
        throw new Error(`sherpa-onnx-node@${sherpaVersion}, expected ${this.manifest.runtime.sherpaOnnxNode}`);
      }
      if (phonemizerVersion !== this.manifest.runtime.piperPhonemizeNode) {
        throw new Error(`piper-phonemize-node@${phonemizerVersion}, expected ${this.manifest.runtime.piperPhonemizeNode}`);
      }
    } catch (cause) {
      if (cause instanceof VoiceLiveError) throw cause;
      throw new VoiceLiveError('runtime-version', `The local TTS runtime version does not match the pinned manifest: ${cause.message}`, { cause, retryable: false });
    }
    this.modules = { sherpa, phonemizer };
    return this.modules;
  }

  voice(voiceId) {
    const voice = this.manifest.voices.find(candidate => candidate.id === voiceId);
    if (voice === undefined) throw new VoiceLiveError('text-rejected', `Unknown Voice Live voice: ${String(voiceId)}`, { retryable: false });
    return voice;
  }

  modelPaths(voice) {
    const dir = join(this.cacheDir, 'models', voice.id);
    const modelFile = voice.files.find(file => file.role === 'model');
    const tokensFile = voice.files.find(file => file.role === 'tokens');
    if (modelFile === undefined || tokensFile === undefined) throw new VoiceLiveError('runtime', `Voice ${voice.id} has incomplete manifest files`, { retryable: false });
    return { model: join(dir, modelFile.path), tokens: join(dir, tokensFile.path) };
  }

  /**
   * Load a voice without blocking the Host event loop.
   * @param {string} voiceId
   * @param {AbortSignal} [signal]
   */
  async getModel(voiceId, signal) {
    throwIfAborted(signal);
    if (this.models.has(voiceId)) return this.models.get(voiceId);
    if (this.loading.has(voiceId)) return await this.loading.get(voiceId);
    const voice = this.voice(voiceId);
    const modules = this.checkRuntime();
    const paths = this.modelPaths(voice);
    const config = {
      model: {
        vits: { model: paths.model, tokens: paths.tokens },
        debug: false,
        numThreads: Math.max(1, Math.min(16, Math.trunc(this.numThreads) || 4)),
        provider: 'cpu',
      },
      maxNumSentences: 1,
    };
    const loading = (async () => {
      let tts;
      try {
        if (typeof modules.sherpa.OfflineTts.createAsync === 'function') {
          tts = await modules.sherpa.OfflineTts.createAsync(config);
        } else {
          tts = new modules.sherpa.OfflineTts(config);
        }
      } catch (cause) {
        throw new VoiceLiveError('runtime', `Could not load the local voice ${voiceId}: ${cause?.message ?? String(cause)}`, { cause, retryable: false });
      }
      throwIfAborted(signal);
      if (tts.sampleRate !== this.manifest.sampleRate) {
        throw new VoiceLiveError('runtime', `Voice ${voiceId} uses ${tts.sampleRate} Hz instead of the declared ${this.manifest.sampleRate} Hz`, { retryable: false });
      }
      const model = { tts, sherpa: modules.sherpa, phonemizer: modules.phonemizer, voice };
      this.models.set(voiceId, model);
      return model;
    })();
    this.loading.set(voiceId, loading);
    try {
      return await loading;
    } catch (error) {
      if (isAbort(error, signal)) throw abortReason(signal);
      throw error;
    } finally {
      if (this.loading.get(voiceId) === loading) this.loading.delete(voiceId);
    }
  }

  async warm(voiceIds = this.manifest.voices.map(voice => voice.id), signal) {
    for (const voiceId of voiceIds) {
      throwIfAborted(signal);
      await this.getModel(voiceId, signal);
    }
  }

  /**
   * Stream 16-bit mono little-endian PCM as native synthesis produces it.
   * @param {{text: string, voice: string}} input
   * @param {AbortSignal} [signal]
   * @returns {AsyncGenerator<Uint8Array>}
   */
  async *synthesize(input, signal) {
    throwIfAborted(signal);
    if (typeof input?.text !== 'string' || input.text.trim().length === 0) {
      throw new VoiceLiveError('text-rejected', 'Voice Live needs non-empty text to synthesize', { retryable: false });
    }
    if (input.text.length > this.manifest.maxCharacters) {
      throw new VoiceLiveError('text-rejected', `Voice Live accepts at most ${this.manifest.maxCharacters} characters per request`, { retryable: false });
    }
    this.voice(input.voice);
    const model = await this.getModel(input.voice, signal);
    throwIfAborted(signal);

    let sentences;
    try {
      sentences = model.phonemizer.phonemize(input.text, model.tts.lang || 'ru');
    } catch (cause) {
      throw new VoiceLiveError('engine', `Russian text phonemization failed: ${cause?.message ?? String(cause)}`, { cause });
    }
    const phonemeCodepoints = (sentences ?? []).filter(sentence => Array.isArray(sentence) && sentence.length > 0);
    if (phonemeCodepoints.length === 0) {
      throw new VoiceLiveError('text-rejected', 'The text produced no pronounceable fragments', { retryable: false });
    }

    const generationConfig = new model.sherpa.GenerationConfig({
      phonemeCodepoints,
      sid: 0,
      speed: this.manifest.speed ?? 1.0,
      silenceScale: 0.2,
    });
    const chunks = [];
    let emittedSamples = 0;
    let finished = false;
    let failure;
    let stopped = false;
    let wake;
    const notify = () => { const resolve = wake; wake = undefined; resolve?.(); };
    const onAbort = () => { stopped = true; notify(); };
    signal?.addEventListener('abort', onAbort, { once: true });

    let nativePromise;
    try {
      nativePromise = Promise.resolve(model.tts.generateAsync({
        text: '',
        generationConfig,
        // Electron forbids external ArrayBuffers returned by native addons. The addon copies samples into
        // an ordinary V8-owned buffer only when this is explicitly false; DSH's Host runs under Electron.
        enableExternalBuffer: false,
        onProgress: info => {
          if (stopped || signal?.aborted) return 0;
          const samples = info?.samples;
          if (samples !== undefined && samples.length > 0) {
            emittedSamples += samples.length;
            chunks.push(samples);
            notify();
          }
          return 1;
        },
      }));
    } catch (cause) {
      signal?.removeEventListener('abort', onAbort);
      throw new VoiceLiveError('engine', `Local speech synthesis failed: ${cause?.message ?? String(cause)}`, { cause });
    }
    nativePromise.then(audio => {
      if (!stopped && !signal?.aborted && audio?.samples !== undefined && audio.samples.length > emittedSamples) {
        chunks.push(audio.samples.subarray(emittedSamples));
        emittedSamples = audio.samples.length;
      }
      finished = true;
      notify();
    }, error => {
      failure = error;
      finished = true;
      notify();
    });

    try {
      for (;;) {
        if (signal?.aborted) throw abortReason(signal);
        if (chunks.length > 0) {
          const pcm = floatToPcm16(chunks.shift());
          if (pcm.length > 0) yield pcm;
          continue;
        }
        if (failure !== undefined) {
          throw new VoiceLiveError('engine', `Local speech synthesis failed: ${failure?.message ?? String(failure)}`, { cause: failure });
        }
        if (finished) break;
        await new Promise(resolve => { wake = resolve; });
      }
    } finally {
      stopped = true;
      signal?.removeEventListener('abort', onAbort);
      wake = undefined;
      nativePromise.catch(() => {});
    }
  }

  dispose() {
    this.models.clear();
    this.loading.clear();
  }
}
