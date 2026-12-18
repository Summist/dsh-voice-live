import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runRegistrySelfCheck } from '../lib/self-check.js';
import { removeDir, tempDir } from './helpers.js';

function fakeRegistry(synthesize) {
  return {
    resolve(request) {
      return {
        text: request.text,
        voice: 'dmitri',
        provider: {
          info: {
            id: 'voice-live-local', location: 'host-local',
            audio: { encoding: 'pcm-s16le', sampleRate: 22050 },
          },
        },
      };
    },
    synthesize,
  };
}

test('registry self-check consumes real iterable chunks and records portable diagnostics', async () => {
  const dir = await tempDir();
  try {
    let seenRequest;
    const registry = fakeRegistry(async function* synthesize(spec, signal) {
      seenRequest = { spec, signal };
      yield new Uint8Array(2000);
      yield new Uint8Array(2096);
    });
    const controller = new AbortController();
    const result = await runRegistrySelfCheck(registry, { cacheDir: dir, version: '0.1.0', signal: controller.signal });
    assert.equal(result.ok, true);
    assert.equal(seenRequest.spec.provider.info.id, 'voice-live-local');
    assert.equal(seenRequest.signal, controller.signal);
    assert.equal(result.provider, 'voice-live-local');
    assert.equal(result.format, 'pcm-s16le');
    assert.equal(result.sampleRate, 22050);
    assert.equal(result.chunks, 2);
    assert.equal(result.pcmBytes, 4096);
    assert.equal(result.durationSeconds, Number((4096 / 2 / 22050).toFixed(3)));
    assert.ok(result.firstChunkMs >= 0 && result.elapsedMs >= 0);
    assert.equal('text' in result, false, 'the diagnostic does not store the sentence');
    const stored = JSON.parse(await readFile(join(dir, 'self-check.json'), 'utf8'));
    assert.deepEqual(stored, result);
  } finally { await removeDir(dir); }
});

test('registry self-check records failures without throwing or changing readiness', async () => {
  const dir = await tempDir();
  try {
    const registry = fakeRegistry(async function* synthesize() {
      await Promise.resolve();
      const error = new Error('simulated registry failure');
      error.code = 'service-error';
      throw error;
    });
    const result = await runRegistrySelfCheck(registry, { cacheDir: dir, version: '0.1.0' });
    assert.equal(result.ok, false);
    assert.deepEqual(result.error, { code: 'service-error', message: 'simulated registry failure' });
    const stored = JSON.parse(await readFile(join(dir, 'self-check.json'), 'utf8'));
    assert.deepEqual(stored, result);
  } finally { await removeDir(dir); }
});
