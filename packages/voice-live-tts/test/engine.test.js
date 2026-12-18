import test from 'node:test';
import assert from 'node:assert/strict';
import { floatToPcm16, LocalTtsEngine } from '../lib/engine.js';
import { loadManifest } from '../lib/runtime.js';

const manifest = loadManifest();

function fakeRequire(options = {}) {
  const calls = { phonemize: [], configs: [] };
  class GenerationConfig { constructor(optionsValue) { Object.assign(this, optionsValue); } }
  class OfflineTts {
    static async createAsync(config) {
      if (options.loadError) throw options.loadError;
      return new OfflineTts(config);
    }
    constructor(config) {
      calls.configs.push(config);
      this.sampleRate = options.sampleRate ?? 22050;
      this.lang = 'ru';
    }
    async generateAsync({ onProgress, enableExternalBuffer }) {
      calls.lastGenerate ??= {};
      calls.lastGenerate.enableExternalBuffer = enableExternalBuffer;
      const first = new Float32Array([0, 0.5, -0.5]);
      const tail = new Float32Array([-1, 1]);
      await new Promise(resolve => setImmediate(resolve));
      const response = onProgress({ samples: first, progress: 0.6 });
      if (response === 0) return { samples: new Float32Array(0), sampleRate: this.sampleRate };
      if (options.emitEveryCallback) {
        await new Promise(resolve => setImmediate(resolve));
        if (onProgress({ samples: tail, progress: 1 }) === 0) return { samples: first, sampleRate: this.sampleRate };
      }
      return { samples: Float32Array.from([...first, ...tail]), sampleRate: this.sampleRate };
    }
  }
  const sherpa = { OfflineTts, GenerationConfig };
  const phonemizer = {
    version: 'fake',
    phonemize(text, language) {
      calls.phonemize.push({ text, language });
      return options.phonemes ?? [[1, 2, 3], [], [4]];
    },
  };
  const requireImpl = id => {
    if (id === 'sherpa-onnx-node') {
      if (options.missing === 'sherpa') throw new Error('not installed');
      return sherpa;
    }
    if (id === 'piper-phonemize-node') {
      if (options.missing === 'phonemizer') throw new Error('not installed');
      return phonemizer;
    }
    if (id === 'sherpa-onnx-node/package.json') return { version: options.sherpaVersion ?? manifest.runtime.sherpaOnnxNode };
    if (id === 'piper-phonemize-node/package.json') return { version: options.phonemizerVersion ?? manifest.runtime.piperPhonemizeNode };
    throw new Error(`unexpected require ${id}`);
  };
  return { requireImpl, calls };
}

test('float samples convert to clipped signed 16-bit little-endian PCM', () => {
  const pcm = floatToPcm16(new Float32Array([-2, -1, -0.5, 0, 0.5, 1, 2, Number.NaN]));
  assert.equal(pcm.length, 16);
  assert.deepEqual(Array.from({ length: 8 }, (_, index) => pcm.readInt16LE(index * 2)), [-32768, -32768, -16384, 0, 16384, 32767, 32767, 0]);
});

test('engine streams provider PCM chunks from native progress callbacks without duplicating the final buffer', async () => {
  const { requireImpl, calls } = fakeRequire({ emitEveryCallback: true });
  const engine = new LocalTtsEngine({ manifest, cacheDir: 'C:/not-used', numThreads: 2, requireImpl });
  const chunks = [];
  for await (const chunk of engine.synthesize({ text: 'Привет, мир!', voice: 'denis' })) chunks.push(Buffer.from(chunk));
  assert.equal(chunks.length, 2);
  assert.equal(calls.phonemize.length, 1);
  assert.deepEqual(calls.phonemize[0], { text: 'Привет, мир!', language: 'ru' });
  const samples = Buffer.concat(chunks);
  assert.equal(samples.length, 10);
  assert.deepEqual(Array.from({ length: 5 }, (_, index) => samples.readInt16LE(index * 2)), [0, 16384, -16384, -32768, 32767]);
  assert.equal(calls.configs.length, 1);
  assert.equal(calls.configs[0].model.debug, false);
  assert.equal(calls.configs[0].model.provider, 'cpu');
  assert.equal(calls.lastGenerate.enableExternalBuffer, false, 'Electron requires copied V8-owned sample buffers');
  // A second request reuses the already loaded model.
  for await (const _chunk of engine.synthesize({ text: 'Ещё раз', voice: 'denis' })) { /* drain */ }
  assert.equal(calls.configs.length, 1);
});

test('engine appends native tail samples that were absent from progress callbacks', async () => {
  const { requireImpl } = fakeRequire();
  const engine = new LocalTtsEngine({ manifest, cacheDir: 'C:/not-used', requireImpl });
  const chunks = [];
  for await (const chunk of engine.synthesize({ text: 'Тест', voice: 'dmitri' })) chunks.push(Buffer.from(chunk));
  const pcm = Buffer.concat(chunks);
  assert.equal(pcm.length % 2, 0);
  assert.equal(pcm.length, 10);
  assert.equal(pcm.readInt16LE(0), 0);
  assert.equal(pcm.readInt16LE(8), 32767);
});

test('engine rejects empty, unknown-voice, and oversized input before invoking native synthesis', async () => {
  const { requireImpl, calls } = fakeRequire();
  const engine = new LocalTtsEngine({ manifest, cacheDir: 'C:/not-used', requireImpl });
  await assert.rejects(async () => {
    for await (const _chunk of engine.synthesize({ text: '   ', voice: 'dmitri' })) { /* drain */ }
  }, error => error.code === 'text-rejected');
  await assert.rejects(async () => {
    for await (const _chunk of engine.synthesize({ text: 'Привет', voice: 'unknown' })) { /* drain */ }
  }, error => error.code === 'text-rejected');
  await assert.rejects(async () => {
    for await (const _chunk of engine.synthesize({ text: 'а'.repeat(manifest.maxCharacters + 1), voice: 'dmitri' })) { /* drain */ }
  }, error => error.code === 'text-rejected');
  assert.equal(calls.configs.length, 0);
});

test('engine exposes actionable missing-runtime and version failures', () => {
  const missing = new LocalTtsEngine({ manifest, cacheDir: 'C:/not-used', requireImpl: fakeRequire({ missing: 'sherpa' }).requireImpl });
  assert.throws(() => missing.checkRuntime(), error => error.code === 'runtime-missing');
  const wrong = new LocalTtsEngine({ manifest, cacheDir: 'C:/not-used', requireImpl: fakeRequire({ sherpaVersion: '1.0.0' }).requireImpl });
  assert.throws(() => wrong.checkRuntime(), error => error.code === 'runtime-version');
});

test('pre-aborted synthesis rejects with AbortError', async () => {
  const { requireImpl } = fakeRequire();
  const engine = new LocalTtsEngine({ manifest, cacheDir: 'C:/not-used', requireImpl });
  const controller = new AbortController();
  controller.abort();
  const iterator = engine.synthesize({ text: 'Привет', voice: 'dmitri' }, controller.signal);
  await assert.rejects(iterator.next(), error => error.name === 'AbortError');
});

test('stopping consumption early is contained without unhandled native rejection', async () => {
  const { requireImpl } = fakeRequire({ emitEveryCallback: true });
  const engine = new LocalTtsEngine({ manifest, cacheDir: 'C:/not-used', requireImpl });
  const iterator = engine.synthesize({ text: 'Привет', voice: 'dmitri' });
  const first = await iterator.next();
  assert.equal(first.done, false);
  await iterator.return();
  await new Promise(resolve => setTimeout(resolve, 15));
  engine.dispose();
});
