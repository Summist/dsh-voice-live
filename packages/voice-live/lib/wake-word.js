/** Always-on candidate matcher and compact Russian streaming wake-word runtime (stage 3A foundation). */

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { TtsPreparation } from 'dsh-voice-live-tts/lib/preparation.js';
import { VoiceLiveError, throwIfAborted } from 'dsh-voice-live-tts/lib/errors.js';

export const DEFAULT_KEYWORD = 'Дипсик';
export const DEFAULT_ALIASES = Object.freeze(['дипсик', 'дип сик', 'deepseek', 'deep seek']);

/** Case, ё, punctuation and spacing normalization used only for matching recognized text. */
export function normalizeSpeech(text) {
  return String(text ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** @param {string} keyword @param {string[]} [aliases] */
export function buildWakeTerms(keyword = DEFAULT_KEYWORD, aliases = DEFAULT_ALIASES) {
  const terms = [];
  for (const candidate of [keyword, ...aliases]) {
    const normalized = normalizeSpeech(candidate);
    if (normalized.length >= 3 && !terms.includes(normalized)) terms.push(normalized);
  }
  if (terms.length === 0) throw new VoiceLiveError('bad-config', 'Wake keyword must contain at least three letters or digits', { retryable: false });
  return terms;
}

/**
 * Search recognized partial text for a complete configured term, never inside another word.
 * @param {string} text
 * @param {{keyword?: string, aliases?: string[]}} [config]
 */
export function findWakeWord(text, config = {}) {
  const normalized = normalizeSpeech(text);
  if (normalized.length === 0) return null;
  const padded = ` ${normalized} `;
  let best;
  for (const term of buildWakeTerms(config.keyword ?? DEFAULT_KEYWORD, config.aliases ?? DEFAULT_ALIASES)) {
    const at = padded.indexOf(` ${term} `);
    if (at < 0) continue;
    if (best === undefined || at < best.paddedIndex || (at === best.paddedIndex && term.length > best.term.length)) best = { term, paddedIndex: at };
  }
  if (best === undefined) return null;
  const start = best.paddedIndex;
  const end = start + best.term.length + 1;
  return { term: best.term, normalized, remainder: padded.slice(end).trim() };
}

/**
 * Stateful matcher for evolving partial transcripts. Emits each term once until reset or a different term is heard.
 */
export class WakeWordDetector {
  constructor(config = {}) {
    this.config = config;
    this.lastTerm = undefined;
  }

  feed(text) {
    const hit = findWakeWord(text, this.config);
    if (hit === null || hit.term === this.lastTerm) return null;
    this.lastTerm = hit.term;
    return hit;
  }

  reset() { this.lastTerm = undefined; }
}

const manifest = JSON.parse(readFileSync(new URL('../assets/wake-models.json', import.meta.url), 'utf8'));
const required = createRequire(import.meta.url);

/** Shared 16 kHz streaming Zipformer recognizer; each microphone session owns a cheap separate stream. */
export class WakeRecognizerEngine {
  constructor({ cacheDir, numThreads = 2 }) {
    this.cacheDir = cacheDir;
    this.numThreads = numThreads;
    this.modules = undefined;
    this.recognizer = undefined;
    this.loading = undefined;
  }

  checkRuntime() {
    if (this.modules !== undefined) return this.modules;
    let sherpa;
    try { sherpa = required('sherpa-onnx-node'); } catch (cause) {
      throw new VoiceLiveError('runtime-missing', 'Wake-word detection needs bundled sherpa-onnx-node.', { cause, retryable: false });
    }
    if (required('sherpa-onnx-node/package.json').version !== manifest.runtime.sherpaOnnxNode) {
      throw new VoiceLiveError('runtime-version', 'sherpa-onnx-node does not match the pinned wake-word runtime.', { retryable: false });
    }
    this.modules = sherpa;
    return sherpa;
  }

  async warm(ids, signal) {
    if (ids.length !== 1 || ids[0] !== 'wake-ru') throw new VoiceLiveError('runtime', 'Unexpected wake model manifest', { retryable: false });
    await this.load(signal);
  }

  async load(signal) {
    throwIfAborted(signal);
    if (this.recognizer !== undefined) return this.recognizer;
    if (this.loading !== undefined) return await this.loading;
    const sherpa = this.checkRuntime();
    const dir = join(this.cacheDir, 'models', 'wake-ru');
    const config = {
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        transducer: { encoder: join(dir, 'encoder.int8.onnx'), decoder: join(dir, 'decoder.onnx'), joiner: join(dir, 'joiner.int8.onnx') },
        tokens: join(dir, 'tokens.txt'), numThreads: this.numThreads, provider: 'cpu', debug: 0,
      },
      decodingMethod: 'greedy_search', maxActivePaths: 4, enableEndpoint: 1,
      rule1MinTrailingSilence: 2.4, rule2MinTrailingSilence: 1.2, rule3MinUtteranceLength: 20,
    };
    const loading = (async () => {
      const recognizer = typeof sherpa.OnlineRecognizer.createAsync === 'function'
        ? await sherpa.OnlineRecognizer.createAsync(config)
        : new sherpa.OnlineRecognizer(config);
      this.recognizer = recognizer;
      return recognizer;
    })();
    this.loading = loading;
    try { return await loading; } catch (cause) {
      throw new VoiceLiveError('runtime', `Could not load the wake-word model: ${cause?.message ?? String(cause)}`, { cause, retryable: false });
    } finally { if (this.loading === loading) this.loading = undefined; }
  }

  dispose() { this.recognizer = undefined; this.loading = undefined; }
}

/** Downloads/verifies the pinned detector through the shared loader; no always-on microphone is started here. */
export class LocalWakeRuntime {
  constructor({ cacheDir = join(homedir(), '.dsh', 'voice-live', 'wake'), numThreads = 2 } = {}) {
    this.cacheDir = resolve(cacheDir);
    this.engine = new WakeRecognizerEngine({ cacheDir: this.cacheDir, numThreads });
    this.preparation = new TtsPreparation({ manifest, cacheDir: this.cacheDir, engine: this.engine });
  }

  get ready() { return this.preparation.snapshot().phase === 'ready'; }

  /** Feed one already-resampled 16 kHz mono float chunk into a session-owned stream and decode available frames. */
  feed(stream, samples) {
    if (!this.ready || this.engine.recognizer === undefined) throw new VoiceLiveError('wake-unavailable', 'Wake-word model is not ready', { retryable: true });
    const recognizer = this.engine.recognizer;
    stream.acceptWaveform({ samples, sampleRate: 16000 });
    while (recognizer.isReady(stream)) recognizer.decode(stream);
    return String(recognizer.getResult(stream).text ?? '');
  }

  async dispose() {
    await this.preparation.dispose();
    this.engine.dispose();
  }
}
