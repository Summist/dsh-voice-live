import test from 'node:test';
import assert from 'node:assert/strict';
import { describeQuestion, describeApproval } from '../lib/interactions.js';
import { VoiceLiveService } from '../lib/service.js';

test('ordinary single user question is described with options and may be answered by voice', () => {
  const result = describeQuestion({ questions: [{ id: 'q1', question: 'Какой голос выбрать?', options: [{ label: 'Дмитрий' }, { label: 'Денис' }] }] });
  assert.equal(result.kind, 'question');
  assert.equal(result.canVoice, true);
  assert.match(result.text, /Какой голос выбрать\?/);
  assert.match(result.text, /Варианты: Дмитрий, Денис/);
  assert.match(result.text, /Можно ответить голосом/);
});

test('multiple questions request the textual fallback instead of ambiguous voice routing', () => {
  const result = describeQuestion({ questions: [
    { id: 'q1', question: 'Какой голос?', options: [{ label: 'Дмитрий' }] },
    { id: 'q2', question: 'Какой темп?', options: [{ label: 'Обычный' }] },
  ] });
  assert.equal(result.kind, 'question');
  assert.equal(result.canVoice, false);
  assert.match(result.text, /Нужен текстовый ввод/);
});

test('approval or plan-review intent is never treated as an answerable voice question', () => {
  for (const kind of ['approval', 'plan-review']) {
    const result = describeQuestion({ questions: [{ id: 'q', question: 'Разрешить удаление?', intent: { kind, approve: 'Да', reject: 'Нет' }, options: [{ label: 'Да' }] }] });
    assert.equal(result.kind, 'manual-confirmation');
    assert.equal(result.canVoice, false);
    assert.match(result.text, /Голосом подтверждать нельзя/);
    assert.doesNotMatch(result.text, /Нужен текстовый ввод/);
  }
});

test('approval request is announced without returning an outcome or granting permission', () => {
  const request = { toolName: 'exec_command', reason: 'Удалить временный файл?', displayReason: { ru: 'Удалить временный файл?', en: 'Delete the temporary file?' }, signal: new AbortController().signal };
  const result = describeApproval(request);
  assert.deepEqual(Object.keys(result).sort(), ['canVoice', 'kind', 'text']);
  assert.equal(result.kind, 'manual-confirmation');
  assert.equal(result.canVoice, false);
  assert.match(result.text, /Удалить временный файл\?/);
  assert.match(result.text, /в интерфейсе DSH/);
});

test('empty or malformed pending payloads are ignored', () => {
  assert.equal(describeQuestion({ questions: [] }), null);
  assert.equal(describeQuestion(null), null);
  assert.match(describeApproval({}).text, /действие агента/);
});

test('pending questions are surfaced and spoken without settling or answering the DSH request', async () => {
  let prompts = 0;
  const ctx = {
    sessionController: { async prompt() { prompts += 1; } },
    textToSpeech: {
      snapshot: () => ({ providers: [{ id: 'voice-live-local', availability: { phase: 'ready' }, voice: 'dmitri' }], selected: 'voice-live-local' }),
      resolve: ({ text }) => ({ text, provider: { info: { audio: { sampleRate: 22050 } } } }),
      async *synthesize() { yield Buffer.alloc(64, 1); },
    },
  };
  const service = new VoiceLiveService({ ctx, stt: { preparation: { snapshot: () => ({ phase: 'ready' }) }, async dispose() {} } });
  const pending = new Promise(() => {});
  const id = service.observeQuestion({ agent: { id: 's' }, questions: [{ id: 'q', question: 'Продолжить?', options: [{ label: 'Да' }, { label: 'Нет' }] }] }, pending);
  assert.ok(id);
  assert.equal(service.statusPayload().interaction.kind, 'question');
  assert.equal(service.statusPayload().interaction.canVoice, true);
  assert.match(service.statusPayload().interaction.text, /Можно ответить голосом/);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(service.snapshot().phase, 'speaking');
  assert.equal(service.snapshot().audio.notice, true);
  assert.ok(service.getAudio(service.snapshot().audio.id));
  assert.equal(prompts, 0, 'neither a prompt nor a fabricated answer is submitted');
  service.finishInteraction(id);
  assert.equal(service.statusPayload().interaction, null);
});

test('an owner-spoken option resolves a pending ordinary question through the public answer shape', async () => {
  let transcript = 'Дмитрий.';
  let prompts = 0;
  const ctx = {
    sessionController: { async prompt() { prompts += 1; } },
    textToSpeech: {
      snapshot: () => ({ providers: [{ id: 'voice-live-local', availability: { phase: 'ready' }, voice: 'dmitri' }], selected: 'voice-live-local' }),
      resolve: ({ text }) => ({ text, provider: { info: { audio: { sampleRate: 22050 } } } }),
      async *synthesize() { yield Buffer.alloc(64, 1); },
    },
  };
  const stt = { ready: true, preparation: { snapshot: () => ({ phase: 'ready' }) }, async transcribe() { return transcript; }, async dispose() {} };
  const service = new VoiceLiveService({ ctx, stt });
  const pending = new Promise(() => {});
  const id = service.observeQuestion({ agent: { id: 'owner-session' }, questions: [{ id: 'voice-q', question: 'Какой голос?', options: [{ label: 'Дмитрий' }, { label: 'Денис' }] }] }, pending);
  const raced = service.awaitInteraction(id, pending);
  const accepted = await service.acceptAudio('owner-session', Buffer.alloc(640), new AbortController().signal);
  assert.deepEqual(accepted.answer, { answers: [{ id: 'voice-q', selected: ['Дмитрий'] }] });
  assert.deepEqual(await raced, { answers: [{ id: 'voice-q', selected: ['Дмитрий'] }] });
  assert.equal(prompts, 0, 'an answer is not sent as an unrelated new prompt');
  assert.equal(service.snapshot().phase, 'thinking');
  service.finishInteraction(id);
});

test('unmatched spoken words become custom answer text, and approval-like questions cannot use this path', async () => {
  const ctx = {
    textToSpeech: {
      snapshot: () => ({ providers: [], selected: 'x' }),
      resolve: () => ({ provider: { info: { audio: { sampleRate: 22050 } } } }),
      async *synthesize() { yield Buffer.alloc(32, 1); },
    },
  };
  const stt = { ready: true, preparation: { snapshot: () => ({ phase: 'ready' }) }, async transcribe() { return 'синий'; }, async dispose() {} };
  const service = new VoiceLiveService({ ctx, stt });
  const pending = new Promise(() => {});
  const id = service.observeQuestion({ agent: { id: 's' }, questions: [{ id: 'color', question: 'Какой цвет?', options: [{ label: 'Красный' }, { label: 'Зелёный' }] }] }, pending);
  const raced = service.awaitInteraction(id, pending);
  await service.acceptAudio('s', Buffer.alloc(640), new AbortController().signal);
  assert.deepEqual(await raced, { answers: [{ id: 'color', selected: [], custom: 'синий' }] });
  service.finishInteraction(id);
  const denied = service.observeQuestion({ agent: { id: 's' }, questions: [{ id: 'approve', question: 'Разрешить?', options: [{ label: 'Да' }], intent: { kind: 'approval', approve: 'Да', reject: 'Нет' } }] }, pending);
  assert.equal(service.statusPayload().interaction.canVoice, false);
  assert.equal(service.voiceGate, null);
  service.finishInteraction(denied);
});
