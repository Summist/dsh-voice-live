import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceLiveService, normalizePreferences, PREFERENCE_DEFAULTS, splitForSpeech, wavFromPcm } from '../lib/service.js';
import { UnconfiguredSttRuntime } from '../lib/stt.js';

const tick = () => new Promise(resolve => setTimeout(resolve, 5));

function fixture({ sttReady = true, speak = true } = {}) {
  const prompts = [];
  const audio = new Map();
  const prep = { phase: sttReady ? 'ready' : 'downloading', percent: 50, readyVoices: [], snapshot() { return { ...this, readyVoices: [...this.readyVoices] }; }, retry() { return true; }, cancel() { return true; } };
  const stt = { ready: sttReady, preparation: prep, async transcribe() { return '  Открой   блокнот '; }, async dispose() {} };
  const ctx = {
    sessionController: { async prompt(request, signal) { prompts.push({ request, signal }); } },
    textToSpeech: {
      snapshot: () => ({ providers: [{ id: 'voice-live-local', availability: { phase: 'ready' }, voice: 'dmitri' }], selected: 'voice-live-local' }),
      resolve: ({ text }) => ({ text, voice: 'dmitri', provider: { info: { audio: { sampleRate: 22050 } } } }),
      async *synthesize() { yield Buffer.alloc(100, 1); yield Buffer.alloc(82, 2); },
    },
  };
  const service = new VoiceLiveService({ ctx, stt });
  return { service, prompts, audio, prep };
}

function completeTurn(service, sessionId, command, reply) {
  service.onSessionEvent({ id: sessionId }, { type: 'user/message', data: { content: [{ type: 'text', text: command }] } });
  service.onSessionEvent({ id: sessionId }, { type: 'assistant/message', data: { message: { content: [{ type: 'reasoning', text: 'hidden' }] }, interrupted: false } });
  service.onSessionEvent({ id: sessionId }, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: reply }] }, interrupted: false } });
  service.onSessionEvent({ id: sessionId }, { type: 'turn/end', data: { reason: { kind: 'completed' } } });
}

test('WAV header wraps signed 16-bit mono PCM', () => {
  const wav = wavFromPcm(Buffer.alloc(200), 16000);
  assert.equal(wav.length, 244);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(40), 200);
});

test('persisted preferences are bounded and missing fields keep safe defaults', () => {
  assert.deepEqual(normalizePreferences({}), PREFERENCE_DEFAULTS);
  assert.deepEqual(normalizePreferences({
    volume: 9, rate: -3, phraseEndDelayMs: 99999, vadThreshold: 7, vadMinSpeechMs: 1, vadMaxPhraseSec: 1000, wakeFeedMs: 5, ttsVoice: 'unknown', microphoneId: 42,
  }), {
    volume: 1, rate: 0.5, microphoneId: '', ttsVoice: 'dmitri', phraseEndDelayMs: 5000, vadThreshold: 0.95, vadMinSpeechMs: 50, vadMaxPhraseSec: 120, wakeFeedMs: 50, sttEngine: null,
  });
  assert.equal(normalizePreferences({ phraseEndDelayMs: 1200, vadThreshold: 0.667, wakeFeedMs: 125 }).vadThreshold, 0.67);
  assert.equal(normalizePreferences({ phraseEndDelayMs: 1200 }).phraseEndDelayMs, 1200);
  assert.equal(normalizePreferences({ sttEngine: 'gigaam' }).sttEngine, 'gigaam');
  assert.equal(normalizePreferences({ sttEngine: 'cloud' }).sttEngine, null);
});

test('a fresh installation stays unconfigured and downloads nothing until the user picks a model', async () => {
  const stt = new UnconfiguredSttRuntime();
  assert.equal(stt.ready, false);
  assert.equal(stt.modelId, null);
  assert.equal(stt.preparation.start(), false);
  assert.equal(stt.preparation.snapshot().phase, 'unconfigured');
  await assert.rejects(stt.transcribe(Buffer.alloc(320)), error => error.code === 'stt-unconfigured' && /выберите модель/i.test(error.message));
  const ctx = {
    textToSpeech: { snapshot: () => ({ providers: [], selected: 'voice-live-local' }) },
    sessionController: { async prompt() {} },
  };
  const service = new VoiceLiveService({ ctx, stt, wakeConfig: { keyword: 'Дипсик', aliases: ['дипсик'] } });
  const status = service.statusPayload();
  assert.equal(status.stt.phase, 'unconfigured');
  assert.equal(status.stt.engine, null);
  assert.equal(status.stt.model, null);
  assert.equal(status.preferences.sttEngine, null);
  await stt.dispose();
});

test('long replies split at sentence boundaries under the provider character limit', () => {
  const sentence = 'Это довольно длинное предложение для проверки озвучки. ';
  const pieces = splitForSpeech(sentence.repeat(45), 200);
  assert.ok(pieces.length > 3);
  assert.ok(pieces.every(piece => piece.length <= 200 && piece.length > 0));
  assert.equal(pieces.join(' ').replace(/\s+/g, ' '), sentence.repeat(45).trim());
});

test('continuous wake binding is released when its owning tab stops sending audio', () => {
  const { service } = fixture();
  service.wake = {
    ready: true,
    engine: { recognizer: { createStream: () => ({}), reset() {}, isEndpoint: () => false } },
    feed: () => '',
  };
  service.wakeArmed = true;
  service.wakeSessionId = 'tab-a';
  service.wakeCapturing = true;
  service.wakeRemainder = 'недописанная команда';
  service.wakeArmedAt = 1000;
  service.wakeLastFeedAt = 0;
  assert.equal(service.sweepWakeLease(30000), false, 'permission prompt gets a grace period before the first audio packet');
  assert.equal(service.wakeArmed, true);
  assert.equal(service.sweepWakeLease(31001), true);
  assert.equal(service.wakeArmed, false);
  assert.equal(service.wakeSessionId, null);
  assert.equal(service.wakeRemainder, '');

  service.armWake('tab-b');
  const startedAt = service.wakeArmedAt;
  service.feedWake('tab-b', Buffer.alloc(640));
  assert.equal(service.wakeLastFeedAt >= startedAt, true);
  const fedAt = service.wakeLastFeedAt;
  assert.equal(service.sweepWakeLease(fedAt + 4500), false, 'an active stream keeps its lease');
  assert.equal(service.sweepWakeLease(fedAt + 5001), true, 'a closed or reloaded tab loses the binding');
  assert.deepEqual(service.feedWake('tab-b', Buffer.alloc(640)), { armed: false, detected: null });
});

test('rebinding continuous listening rejects PCM from the old tab and accepts only the new owner', () => {
  const { service } = fixture();
  service.wake = {
    ready: true,
    engine: { recognizer: { createStream: () => ({}), reset() {}, isEndpoint: () => false } },
    feed: () => '',
  };
  assert.equal(service.armWake('tab-a'), true);
  assert.equal(service.feedWake('tab-a', Buffer.alloc(320)).armed, true);
  assert.equal(service.armWake('tab-b'), true);
  assert.deepEqual(service.feedWake('tab-a', Buffer.alloc(320)), { armed: false, detected: null });
  assert.equal(service.feedWake('tab-b', Buffer.alloc(320)).armed, true);
  assert.equal(service.wakeArmed, true);
  assert.equal(service.wakeSessionId, 'tab-b');
});

test('push-to-talk audio becomes a current-session prompt, final reply audio and completion', async () => {
  const { service, prompts } = fixture();
  const accepted = await service.acceptAudio('session-1', Buffer.alloc(640), new AbortController().signal);
  assert.deepEqual(accepted, { ok: true, text: 'Открой   блокнот', source: 'gigaam' });
  assert.equal(prompts.length, 1);
  assert.deepEqual(prompts[0].request.content, [{ type: 'text', text: 'Открой   блокнот' }]);
  assert.equal(prompts[0].request.sessionId, 'session-1');
  assert.equal(prompts[0].request.mode, 'steer', 'voice input steers the active turn instead of joining the next-turn queue');
  assert.equal(service.snapshot().phase, 'thinking');
  const end = structuredClone(service.snapshot());
  completeTurn(service, 'session-1', 'Открой   блокнот', 'Открыл Блокнот.');
  await tick();
  const speaking = service.snapshot();
  assert.equal(speaking.phase, 'speaking');
  assert.equal(speaking.response, 'Открыл Блокнот.');
  assert.equal(speaking.audio.sampleRate, 22050);
  assert.equal(speaking.audio.bytes, 226);
  assert.ok(service.getAudio(speaking.audio.id).length === 226);
  assert.equal(end.audio, null, 'snapshot is detached');
  assert.equal(service.playbackDone('session-1', speaking.audio.id), true);
  assert.equal(service.snapshot().phase, 'idle');
  assert.equal(service.getAudio(speaking.audio.id), undefined);
});

test('interrupt aborts reply audio and clears the active state without cancelling the agent', async () => {
  const { service } = fixture();
  await service.acceptAudio('s1', Buffer.alloc(640), new AbortController().signal);
  completeTurn(service, 's1', 'Открой   блокнот', 'Готовый ответ.');
  await tick();
  const id = service.snapshot().audio.id;
  assert.equal(service.interrupt('s1'), true);
  assert.equal(service.snapshot().phase, 'idle');
  assert.equal(service.getAudio(id), undefined);
  assert.equal(service.interrupt('s1'), false);
});

test('voice turn status reflects tool work and returns to thinking until the final reply is spoken', async () => {
  const { service } = fixture();
  await service.acceptAudio('work-session', Buffer.alloc(640), new AbortController().signal);
  assert.equal(service.snapshot().phase, 'thinking');
  service.onSessionEvent({ id: 'work-session' }, { type: 'user/message', data: { content: [{ type: 'text', text: 'Открой   блокнот' }] } });
  service.onSessionEvent({ id: 'work-session' }, { type: 'tool/call', data: { callId: 'c1', name: 'read_file' } });
  assert.equal(service.snapshot().phase, 'working');
  service.onSessionEvent({ id: 'work-session' }, { type: 'tool/call', data: { callId: 'c2', name: 'launch_app' } });
  service.onSessionEvent({ id: 'work-session' }, { type: 'tool/result', data: { message: { role: 'tool', content: [{ type: 'text', text: 'ok' }] } } });
  assert.equal(service.snapshot().phase, 'working', 'one of two tools is still running');
  service.onSessionEvent({ id: 'work-session' }, { type: 'tool/result', data: { message: { role: 'tool', content: 'ok' } } });
  assert.equal(service.snapshot().phase, 'thinking');
  service.onSessionEvent({ id: 'work-session' }, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'Блокнот открыт.' }] } } });
  service.onSessionEvent({ id: 'work-session' }, { type: 'turn/end', data: { reason: { kind: 'completed' } } });
  await tick();
  assert.equal(service.snapshot().phase, 'speaking');
  assert.equal(service.snapshot().response, 'Блокнот открыт.');
});

test('unprepared STT and empty audio are rejected without prompting', async () => {
  const { service, prompts } = fixture({ sttReady: false });
  await assert.rejects(service.acceptAudio('s1', Buffer.alloc(10), new AbortController().signal), error => error.code === 'bad-audio');
  await assert.rejects(service.acceptAudio('s1', Buffer.alloc(640), new AbortController().signal), error => error.code === 'stt-unavailable');
  assert.equal(prompts.length, 0);
  assert.equal(service.snapshot().phase, 'error');
});

test('armed wake mode detects once, collects the command, and executes it when listening stops', async () => {
  const transcripts = ['дип', 'дипсик открой', 'дипсик открой блокнот'];
  const prompts = [];
  let created = 0, reset = 0, fed = 0;
  const wake = {
    ready: true,
    preparation: { phase: 'ready', snapshot() { return { phase: 'ready', readyVoices: ['wake-ru'] }; } },
    engine: { recognizer: { createStream() { created += 1; return { id: created }; }, reset() { reset += 1; }, isEndpoint() { return false; } } },
    feed(stream, samples) { fed += samples.length; assert.deepEqual(stream, { id: 1 }); return transcripts.shift() ?? ''; },
  };
  const ctx = {
    textToSpeech: { snapshot: () => ({ providers: [], selected: 'voice-live-local' }) },
    sessionController: { async prompt(request) { prompts.push(request); } },
  };
  const stt = { preparation: { snapshot: () => ({ phase: 'ready' }) } };
  const service = new VoiceLiveService({ ctx, stt, wake, wakeConfig: { keyword: 'Дипсик', aliases: ['дипсик', 'дип сик'] } });
  assert.equal(service.armWake('voice-session'), true);
  assert.equal(service.statusPayload().wake.armed, true);
  assert.deepEqual(service.feedWake('voice-session', Buffer.alloc(32)), { armed: true, detected: null, remainder: '', completed: false });
  assert.deepEqual(service.feedWake('voice-session', Buffer.alloc(64)), { armed: true, detected: 'дипсик', remainder: 'открой', completed: false });
  assert.deepEqual(service.feedWake('voice-session', Buffer.alloc(64)), { armed: true, detected: null, remainder: 'открой блокнот', completed: false });
  assert.equal(fed, 16 + 32 + 32);
  const status = service.statusPayload();
  assert.equal(status.wake.armed, true);
  assert.deepEqual(status.wake.detected, { keyword: 'дипсик', remainder: 'открой блокнот', at: status.wake.detected.at });
  assert.equal(service.disarmWake('voice-session'), true);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(prompts.length, 1);
  assert.deepEqual(prompts[0].content, [{ type: 'text', text: 'открой блокнот' }]);
  assert.equal(service.snapshot().phase, 'thinking');
  assert.equal(service.snapshot().transcript, 'открой блокнот');
  assert.equal(service.feedWake('voice-session', Buffer.alloc(64)).armed, false);
  assert.equal(created, 1);
});

test('wake-word settings validate, normalize, persist and apply without recreating the service', async () => {
  const persisted = [];
  const configured = [];
  const ctx = {
    textToSpeech: { snapshot: () => ({ providers: [], selected: 'voice-live-local' }), async configure(config) { configured.push(config.voice); } },
    sessionController: { async prompt() {} },
  };
  const stt = { preparation: { snapshot: () => ({ phase: 'ready' }) }, async dispose() {} };
  const service = new VoiceLiveService({ ctx, stt, wakeConfig: { keyword: 'Дипсик', aliases: ['дипсик'] }, persistSettings: async next => { persisted.push(next); } });
  const result = await service.updateWakeSettings({ keyword: '  Слушай компьютер  ', aliases: [' Слушай компьютар ', '', 'слушай компьютар', 'эй комп'] });
  const defaults = { volume: 1, rate: 1, microphoneId: '', ttsVoice: 'dmitri', phraseEndDelayMs: 500, vadThreshold: 0.5, vadMinSpeechMs: 250, vadMaxPhraseSec: 30, wakeFeedMs: 100, sttEngine: null };
  assert.deepEqual(result, { keyword: 'Слушай компьютер', aliases: ['Слушай компьютар', 'эй комп'], terms: ['слушай компьютер', 'слушай компьютар', 'эй комп'], preferences: defaults, persisted: true });
  assert.deepEqual(persisted, [{ keyword: 'Слушай компьютер', aliases: ['Слушай компьютар', 'эй комп'] }]);
  assert.equal(service.wakeConfig.keyword, 'Слушай компьютер');
  assert.deepEqual(service.wakeConfig.aliases, ['Слушай компьютар', 'эй комп']);
  await assert.rejects(service.updateWakeSettings({ keyword: 'я', aliases: ['я'] }), error => error.code === 'bad-settings');
  await assert.rejects(service.updateWakeSettings({ keyword: 'Компьютер', aliases: ['компьютер'], volume: 1.5 }), error => error.code === 'bad-settings');
  await assert.rejects(service.updateWakeSettings({ keyword: 'Компьютер', aliases: ['компьютер'], rate: 0.1 }), error => error.code === 'bad-settings');
  for (const invalid of [{ phraseEndDelayMs: 100 }, { phraseEndDelayMs: 5001 }, { phraseEndDelayMs: 500.5 }, { vadThreshold: 0.01 }, { vadThreshold: 0.99 }, { vadMinSpeechMs: 10 }, { vadMaxPhraseSec: 4 }, { wakeFeedMs: 20 }, { wakeFeedMs: 100.5 }, { ttsVoice: 'piper' }, { sttEngine: 'cloud' }]) {
    await assert.rejects(service.updateWakeSettings({ keyword: 'Компьютер', aliases: ['компьютер'], ...invalid }), error => error.code === 'bad-settings', JSON.stringify(invalid));
  }
  assert.equal(service.wakeConfig.keyword, 'Слушай компьютер');
  assert.deepEqual(configured, [], 'validation failures do not touch the selected voice');
  const tunedPreferences = { volume: 0.65, rate: 1.25, microphoneId: 'mic-2', ttsVoice: 'denis', phraseEndDelayMs: 1250, vadThreshold: 0.7, vadMinSpeechMs: 300, vadMaxPhraseSec: 45, wakeFeedMs: 150, sttEngine: 'codeswitch' };
  const tuned = await service.updateWakeSettings({
    keyword: 'Слушай компьютер', aliases: ['эй комп'], volume: 0.65, rate: 1.25, microphoneId: ' mic-2 ', ttsVoice: 'denis',
    phraseEndDelayMs: 1250, vadThreshold: 0.7, vadMinSpeechMs: 300, vadMaxPhraseSec: 45, wakeFeedMs: 150, sttEngine: 'codeswitch',
  });
  assert.deepEqual(tuned.preferences, tunedPreferences);
  assert.deepEqual(configured, ['denis']);
  assert.deepEqual(service.statusPayload().preferences, tunedPreferences);
  assert.equal(service.statusPayload().stt.engine, 'codeswitch');
  const failing = new VoiceLiveService({ ctx, stt, wakeConfig: { keyword: 'Дипсик', aliases: ['дипсик'] }, persistSettings: async () => { throw new Error('disk full'); } });
  await assert.rejects(failing.updateWakeSettings({ keyword: 'Компьютер', aliases: ['компьютер'] }), error => error.code === 'settings-save');
  assert.equal(failing.wakeConfig.keyword, 'Дипсик', 'failed persistence rolls runtime configuration back');
});

test('continuous wake capture automatically re-arms for the next command without another arm request', async () => {
  const prompts = [];
  const partials = ['дипсик открой', 'дипсик открой блокнот', 'дипсик закрой', 'дипсик закрой блокнот'];
  let partialIndex = 0, armCount = 0, resetCount = 0, detectors = 0;
  const detectorOptions = [];
  const wake = {
    ready: true,
    preparation: { phase: 'ready', snapshot: () => ({ phase: 'ready', readyVoices: ['wake-ru'] }) },
    engine: {
      recognizer: {
        createStream() { armCount += 1; return { id: armCount }; },
        reset() { resetCount += 1; },
        isEndpoint() { return false; },
      },
    },
    feed(_stream, samples) { return samples.length === 16 ? partials[partialIndex++] : ''; },
  };
  const vad = {
    ready: true,
    snapshot: () => ({ phase: 'ready' }),
    createDetector(options) {
      detectorOptions.push(options);
      const handle = { fed: 0, done: false, queue: [] };
      handle.feed = samples => { handle.fed += samples.length; if (handle.fed >= 32 && !handle.done) { handle.done = true; handle.queue.push(new Float32Array(2048)); } };
      handle.take = () => handle.queue.shift();
      handle.flush = () => handle.queue.splice(0);
      handle.reset = () => { handle.fed = 0; handle.done = false; handle.queue = []; };
      detectors += 1;
      return handle;
    },
  };
  const stt = {
    ready: true,
    preparation: { snapshot: () => ({ phase: 'ready' }) },
    async transcribe(pcm) { assert.ok(pcm.length > 0); return 'Дипсик, открой блокнот.'; },
    async dispose() {},
  };
  const ctx = {
    textToSpeech: { snapshot: () => ({ providers: [], selected: 'voice-live-local' }) },
    sessionController: { async prompt(request) { prompts.push(request); } },
  };
  const service = new VoiceLiveService({
    ctx, stt, wake, vad, wakeConfig: { keyword: 'Дипсик', aliases: ['дипсик'] },
    audioPrefs: { phraseEndDelayMs: 1250, vadThreshold: 0.72, vadMinSpeechMs: 360, vadMaxPhraseSec: 42 },
  });
  service.armWake('continuous-session');
  assert.equal(armCount, 1);
  assert.equal(detectors, 1);
  for (let cycle = 1; cycle <= 2; cycle += 1) {
    const chunk = Buffer.alloc(32);
    const detected = service.feedWake('continuous-session', chunk);
    assert.equal(detected.detected, 'дипсик');
    const completed = service.feedWake('continuous-session', chunk);
    assert.equal(completed.completed, true);
    assert.equal(completed.armed, true, 'Host remains armed immediately after the phrase');
    for (let i = 0; i < 50 && prompts.length < cycle; i += 1) await tick();
    assert.equal(prompts.length, cycle);
    assert.equal(service.statusPayload().wake.armed, true);
    assert.equal(service.statusPayload().wake.capturing, false);
  }
  assert.equal(armCount, 1, 'no second wake-arm request was needed');
  assert.equal(detectors, 3, 'initial detector plus one fresh detector after each phrase');
  assert.equal(detectorOptions.length, 3);
  for (const options of detectorOptions) {
    assert.deepEqual(options, { threshold: 0.72, minSilenceDuration: 1.25, minSpeechDuration: 0.36, maxSpeechDuration: 42 });
  }
  assert.equal(resetCount, 2);
  assert.deepEqual(prompts.map(request => request.content), [
    [{ type: 'text', text: 'открой блокнот' }],
    [{ type: 'text', text: 'открой блокнот' }],
  ]);
  assert.ok(prompts.every(request => request.mode === 'steer'));
  assert.equal(service.disarmWake('continuous-session'), true);
  assert.equal(service.statusPayload().wake.armed, false);
});
