/** Verified Silero VAD asset (reusing DSH's verified cache when present) and endpoint helpers. */

import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { downloadVerifiedFile } from 'dsh-voice-live-tts/lib/download.js';
import { matchesFile } from 'dsh-voice-live-tts/lib/hash.js';
import { VoiceLiveError, errorSummary, isAbort } from 'dsh-voice-live-tts/lib/errors.js';

export const vadModel = JSON.parse(readFileSync(new URL('../assets/vad-models.json', import.meta.url), 'utf8')).silero;
const required = createRequire(import.meta.url);
const SAMPLE_RATE = 16000;

/** Owns the small pinned model file; start() is idempotent, retry() keeps a verified file. */
export class SileroVadRuntime {
  constructor({ cacheDir = join(homedir(), '.dsh', 'voice-live', 'vad'), existing = [join(homedir(), '.dsh', 'speech-to-text', 'sensevoice', 'models', 'silero', 'silero_vad.onnx')], numThreads = 1 } = {}) {
    this.cacheDir = resolve(cacheDir);
    this.destination = join(this.cacheDir, 'models', 'silero_vad.onnx');
    this.existing = existing;
    this.numThreads = numThreads;
    this.modelPath = undefined;
    this.modules = undefined;
    this.controller = undefined;
    this.listeners = new Set();
    this.state = { phase: 'idle', percent: 0, completedBytes: 0, totalBytes: vadModel.bytes, error: null };
  }

  snapshot() { return { ...this.state, error: this.state.error === null ? null : { ...this.state.error } }; }
  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  set(patch) { this.state = { ...this.state, ...patch }; for (const listener of this.listeners) { try { listener(this.snapshot()); } catch { /* diagnostics */ } } }

  start() {
    if (this.state.phase === 'checking' || this.state.phase === 'downloading' || this.state.phase === 'ready') return false;
    const controller = new AbortController();
    this.controller = controller;
    void this.prepare(controller.signal);
    return true;
  }

  async prepare(signal) {
    this.set({ phase: 'checking', percent: 0, completedBytes: 0, error: null });
    try {
      let found;
      for (const candidate of [this.destination, ...this.existing]) {
        if (await matchesFile(candidate, vadModel, signal)) { found = candidate; break; }
      }
      if (found === undefined) {
        await mkdir(dirname(this.destination), { recursive: true });
        this.set({ phase: 'downloading', percent: 0 });
        await downloadVerifiedFile({
          url: vadModel.url, destination: this.destination, bytes: vadModel.bytes, sha256: vadModel.sha256, signal,
          onProgress: progress => this.set({
            phase: 'downloading', completedBytes: progress.completedBytes ?? 0, totalBytes: progress.totalBytes ?? vadModel.bytes,
            percent: Math.min(100, Math.floor(100 * (progress.completedBytes ?? 0) / (progress.totalBytes ?? vadModel.bytes))),
          }),
        });
        found = this.destination;
      }
      if (signal.aborted) return;
      this.requireSherpa();
      this.modelPath = found;
      this.set({ phase: 'ready', percent: 100, completedBytes: vadModel.bytes, totalBytes: vadModel.bytes, error: null });
    } catch (error) {
      if (this.controller?.signal !== signal) return;
      if (signal.aborted || isAbort(error)) { this.set({ phase: 'cancelled', error: null }); return; }
      this.set({ phase: 'failed', error: errorSummary(error) });
    } finally { if (this.controller?.signal === signal) this.controller = undefined; }
  }

  retry() { if (this.state.phase === 'ready' || this.state.phase === 'downloading') return false; return this.start(); }
  cancel() { if (this.controller === undefined) return false; this.controller.abort(new DOMException('VAD preparation cancelled', 'AbortError')); this.controller = undefined; this.set({ phase: 'cancelled' }); return true; }

  requireSherpa() {
    if (this.modules !== undefined) return this.modules;
    const sherpa = required('sherpa-onnx-node');
    if (required('sherpa-onnx-node/package.json').version !== '2.0.4') throw new VoiceLiveError('runtime-version', 'Silero VAD requires pinned sherpa-onnx-node@2.0.4', { retryable: false });
    this.modules = sherpa;
    return sherpa;
  }

  get ready() { return this.state.phase === 'ready' && this.modelPath !== undefined; }

  /** A per-utterance detector; buffers are copied out with enableExternalBuffer=false for Electron. */
  createDetector({ threshold = 0.5, minSilenceDuration = 0.5, minSpeechDuration = 0.25, maxSpeechDuration = 30 } = {}) {
    if (!this.ready) throw new VoiceLiveError('vad-unavailable', 'Silero VAD is not ready', { retryable: true });
    const sherpa = this.requireSherpa();
    const detector = new sherpa.Vad({
      sileroVad: { model: this.modelPath, threshold, minSilenceDuration, minSpeechDuration, maxSpeechDuration, windowSize: 512 },
      sampleRate: SAMPLE_RATE, numThreads: this.numThreads, provider: 'cpu', debug: 0,
    }, maxSpeechDuration + minSilenceDuration + 1);
    return new VadEndpoint(detector);
  }

  dispose() { this.controller?.abort(new DOMException('Voice Live disposed', 'AbortError')); this.controller = undefined; }
}

/** Accumulates arbitrary 16 kHz microphone chunks and feeds exact 512-sample Silero frames. */
export class VadEndpoint {
  constructor(detector) { this.detector = detector; this.leftover = new Float32Array(0); this.completed = []; }

  feed(samples) {
    if (!(samples instanceof Float32Array) || samples.length === 0) return;
    const combined = new Float32Array(this.leftover.length + samples.length);
    combined.set(this.leftover); combined.set(samples, this.leftover.length);
    let offset = 0;
    for (; offset + 512 <= combined.length; offset += 512) {
      this.detector.acceptWaveform(combined.subarray(offset, offset + 512));
      this.drain();
    }
    this.leftover = combined.slice(offset);
  }

  drain() {
    while (!this.detector.isEmpty()) {
      const segment = this.detector.front(false);
      this.completed.push(Float32Array.from(segment.samples));
      this.detector.pop();
    }
  }

  /** Call at manual stop to emit a currently open utterance; no made-up samples are appended. */
  flush() { this.detector.flush(); this.drain(); return this.completed; }

  take() { return this.completed.shift(); }
  reset() { this.leftover = new Float32Array(0); this.completed = []; this.detector.reset(); }
}

export function f32ToPcm16(samples) {
  const pcm = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i] ?? 0));
    pcm.writeInt16LE(Math.round(value < 0 ? value * 0x8000 : value * 0x7fff), i * 2);
  }
  return pcm;
}
