/** Voice orchestration: local GigaAM transcript -> steering the current DSH session -> local TTS reply. */

import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { VoiceLiveError, errorSummary } from 'dsh-voice-live-tts/lib/errors.js';
import { buildWakeTerms, WakeWordDetector, findWakeWord, normalizeSpeech } from './wake-word.js';
import { f32ToPcm16 } from './vad.js';
import { describeQuestion, describeApproval, questionVoiceSpec } from './interactions.js';

function messageText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('\n');
}

export const PREFERENCE_DEFAULTS = Object.freeze({
  volume: 1, rate: 1, microphoneId: '', ttsVoice: 'dmitri',
  phraseEndDelayMs: 500, vadThreshold: 0.5, vadMinSpeechMs: 250, vadMaxPhraseSec: 30, wakeFeedMs: 100,
  sttEngine: null,
});
export const TTS_VOICE_IDS = Object.freeze(['dmitri', 'denis']);
export const STT_ENGINE_IDS = Object.freeze(['codeswitch', 'gigaam']);
export const WAKE_LEASE_MS = 5000;
export const WAKE_ARM_GRACE_MS = 30000;

function boundedNumber(value, fallback, min, max, { integer = false, digits = 2 } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const clamped = Math.min(max, Math.max(min, value));
  if (integer) return Math.round(clamped);
  return Number(clamped.toFixed(digits));
}

/** Normalize persisted/raw configuration into bounded, UI-safe preferences. */
export function normalizePreferences(raw = {}) {
  return {
    volume: boundedNumber(raw.volume, PREFERENCE_DEFAULTS.volume, 0, 1),
    rate: boundedNumber(raw.rate, PREFERENCE_DEFAULTS.rate, 0.5, 2),
    microphoneId: typeof raw.microphoneId === 'string' ? raw.microphoneId.slice(0, 300) : PREFERENCE_DEFAULTS.microphoneId,
    ttsVoice: TTS_VOICE_IDS.includes(raw.ttsVoice) ? raw.ttsVoice : PREFERENCE_DEFAULTS.ttsVoice,
    phraseEndDelayMs: boundedNumber(raw.phraseEndDelayMs, PREFERENCE_DEFAULTS.phraseEndDelayMs, 200, 5000, { integer: true }),
    vadThreshold: boundedNumber(raw.vadThreshold, PREFERENCE_DEFAULTS.vadThreshold, 0.05, 0.95),
    vadMinSpeechMs: boundedNumber(raw.vadMinSpeechMs, PREFERENCE_DEFAULTS.vadMinSpeechMs, 50, 3000, { integer: true }),
    vadMaxPhraseSec: boundedNumber(raw.vadMaxPhraseSec, PREFERENCE_DEFAULTS.vadMaxPhraseSec, 5, 120, { integer: true }),
    wakeFeedMs: boundedNumber(raw.wakeFeedMs, PREFERENCE_DEFAULTS.wakeFeedMs, 50, 500, { integer: true }),
    sttEngine: STT_ENGINE_IDS.includes(raw.sttEngine) ? raw.sttEngine : PREFERENCE_DEFAULTS.sttEngine,
  };
}

export function wavFromPcm(pcm, sampleRate) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii'); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii'); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii'); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Split long assistant text into synthesizable pieces without sending partial samples to TTS. */
export function splitForSpeech(text, max = 700) {
  let rest = String(text).replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  const chunks = [];
  while (rest.length > max) {
    let cut = -1;
    for (const mark of ['. ', '! ', '? ', '; ', '.\n', '!\n', '?\n', '\n']) {
      const at = rest.lastIndexOf(mark, max - 1);
      if (at > cut) cut = at + (mark.startsWith('\n') ? 0 : 1);
    }
    if (cut < Math.floor(max * 0.35)) {
      const space = rest.lastIndexOf(' ', max - 1);
      cut = space > 0 ? space + 1 : max;
    }
    const piece = rest.slice(0, cut).trim();
    if (piece.length > 0) chunks.push(piece);
    rest = rest.slice(cut).trim();
  }
  if (rest.length > 0) chunks.push(rest);
  return chunks;
}

export class VoiceLiveService {
  constructor({ ctx, stt, wake, vad, wakeConfig = {}, audioPrefs = {}, persistSettings, version = '0.1.0' }) {
    this.ctx = ctx;
    this.stt = stt;
    this.wake = wake;
    this.vad = vad;
    this.persistSettings = persistSettings;
    this.audioPrefs = normalizePreferences(audioPrefs);
    this.wakeConfig = { keyword: wakeConfig.keyword ?? 'Дипсик', aliases: wakeConfig.aliases ?? [] };
    buildWakeTerms(this.wakeConfig.keyword, this.wakeConfig.aliases);
    this.version = version;
    this.state = {
      revision: 0, phase: 'idle', sessionId: null, transcript: '', response: '', audio: null, error: null, updatedAt: Date.now(),
    };
    this.audio = new Map();
    this.pending = new Map();
    this.speechController = undefined;
    this.shutdown = new AbortController();
    this.wakeArmed = false;
    this.wakeArmedAt = 0;
    this.wakeLastFeedAt = 0;
    this.wakeSessionId = null;
    this.wakeDetection = null;
    this.wakeDetector = new WakeWordDetector(this.wakeConfig);
    this.wakeCapturing = false;
    this.wakeRemainder = '';
    this.lastWakeText = '';
    this.wakeJobs = Promise.resolve();
    this.vadEndpoint = undefined;
    this.interaction = null;
    this.voiceGate = null;
  }

  snapshot() { return { ...this.state, audio: this.state.audio === null ? null : { ...this.state.audio }, error: this.state.error === null ? null : { ...this.state.error } }; }

  emit(sessionId, patch) {
    this.state = {
      ...this.state, ...patch, sessionId, revision: this.state.revision + 1, updatedAt: Date.now(),
    };
  }

  statusPayload() {
    this.sweepWakeLease();
    const ttsSnapshot = this.ctx.textToSpeech.snapshot();
    const selected = ttsSnapshot.providers.find(provider => provider.id === ttsSnapshot.selected);
    return {
      ...this.snapshot(),
      version: this.version,
      tts: { selected: ttsSnapshot.selected, available: selected?.availability.phase === 'ready' ? true : false, voice: selected?.voice ?? null },
      stt: { ...this.stt.preparation.snapshot(), model: this.stt.modelId ?? null, engine: this.audioPrefs.sttEngine },
      wake: this.wake === undefined ? null : {
        ...this.wake.preparation.snapshot(), model: 'wake-ru', keyword: this.wakeConfig.keyword, aliases: [...this.wakeConfig.aliases],
        armed: this.wakeArmed, capturing: this.wakeCapturing, remainder: this.wakeRemainder.trim(), sessionId: this.wakeSessionId, detected: this.wakeDetection === null ? null : { ...this.wakeDetection },
      },
      vad: this.vad === undefined ? null : this.vad.snapshot(),
      interaction: this.interaction === null ? null : { ...this.interaction },
      preferences: { ...this.audioPrefs },
    };
  }

  retryStt() { return this.stt.preparation.retry(); }
  cancelStt() { return this.stt.preparation.cancel(); }
  retryWake() { return this.wake?.preparation.retry() ?? false; }
  cancelWake() { return this.wake?.preparation.cancel() ?? false; }
  setWakeConfig({ keyword, aliases }) {
    const terms = buildWakeTerms(keyword, aliases);
    this.wakeConfig = { keyword, aliases: [...aliases] };
    this.wakeDetector = new WakeWordDetector(this.wakeConfig);
    return { keyword, aliases: [...aliases], terms };
  }
  async updateWakeSettings({ keyword, aliases, volume, rate, microphoneId, ttsVoice, phraseEndDelayMs, vadThreshold, vadMinSpeechMs, vadMaxPhraseSec, wakeFeedMs, sttEngine }) {
    if (typeof keyword !== 'string' || keyword.trim().length < 3 || keyword.trim().length > 80) throw new VoiceLiveError('bad-settings', 'Ключевое слово должно содержать от 3 до 80 символов.', { retryable: false });
    if (!Array.isArray(aliases) || aliases.length > 24 || aliases.some(alias => typeof alias !== 'string' || alias.trim().length > 80)) throw new VoiceLiveError('bad-settings', 'Алиасы должны быть списком строк длиной до 80 символов (не больше 24).', { retryable: false });
    if (this.wakeArmed || this.wakeCapturing) throw new VoiceLiveError('wake-busy', 'Сначала остановите прослушивание, затем меняйте ключевое слово.', { retryable: true });
    const trimmedAliases = aliases.map(alias => alias.trim()).filter(Boolean);
    const next = { keyword: keyword.trim(), aliases: trimmedAliases.filter((alias, index) => trimmedAliases.findIndex(other => other.toLowerCase() === alias.toLowerCase()) === index) };
    buildWakeTerms(next.keyword, next.aliases);
    const previous = { keyword: this.wakeConfig.keyword, aliases: [...this.wakeConfig.aliases] };
    const previousPrefs = { ...this.audioPrefs };
    const nextPrefs = { ...this.audioPrefs };
    if (volume !== undefined) {
      if (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0 || volume > 1) throw new VoiceLiveError('bad-settings', 'Громкость должна быть числом от 0 до 1.', { retryable: false });
      nextPrefs.volume = Math.round(volume * 100) / 100;
    }
    if (rate !== undefined) {
      if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0.5 || rate > 2) throw new VoiceLiveError('bad-settings', 'Скорость речи должна быть числом от 0.5 до 2.', { retryable: false });
      nextPrefs.rate = Math.round(rate * 100) / 100;
    }
    if (microphoneId !== undefined) {
      if (typeof microphoneId !== 'string' || microphoneId.length > 300) throw new VoiceLiveError('bad-settings', 'Некорректный идентификатор микрофона.', { retryable: false });
      nextPrefs.microphoneId = microphoneId.trim();
    }
    if (ttsVoice !== undefined) {
      if (!TTS_VOICE_IDS.includes(ttsVoice)) throw new VoiceLiveError('bad-settings', 'Выбран неизвестный локальный голос.', { retryable: false });
      nextPrefs.ttsVoice = ttsVoice;
    }
    if (phraseEndDelayMs !== undefined) {
      if (!Number.isInteger(phraseEndDelayMs) || phraseEndDelayMs < 200 || phraseEndDelayMs > 5000) throw new VoiceLiveError('bad-settings', 'Задержка завершения фразы должна быть целым числом от 200 до 5000 мс.', { retryable: false });
      nextPrefs.phraseEndDelayMs = phraseEndDelayMs;
    }
    if (vadThreshold !== undefined) {
      if (typeof vadThreshold !== 'number' || !Number.isFinite(vadThreshold) || vadThreshold < 0.05 || vadThreshold > 0.95) throw new VoiceLiveError('bad-settings', 'Порог VAD должен быть числом от 0.05 до 0.95.', { retryable: false });
      nextPrefs.vadThreshold = Math.round(vadThreshold * 100) / 100;
    }
    if (vadMinSpeechMs !== undefined) {
      if (!Number.isInteger(vadMinSpeechMs) || vadMinSpeechMs < 50 || vadMinSpeechMs > 3000) throw new VoiceLiveError('bad-settings', 'Минимальная длительность речи должна быть целым числом от 50 до 3000 мс.', { retryable: false });
      nextPrefs.vadMinSpeechMs = vadMinSpeechMs;
    }
    if (vadMaxPhraseSec !== undefined) {
      if (!Number.isInteger(vadMaxPhraseSec) || vadMaxPhraseSec < 5 || vadMaxPhraseSec > 120) throw new VoiceLiveError('bad-settings', 'Максимальная длина фразы должна быть целым числом от 5 до 120 секунд.', { retryable: false });
      nextPrefs.vadMaxPhraseSec = vadMaxPhraseSec;
    }
    if (wakeFeedMs !== undefined) {
      if (!Number.isInteger(wakeFeedMs) || wakeFeedMs < 50 || wakeFeedMs > 500) throw new VoiceLiveError('bad-settings', 'Интервал отправки микрофона должен быть целым числом от 50 до 500 мс.', { retryable: false });
      nextPrefs.wakeFeedMs = wakeFeedMs;
    }
    if (sttEngine !== undefined) {
      if (!STT_ENGINE_IDS.includes(sttEngine)) throw new VoiceLiveError('bad-settings', 'Выбран неизвестный движок распознавания речи.', { retryable: false });
      nextPrefs.sttEngine = sttEngine;
    }
    this.setWakeConfig(next);
    this.audioPrefs = nextPrefs;
    try {
      if (nextPrefs.ttsVoice !== previousPrefs.ttsVoice && typeof this.ctx.textToSpeech?.configure === 'function') {
        await this.ctx.textToSpeech.configure({ voice: nextPrefs.ttsVoice });
      }
      if (typeof this.persistSettings !== 'function') throw new Error('Configuration persistence is unavailable');
      await this.persistSettings(next, nextPrefs);
      return { keyword: next.keyword, aliases: [...next.aliases], terms: buildWakeTerms(next.keyword, next.aliases), preferences: { ...nextPrefs }, persisted: true };
    } catch (cause) {
      this.setWakeConfig(previous);
      this.audioPrefs = previousPrefs;
      if (nextPrefs.ttsVoice !== previousPrefs.ttsVoice && typeof this.ctx.textToSpeech?.configure === 'function') {
        try { await this.ctx.textToSpeech.configure({ voice: previousPrefs.ttsVoice }); } catch { /* rollback is best-effort */ }
      }
      throw new VoiceLiveError('settings-save', `Не удалось сохранить настройки: ${cause?.message ?? String(cause)}`, { cause });
    }
  }
  /** Build Silero with the user's phrase-end delay, sensitivity and duration limits. */
  createWakeVad() {
    if (this.vad === undefined) return undefined;
    return this.vad.createDetector({
      threshold: this.audioPrefs.vadThreshold,
      minSilenceDuration: this.audioPrefs.phraseEndDelayMs / 1000,
      minSpeechDuration: this.audioPrefs.vadMinSpeechMs / 1000,
      maxSpeechDuration: this.audioPrefs.vadMaxPhraseSec,
    });
  }
  armWake(sessionId) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) throw new VoiceLiveError('bad-request', 'A Session id is required', { retryable: false });
    if (this.wake === undefined || !this.wake.ready) throw new VoiceLiveError('wake-unavailable', 'Wake-word model is not ready', { retryable: true });
    if (this.vad !== undefined && !this.vad.ready) throw new VoiceLiveError('vad-unavailable', 'Silero VAD is not ready', { retryable: true });
    if (this.engineSessionId !== sessionId || this.engineSession === undefined) {
      this.engineSession = this.wake.engine.recognizer.createStream();
      this.engineSessionId = sessionId;
    } else {
      this.wake.engine.recognizer.reset(this.engineSession);
    }
    this.wakeDetector = new WakeWordDetector(this.wakeConfig);
    this.wakeArmed = true;
    this.wakeArmedAt = Date.now();
    this.wakeLastFeedAt = 0;
    this.wakeCapturing = false;
    this.wakeRemainder = '';
    this.lastWakeText = '';
    this.wakeSessionId = sessionId;
    this.wakeDetection = null;
    this.vadEndpoint = this.createWakeVad();
    return true;
  }
  disarmWake(sessionId) {
    if (this.wakeSessionId !== sessionId || !this.wakeArmed) return false;
    let finalText = this.lastWakeText;
    const capturing = this.wakeCapturing;
    const segment = capturing && this.vadEndpoint !== undefined ? this.vadEndpoint.flush().at(-1) : undefined;
    // Manual stop cuts trailing silence. Flush the streaming decoder with silence so it commits the last words.
    if (capturing && this.engineSession !== undefined) {
      finalText = this.wake.feed(this.engineSession, new Float32Array(16000));
      const flushed = findWakeWord(finalText, this.wakeConfig);
      if (flushed !== null) this.wakeRemainder = flushed.remainder;
      this.lastWakeText = finalText;
    }
    this.wakeArmed = false;
    this.wakeArmedAt = 0;
    this.wakeLastFeedAt = 0;
    this.wakeCapturing = false;
    this.wakeDetector.reset();
    this.vadEndpoint?.reset();
    this.vadEndpoint = undefined;
    if (this.engineSession !== undefined) this.wake?.engine.recognizer.reset(this.engineSession);
    if (capturing) {
      if (this.vad !== undefined) {
        if (segment !== undefined && segment.length > 0) {
          this.wakeDetection = { ...(this.wakeDetection ?? { keyword: this.wakeConfig.keyword }), remainder: this.wakeRemainder.trim() };
          void this.executeWakeAudio(sessionId, segment);
        } else this.emit(sessionId, { phase: 'error', audio: null, error: { code: 'wake-no-command', message: 'После ключевого слова команда не распознана.', retryable: true } });
        return true;
      }
      const hit = findWakeWord(finalText, this.wakeConfig);
      const command = (hit?.remainder ?? this.wakeRemainder).trim();
      if (command.length >= 2) {
        this.wakeDetection = { ...(this.wakeDetection ?? { keyword: hit?.term ?? this.wakeConfig.keyword }), remainder: command };
        void this.executeWakeCommand(sessionId, command);
      } else this.emit(sessionId, { phase: 'error', audio: null, error: { code: 'wake-no-command', message: 'После ключевого слова команда не распознана.', retryable: true } });
    }
    return true;
  }
  /** Process 16 kHz mono PCM16 only in memory for a configured wake word; never persists or sends it to STT. */
  feedWake(sessionId, pcm) {
    if (typeof sessionId !== 'string' || this.wakeSessionId !== sessionId || !this.wakeArmed) return { armed: false, detected: null };
    if (!Buffer.isBuffer(pcm) || pcm.length < 2 || pcm.length % 2 !== 0) throw new VoiceLiveError('bad-audio', 'Expected 16 kHz mono signed 16-bit PCM', { retryable: false });
    if (this.wake === undefined || !this.wake.ready) throw new VoiceLiveError('wake-unavailable', 'Wake-word model is not ready', { retryable: true });
    this.wakeLastFeedAt = Date.now();
    const samples = new Float32Array(pcm.length / 2);
    for (let i = 0; i < samples.length; i += 1) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    const text = this.wake.feed(this.engineSession, samples);
    this.lastWakeText = text;
    const hit = this.wakeDetector.feed(text);
    let found = null;
    if (hit !== null) {
      if (this.state.sessionId === sessionId && (this.state.phase === 'speaking' || this.state.phase === 'synthesizing')) this.interrupt(sessionId);
      this.wakeCapturing = true;
      this.wakeRemainder = hit.remainder;
      this.wakeDetection = { keyword: hit.term, remainder: hit.remainder, at: Date.now() };
      found = hit.term;
    } else if (this.wakeCapturing) {
      const current = findWakeWord(text, this.wakeConfig);
      if (current !== null) {
        this.wakeRemainder = current.remainder;
        if (this.wakeDetection !== null) this.wakeDetection.remainder = current.remainder;
      }
    }
    if (this.vadEndpoint !== undefined) {
      this.vadEndpoint.feed(samples);
      let segment;
      while ((segment = this.vadEndpoint.take()) !== undefined) {
        if (!this.wakeCapturing || segment.length === 0) continue;
        const finalRemainder = this.wakeRemainder.trim();
        // Keep the microphone stream alive: immediately re-arm a fresh detector and VAD for the next wake word.
        this.wakeCapturing = false;
        this.wakeRemainder = '';
        this.lastWakeText = '';
        this.wakeDetector = new WakeWordDetector(this.wakeConfig);
        this.wake.engine.recognizer.reset(this.engineSession);
        this.vadEndpoint = this.createWakeVad();
        this.wakeDetection = null;
        this.wakeArmed = true;
        this.wakeJobs = this.wakeJobs.then(() => this.executeWakeAudio(sessionId, segment)).catch(() => {});
        return { armed: true, detected: found, remainder: '', finalRemainder, completed: true, vad: true };
      }
    } else if (this.wakeCapturing && this.wake.engine.recognizer.isEndpoint(this.engineSession)) {
      const command = this.wakeRemainder.trim();
      this.wakeArmed = false;
      this.wakeCapturing = false;
      this.wakeDetector.reset();
      this.wake.engine.recognizer.reset(this.engineSession);
      this.wakeDetection = { ...this.wakeDetection, remainder: command };
      if (command.length >= 2) void this.executeWakeCommand(sessionId, command);
      else this.emit(sessionId, { phase: 'error', audio: null, error: { code: 'wake-no-command', message: 'После ключевого слова команда не распознана.', retryable: true } });
      return { armed: false, detected: found, remainder: command, completed: true };
    }
    return { armed: true, detected: found, remainder: this.wakeRemainder, completed: false };
  }

  /** Release the single global microphone binding if its owning UI stops sending audio (reload, crash or closed tab). */
  sweepWakeLease(now = Date.now()) {
    if (!this.wakeArmed) return false;
    const receivedAudio = this.wakeLastFeedAt > 0;
    const reference = receivedAudio ? this.wakeLastFeedAt : this.wakeArmedAt;
    const lease = receivedAudio ? WAKE_LEASE_MS : WAKE_ARM_GRACE_MS;
    if (now - reference <= lease) return false;
    this.wakeArmed = false;
    this.wakeArmedAt = 0;
    this.wakeLastFeedAt = 0;
    this.wakeCapturing = false;
    this.wakeDetection = null;
    this.wakeRemainder = '';
    this.lastWakeText = '';
    this.wakeSessionId = null;
    this.wakeDetector.reset();
    this.vadEndpoint?.reset();
    this.vadEndpoint = undefined;
    if (this.engineSession !== undefined) this.wake?.engine.recognizer.reset(this.engineSession);
    return true;
  }

  async executeWakeCommand(sessionId, command) {
    try {
      await this.runRecognizedCommand(sessionId, command, { source: 'wake' });
    } catch (error) {
      this.emit(sessionId, { phase: 'error', audio: null, error: errorSummary(error) });
    }
  }

  /** Silero found the end of the utterance: transcribe the full utterance with the accurate GigaAM model. */
  async executeWakeAudio(sessionId, voiceSamples) {
    this.emit(sessionId, { phase: 'transcribing', transcript: '', response: '', audio: null, error: null });
    const started = performance.now();
    try {
      if (!this.stt.ready) throw new VoiceLiveError('stt-unavailable', 'GigaAM is still being prepared', { retryable: true });
      const text = await this.stt.transcribe(f32ToPcm16(voiceSamples), AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(30000)]));
      const hit = findWakeWord(text, this.wakeConfig);
      const command = (hit === null ? text : hit.remainder).trim();
      if (command.length === 0) throw new VoiceLiveError('no-speech', 'После ключевого слова команда не распознана.', { retryable: true });
      this.wakeDetection = { ...(this.wakeDetection ?? { keyword: hit?.term ?? this.wakeConfig.keyword }), keyword: hit?.term ?? this.wakeDetection?.keyword ?? this.wakeConfig.keyword, remainder: command };
      await this.runRecognizedCommand(sessionId, command, { source: 'gigaam-vad', transcribeMs: Math.round(performance.now() - started) });
    } catch (error) {
      this.emit(sessionId, { phase: 'error', audio: null, error: errorSummary(error) });
    }
  }

  /** Transcribe an owner-spoken answer for one ordinary pending question. Never used for approvals. */
  async acceptVoiceAnswer(sessionId, pcm, signal) {
    const gate = this.voiceGate;
    if (gate === null || this.interaction?.id !== gate.id || !this.interaction.canVoice || this.interaction.sessionId !== sessionId) {
      throw new VoiceLiveError('interaction-gone', 'Этот вопрос уже не ждёт голосового ответа.', { retryable: true });
    }
    this.interrupt(sessionId);
    this.emit(sessionId, { phase: 'transcribing', transcript: '', response: '', audio: null, error: null });
    try {
      if (!this.stt.ready) throw new VoiceLiveError('stt-unavailable', 'GigaAM is still being prepared', { retryable: true });
      const text = await this.stt.transcribe(pcm, AbortSignal.any([signal, this.shutdown.signal, AbortSignal.timeout(30000)]));
      const answerText = text.trim();
      if (answerText.length === 0) throw new VoiceLiveError('no-speech', 'Ответ не распознан. Повторите его ближе к микрофону.', { retryable: true });
      if (this.voiceGate !== gate) throw new VoiceLiveError('interaction-gone', 'Вопрос уже закрыт.', { retryable: true });
      const normalized = normalizeSpeech(answerText);
      const selected = [];
      for (const label of gate.voiceSpec.labels) {
        const wanted = normalizeSpeech(label);
        if (wanted.length === 0) continue;
        const matches = normalized === wanted || (gate.voiceSpec.multiSelect && wanted.split(' ').length === 1 && normalized.split(' ').includes(wanted));
        if (matches) selected.push(label);
      }
      const item = { id: gate.voiceSpec.id, selected: gate.voiceSpec.multiSelect ? selected : selected.slice(0, 1) };
      if (item.selected.length === 0) item.custom = answerText;
      const answer = { answers: [item] };
      this.emit(sessionId, { phase: 'thinking', transcript: answerText, response: '', audio: null, error: null, answerSource: 'voice' });
      gate.resolve(answer);
      return { ok: true, text: answerText, source: 'voice-answer', answer };
    } catch (error) {
      if (this.voiceGate === gate) this.emit(sessionId, { phase: 'error', audio: null, error: errorSummary(error) });
      else if (error?.code === 'interaction-gone') this.emit(sessionId, { phase: 'error', audio: null, error: errorSummary(error) });
      throw error;
    }
  }

  async runRecognizedCommand(sessionId, text, metadata = {}) {
    const command = text.trim();
    if (command.length === 0) throw new VoiceLiveError('no-speech', 'Речь не распознана. Повторите команду ближе к микрофону.', { retryable: true });
    if (command.length > 5000) throw new VoiceLiveError('text-too-long', 'Голосовая команда слишком длинная (больше 5000 символов).', { retryable: false });
    this.interrupt(sessionId);
    this.emit(sessionId, { phase: 'thinking', transcript: command, response: '', audio: null, error: null, ...metadata });
    const pending = { sessionId, text: command, stage: 'submitted', lastAssistant: '' };
    this.pending.set(sessionId, pending);
    try {
      await this.ctx.sessionController.prompt({
        // steer is delivered at the next agent step (or starts a turn when idle), instead of waiting behind the active turn.
        requestId: randomUUID(), sessionId, mode: 'steer', content: [{ type: 'text', text: command }],
      }, AbortSignal.any([AbortSignal.timeout(15000), this.shutdown.signal]));
    } catch (cause) {
      if (this.pending.get(sessionId) === pending) this.pending.delete(sessionId);
      throw new VoiceLiveError('prompt-failed', `Could not send the command to this DSH Session: ${cause?.message ?? String(cause)}`, { cause });
    }
    return { ok: true, text: command, source: metadata.source ?? 'gigaam' };
  }

  async acceptAudio(sessionId, pcm, signal) {
    if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 200) throw new VoiceLiveError('bad-request', 'A Session id is required', { retryable: false });
    if (!Buffer.isBuffer(pcm) || pcm.length < 320 || pcm.length % 2 !== 0) throw new VoiceLiveError('bad-audio', 'No usable 16 kHz PCM recording was received', { retryable: false });
    if (this.voiceGate !== null && this.interaction?.id === this.voiceGate.id && this.interaction.canVoice && this.interaction.sessionId === sessionId) {
      return await this.acceptVoiceAnswer(sessionId, pcm, signal);
    }
    this.interrupt(sessionId);
    this.emit(sessionId, { phase: 'transcribing', transcript: '', response: '', audio: null, error: null });
    const started = performance.now();
    try {
      if (!this.stt.ready) throw new VoiceLiveError('stt-unavailable', 'GigaAM is still being prepared', { retryable: true });
      const text = await this.stt.transcribe(pcm, AbortSignal.any([signal, this.shutdown.signal, AbortSignal.timeout(30000)]));
      if (text.length === 0) throw new VoiceLiveError('no-speech', 'Речь не распознана. Повторите команду ближе к микрофону.', { retryable: true });
      return await this.runRecognizedCommand(sessionId, text, { transcribeMs: Math.round(performance.now() - started) });
    } catch (error) {
      const summary = errorSummary(error);
      this.emit(sessionId, { phase: 'error', audio: null, error: summary });
      throw error;
    }
  }

  onSessionEvent(session, event) {
    const pending = this.pending.get(session.id);
    if (pending === undefined) return;
    if (pending.stage === 'submitted' && event.type === 'user/message') {
      const text = messageText(event.data?.content ?? event.data?.message?.content).trim();
      if (text === pending.text) { pending.stage = 'active'; pending.lastAssistant = ''; }
      return;
    }
    if (pending.stage !== 'active') return;
    if (event.type === 'tool/call') {
      pending.activeTools = (pending.activeTools ?? 0) + 1;
      this.emit(session.id, { phase: 'working' });
      return;
    }
    if (event.type === 'tool/result') {
      pending.activeTools = Math.max(0, (pending.activeTools ?? 0) - 1);
      if (pending.activeTools === 0) this.emit(session.id, { phase: 'thinking' });
      return;
    }
    if (event.type === 'assistant/message' && event.data?.interrupted !== true) {
      const text = messageText(event.data?.message?.content).trim();
      if (text.length > 0) pending.lastAssistant = text;
      return;
    }
    if (event.type !== 'turn/end') return;
    const reason = event.data?.reason?.kind ?? 'unknown';
    this.pending.delete(session.id);
    if (reason === 'completed') {
      if (pending.lastAssistant.length === 0) {
        this.emit(session.id, { phase: 'error', error: { code: 'empty-response', message: 'Агент завершил ход без текстового ответа для озвучки.', retryable: false }, audio: null });
      } else {
        void this.speak(pending);
      }
    } else if (reason === 'aborted' || reason === 'interrupted' || reason === 'error') {
      this.emit(session.id, { phase: 'error', audio: null, error: { code: `turn-${reason}`, message: 'Ход агента завершился без ответа для озвучки. Подробности — в диалоге.', retryable: false } });
    }
  }

  async synthesizeReply(text, signal) {
    const parts = splitForSpeech(text);
    const chunks = [];
    let sampleRate;
    for (const part of parts) {
      const spec = this.ctx.textToSpeech.resolve({ text: part });
      sampleRate ??= spec.provider.info.audio.sampleRate;
      if (spec.provider.info.audio.sampleRate !== sampleRate) throw new Error('The selected TTS voice changed sample rate mid-reply');
      for await (const chunk of this.ctx.textToSpeech.synthesize(spec, signal)) chunks.push(Buffer.from(chunk));
    }
    if (sampleRate === undefined || chunks.length === 0) throw new Error('The local TTS provider returned no audio');
    return { pcm: Buffer.concat(chunks), sampleRate };
  }

  async speak(pending) {
    const { sessionId } = pending;
    this.speechController?.abort(new DOMException('Superseded by the final reply', 'AbortError'));
    const controller = new AbortController();
    this.speechController = controller;
    this.emit(sessionId, { phase: 'synthesizing', audio: null, error: null, response: pending.lastAssistant });
    try {
      const signal = AbortSignal.any([controller.signal, this.shutdown.signal, AbortSignal.timeout(60000)]);
      const { pcm, sampleRate } = await this.synthesizeReply(pending.lastAssistant, signal);
      if (signal.aborted) return;
      const wav = wavFromPcm(pcm, sampleRate);
      const id = randomUUID();
      this.audio.set(id, wav);
      while (this.audio.size > 3) this.audio.delete(this.audio.keys().next().value);
      this.emit(sessionId, { phase: 'speaking', audio: { id, bytes: wav.length, sampleRate, durationSeconds: Number((pcm.length / 2 / sampleRate).toFixed(3)) }, error: null });
    } catch (error) {
      if (controller.signal.aborted) return;
      this.emit(sessionId, { phase: 'error', audio: null, error: { code: 'tts-failed', message: `Не удалось озвучить ответ: ${error?.message ?? String(error)}`, retryable: true } });
    } finally {
      if (this.speechController === controller) this.speechController = undefined;
    }
  }

  /** Attach an observer to DSH's pending question waterfall. The returned promise still belongs to DSH. */
  observeQuestion(request, pending) {
    const description = describeQuestion(request);
    const sessionId = request?.agent?.id;
    if (description === null || typeof sessionId !== 'string') return null;
    return this.beginInteraction(sessionId, description, description.canVoice ? questionVoiceSpec(request) : null);
  }

  /** Announce an approval request without registering an answerer or choosing any ApprovalOutcome. */
  observeApproval(request, pending) {
    const sessionId = request?.agent?.id;
    if (typeof sessionId !== 'string') return null;
    return this.beginInteraction(sessionId, describeApproval(request));
  }

  beginInteraction(sessionId, description, voiceSpec = null) {
    const id = randomUUID();
    this.interaction = { id, sessionId, kind: description.kind, text: description.text, canVoice: voiceSpec !== null, at: Date.now() };
    if (voiceSpec !== null) {
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      this.voiceGate = { id, voiceSpec, promise, resolve };
    }
    void this.speakNotice(sessionId, description.text);
    return id;
  }

  /** Race DSH's own answerer with an owner-spoken answer for one ordinary question; the original promise is untouched. */
  async awaitInteraction(id, pending) {
    if (this.voiceGate?.id !== id) return await pending;
    return await Promise.race([pending, this.voiceGate.promise]);
  }

  finishInteraction(id) {
    if (id !== null && this.interaction?.id === id) {
      this.interaction = null;
      if (this.voiceGate?.id === id) this.voiceGate = null;
    }
  }

  /** Speak a pending prompt/fallback; it grants nothing and never submits an answer. */
  async speakNotice(sessionId, text) {
    this.speechController?.abort(new DOMException('Superseded by a pending interaction', 'AbortError'));
    const controller = new AbortController();
    this.speechController = controller;
    this.emit(sessionId, { phase: 'synthesizing', audio: null, error: null, response: text });
    try {
      const signal = AbortSignal.any([controller.signal, this.shutdown.signal, AbortSignal.timeout(60000)]);
      const { pcm, sampleRate } = await this.synthesizeReply(text, signal);
      if (signal.aborted) return;
      const wav = wavFromPcm(pcm, sampleRate);
      const id = randomUUID();
      this.audio.set(id, wav);
      while (this.audio.size > 3) this.audio.delete(this.audio.keys().next().value);
      this.emit(sessionId, { phase: 'speaking', audio: { id, bytes: wav.length, sampleRate, durationSeconds: Number((pcm.length / 2 / sampleRate).toFixed(3)), notice: true }, error: null });
    } catch (error) {
      if (controller.signal.aborted) return;
      this.emit(sessionId, { phase: 'error', audio: null, error: { code: 'tts-failed', message: `Не удалось озвучить запрос: ${error?.message ?? String(error)}`, retryable: true } });
    } finally { if (this.speechController === controller) this.speechController = undefined; }
  }

  interrupt(sessionId) {
    const active = this.state.sessionId === sessionId && ['synthesizing', 'speaking'].includes(this.state.phase);
    if (!active) return false;
    this.speechController?.abort(new DOMException('Voice reply interrupted', 'AbortError'));
    this.speechController = undefined;
    if (this.state.audio) this.audio.delete(this.state.audio.id);
    this.emit(sessionId, { phase: 'idle', audio: null, error: null, transcript: '', response: '', sessionId: null });
    return true;
  }

  playbackDone(sessionId, audioId) {
    if (this.state.sessionId !== sessionId || this.state.audio?.id !== audioId) return false;
    this.audio.delete(audioId);
    this.emit(sessionId, { phase: 'idle', audio: null, error: null, transcript: '', response: '', sessionId: null });
    return true;
  }

  getAudio(id) { return typeof id === 'string' ? this.audio.get(id) : undefined; }

  async dispose() {
    this.shutdown.abort(new DOMException('Voice Live disposed', 'AbortError'));
    this.speechController?.abort(new DOMException('Voice Live disposed', 'AbortError'));
    this.pending.clear();
    this.interaction = null;
    this.audio.clear();
    this.wakeArmed = false;
    this.wakeArmedAt = 0;
    this.wakeLastFeedAt = 0;
    this.wakeSessionId = null;
    this.wakeDetection = null;
    this.engineSession = undefined;
    this.engineSessionId = undefined;
    this.vadEndpoint = undefined;
    this.vad?.dispose();
    await this.wake?.dispose();
    await this.stt.dispose();
  }
}
