import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalTtsProvider } from '../lib/provider.js';
import { LocalSynthesisError } from '../lib/errors.js';
import { loadManifest } from '../lib/runtime.js';

const manifest = loadManifest();

function fakePreparation() {
  const listeners = new Set();
  return {
    state: { phase: 'idle', percent: 0, error: null },
    snapshot() { return { ...this.state }; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    set(next) { this.state = { ...this.state, ...next }; for (const listener of [...listeners]) listener(); },
    listeners,
  };
}

test('provider advertises the DSH SynthesisProvider contract for a host-local PCM stream', () => {
  const preparation = fakePreparation();
  const provider = createLocalTtsProvider({ manifest, preparation, engine: {} });
  assert.equal(provider.info.id, 'voice-live-local');
  assert.equal(provider.info.location, 'host-local');
  assert.deepEqual(provider.info.audio, { encoding: 'pcm-s16le', sampleRate: 22050 });
  assert.equal(provider.info.maxCharacters, 5000);
  assert.deepEqual(provider.info.voices, ['dmitri', 'denis']);
  assert.equal(Object.isFrozen(provider.info), true);
  assert.equal(Object.isFrozen(provider.info.audio), true);
  assert.equal(Object.isFrozen(provider.info.voices), true);
});

test('availability tracks preparation and notifies registered observers', () => {
  const preparation = fakePreparation();
  const provider = createLocalTtsProvider({ manifest, preparation, engine: {} });
  let notifications = 0;
  const unsubscribe = provider.availability.subscribe(() => { notifications += 1; });
  assert.equal(provider.availability.snapshot().phase, 'failed');
  preparation.set({ phase: 'downloading', percent: 45 });
  assert.equal(notifications, 1);
  assert.match(provider.availability.snapshot().message, /45%/);
  preparation.set({ phase: 'ready' });
  assert.deepEqual(provider.availability.snapshot(), { phase: 'ready' });
  preparation.set({ phase: 'failed', error: { code: 'network', message: 'offline test' } });
  assert.deepEqual(provider.availability.snapshot(), { phase: 'failed', message: 'offline test' });
  unsubscribe();
  preparation.set({ phase: 'ready' });
  assert.equal(notifications, 3);
});

test('synthesis is refused until preparation is ready', async () => {
  const preparation = fakePreparation();
  const engine = { async *synthesize() { yield new Uint8Array([1, 2]); } };
  const provider = createLocalTtsProvider({ manifest, preparation, engine });
  await assert.rejects(async () => {
    for await (const _chunk of provider.synthesize({ text: 'Привет', voice: 'dmitri' }, new AbortController().signal)) { /* drain */ }
  }, error => error instanceof LocalSynthesisError && error.code === 'service-unavailable');
});

test('ready provider forwards text and voice to the engine and yields PCM unchanged in order', async () => {
  const preparation = fakePreparation();
  preparation.set({ phase: 'ready' });
  const received = [];
  const engine = {
    async *synthesize(input, signal) {
      received.push({ input, signal });
      yield new Uint8Array([0, 1, 2]);
      yield new Uint8Array([3, 4]);
    },
  };
  const provider = createLocalTtsProvider({ manifest, preparation, engine });
  const controller = new AbortController();
  const chunks = [];
  for await (const chunk of provider.synthesize({ text: 'Проверка связи', voice: 'denis' }, controller.signal)) chunks.push(Buffer.from(chunk));
  assert.deepEqual(chunks, [Buffer.from([0, 1, 2]), Buffer.from([3, 4])]);
  assert.equal(received.length, 1);
  assert.deepEqual(received[0].input, { text: 'Проверка связи', voice: 'denis' });
  assert.equal(received[0].signal, controller.signal);
});

test('provider validates voices and text and classifies engine failures', async () => {
  const preparation = fakePreparation();
  preparation.set({ phase: 'ready' });
  const providerWith = engine => createLocalTtsProvider({ manifest, preparation, engine });
  const collect = async (provider, input) => {
    for await (const _chunk of provider.synthesize(input, new AbortController().signal)) { /* drain */ }
  };
  await assert.rejects(collect(providerWith({ async *synthesize() {} }), { text: 'Привет', voice: 'silero' }), error => error.code === 'text-rejected');
  await assert.rejects(collect(providerWith({ async *synthesize() {} }), { text: ' \n', voice: 'dmitri' }), error => error.code === 'text-rejected');
  await assert.rejects(collect(providerWith({ async *synthesize() {} }), { text: 'а'.repeat(manifest.maxCharacters + 1), voice: 'dmitri' }), error => error.code === 'text-rejected');
  await assert.rejects(collect(providerWith({ async *synthesize() { throw new Error('native error'); } }), { text: 'Привет', voice: 'dmitri' }),
    error => error instanceof LocalSynthesisError && error.code === 'service-error' && /native error/.test(error.message));
});

test('aborting the DSH signal cancels a stream and propagates the abort reason', async () => {
  const preparation = fakePreparation();
  preparation.set({ phase: 'ready' });
  const engine = {
    async *synthesize(_input, signal) {
      yield new Uint8Array([9, 8]);
      if (signal.aborted) throw signal.reason;
      await new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    },
  };
  const provider = createLocalTtsProvider({ manifest, preparation, engine });
  const controller = new AbortController();
  const iterator = provider.synthesize({ text: 'Стоп', voice: 'dmitri' }, controller.signal);
  const first = await iterator.next();
  assert.deepEqual(Buffer.from(first.value), Buffer.from([9, 8]));
  controller.abort(new DOMException('Cancelled by test', 'AbortError'));
  await assert.rejects(iterator.next(), error => error.name === 'AbortError');
});
