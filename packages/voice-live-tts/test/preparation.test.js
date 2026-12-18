import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { TtsPreparation } from '../lib/preparation.js';
import { VoiceLiveError, abortReason } from '../lib/errors.js';
import { removeDir, sha256, tempDir } from './helpers.js';

const archiveBytes = Buffer.from('pinned fake archive bytes');
const modelBytes = Buffer.from('pinned fake model payload');

function fixtureManifest(ids = ['alpha', 'beta']) {
  return {
    schemaVersion: 1,
    providerId: 'voice-live-local',
    sampleRate: 22050,
    maxCharacters: 100,
    voices: ids.map(id => ({
      id,
      names: { ru: id, en: id },
      archive: {
        url: `https://example.test/${id}.tar.bz2`,
        bytes: archiveBytes.length,
        sha256: sha256(archiveBytes),
        root: `root-${id}`,
      },
      files: [{ path: 'model.onnx', role: 'model', bytes: modelBytes.length, sha256: sha256(modelBytes) }],
    })),
  };
}

class FakeEngine {
  constructor() { this.warmed = []; this.checked = 0; }
  checkRuntime() { this.checked += 1; }
  async warm(ids) { this.warmed = [...ids]; }
}

function fakeTransport() {
  const calls = { downloads: [], extracts: [] };
  const downloader = async ({ destination, bytes, sha256: pin, onProgress, signal }) => {
    calls.downloads.push(destination);
    await mkdir(dirname(destination), { recursive: true });
    onProgress({ completedBytes: 0, totalBytes: bytes, resumedFrom: 0 });
    signal?.throwIfAborted();
    await writeFile(destination, archiveBytes);
    onProgress({ completedBytes: bytes, totalBytes: bytes, resumedFrom: 0 });
    return { path: destination, downloaded: true, resumedFrom: 0 };
  };
  const extractor = async ({ cacheDir, voice, signal }) => {
    calls.extracts.push(voice.id);
    signal?.throwIfAborted();
    const stagingRoot = join(cacheDir, 'staging', `fake-${voice.id}-${calls.extracts.length}`);
    const rootPath = join(stagingRoot, voice.archive.root);
    await mkdir(rootPath, { recursive: true });
    await writeFile(join(rootPath, 'model.onnx'), modelBytes);
    return { stagingRoot, rootPath };
  };
  return { calls, downloader, extractor };
}

test('first run downloads, extracts, warms, and publishes both voices; a new run reuses verified files', async () => {
  const dir = await tempDir();
  try {
    const manifest = fixtureManifest();
    const engine = new FakeEngine();
    const transport = fakeTransport();
    const prep = new TtsPreparation({ manifest, cacheDir: dir, engine, ...transport });
    const events = [];
    const unsubscribe = prep.subscribe(() => events.push(prep.snapshot().phase));
    assert.equal(prep.start(), true);
    assert.equal(prep.start(), false, 'a concurrent start must not launch a second preparation');
    await prep.waitUntilSettled();
    const state = prep.snapshot();
    assert.equal(state.phase, 'ready');
    assert.equal(state.percent, 100);
    assert.deepEqual(state.readyVoices, ['alpha', 'beta']);
    assert.equal(state.completedBytes, state.totalBytes);
    assert.equal(engine.checked, 1);
    assert.deepEqual(engine.warmed, ['alpha', 'beta']);
    assert.deepEqual(transport.calls.downloads.length, 2);
    assert.deepEqual(transport.calls.extracts, ['alpha', 'beta']);
    assert.ok(events.includes('downloading'));
    assert.ok(events.includes('extracting'));
    assert.ok(events.includes('loading'));
    assert.equal(events.at(-1), 'ready');
    for (const voice of manifest.voices) {
      assert.deepEqual(await readFile(join(dir, 'models', voice.id, 'model.onnx')), modelBytes);
    }
    assert.deepEqual(await readdir(join(dir, 'staging')), [], 'staging must not retain unpacked duplicates');
    unsubscribe();

    const secondEngine = new FakeEngine();
    const second = new TtsPreparation({ manifest, cacheDir: dir, engine: secondEngine, ...transport });
    second.start();
    await second.waitUntilSettled();
    assert.equal(second.snapshot().phase, 'ready');
    assert.equal(transport.calls.downloads.length, 2, 'no redownload of verified voices');
    assert.equal(transport.calls.extracts.length, 2, 'no re-extraction of verified voices');
    assert.deepEqual(secondEngine.warmed, ['alpha', 'beta']);
  } finally { await removeDir(dir); }
});

test('a corrupted installed model is restored from a verified cached archive without redownloading it', async () => {
  const dir = await tempDir();
  try {
    const manifest = fixtureManifest(['alpha']);
    const transport = fakeTransport();
    const first = new TtsPreparation({ manifest, cacheDir: dir, engine: new FakeEngine(), ...transport });
    first.start();
    await first.waitUntilSettled();
    assert.equal(first.snapshot().phase, 'ready');
    await writeFile(join(dir, 'models', 'alpha', 'model.onnx'), Buffer.alloc(modelBytes.length, 0x41));
    const second = new TtsPreparation({ manifest, cacheDir: dir, engine: new FakeEngine(), ...transport });
    second.start();
    await second.waitUntilSettled();
    assert.equal(second.snapshot().phase, 'ready');
    assert.equal(transport.calls.downloads.length, 1);
    assert.equal(transport.calls.extracts.length, 2);
    assert.deepEqual(await readFile(join(dir, 'models', 'alpha', 'model.onnx')), modelBytes);
  } finally { await removeDir(dir); }
});

test('a network failure is reported with a stable code and Retry starts a fresh run', async () => {
  const dir = await tempDir();
  try {
    const manifest = fixtureManifest(['alpha']);
    const transport = fakeTransport();
    let fail = true;
    const flaky = async options => {
      if (fail) { transport.calls.downloads.push('failed'); throw new VoiceLiveError('network', 'simulated outage'); }
      return await transport.downloader(options);
    };
    const prep = new TtsPreparation({ manifest, cacheDir: dir, engine: new FakeEngine(), downloader: flaky, extractor: transport.extractor });
    prep.start();
    await prep.waitUntilSettled();
    let state = prep.snapshot();
    assert.equal(state.phase, 'failed');
    assert.equal(state.error.code, 'network');
    assert.equal(state.error.retryable, true);
    assert.equal(state.retryable, true);
    assert.equal(state.canCancel, false);
    fail = false;
    assert.equal(prep.retry(), true);
    assert.equal(prep.retry(), false);
    await prep.waitUntilSettled();
    state = prep.snapshot();
    assert.equal(state.phase, 'ready');
    assert.equal(state.error, null);
    assert.deepEqual(state.readyVoices, ['alpha']);
  } finally { await removeDir(dir); }
});

test('cancel aborts an active transfer, preserves progress, and allows retry', async () => {
  const dir = await tempDir();
  try {
    const manifest = fixtureManifest(['alpha']);
    const transport = fakeTransport();
    let started;
    const startedPromise = new Promise(resolve => { started = resolve; });
    let aborted = 0;
    const blocking = async ({ signal, onProgress }) => {
      onProgress({ completedBytes: 8, totalBytes: archiveBytes.length, resumedFrom: 0 });
      started();
      await new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => { aborted += 1; reject(abortReason(signal)); }, { once: true });
      });
      throw new Error('unreachable');
    };
    let first = true;
    const downloader = async options => {
      if (first) { first = false; return await blocking(options); }
      return await transport.downloader(options);
    };
    const prep = new TtsPreparation({ manifest, cacheDir: dir, engine: new FakeEngine(), downloader, extractor: transport.extractor });
    prep.start();
    await startedPromise;
    const during = prep.snapshot();
    assert.equal(during.phase, 'downloading');
    assert.equal(during.canCancel, true);
    assert.ok(during.completedBytes > 0 && during.completedBytes < during.totalBytes);
    assert.equal(prep.cancel(), true);
    assert.equal(prep.cancel(), false);
    await prep.waitUntilSettled();
    const cancelled = prep.snapshot();
    assert.equal(cancelled.phase, 'cancelled');
    assert.equal(cancelled.error.code, 'cancelled');
    assert.equal(cancelled.retryable, true);
    assert.equal(cancelled.percent, during.percent, 'progress snapshot stays visible after cancel');
    assert.equal(aborted, 1);
    assert.equal(prep.retry(), true);
    await prep.waitUntilSettled();
    assert.equal(prep.snapshot().phase, 'ready');
  } finally { await removeDir(dir); }
});

test('dispose cancels active work and is safe when called twice', async () => {
  const dir = await tempDir();
  try {
    const manifest = fixtureManifest(['alpha']);
    let release;
    let entered;
    const enteredPromise = new Promise(resolve => { entered = resolve; });
    const blocking = ({ signal }) => new Promise((_resolve, reject) => {
      release = () => reject(abortReason(signal));
      signal.addEventListener('abort', () => reject(abortReason(signal)), { once: true });
      entered();
    });
    const prep = new TtsPreparation({ manifest, cacheDir: dir, engine: new FakeEngine(), downloader: blocking, extractor: async () => { throw new Error('not called'); } });
    prep.start();
    await enteredPromise;
    assert.equal(typeof release, 'function');
    await prep.dispose();
    assert.equal(prep.snapshot().phase, 'cancelled');
    await prep.dispose();
    await prep.waitUntilSettled();
  } finally { await removeDir(dir); }
});
