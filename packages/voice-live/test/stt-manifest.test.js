import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('../assets/stt-models.json', import.meta.url), 'utf8'));
const codeswitch = JSON.parse(readFileSync(new URL('../assets/codeswitch-models.json', import.meta.url), 'utf8'));

test('default STT is pinned to the MIT-licensed Russian GigaAM v4 transducer', () => {
  assert.equal(manifest.sampleRate, 16000);
  assert.equal(manifest.voices.length, 1);
  const [voice] = manifest.voices;
  assert.equal(voice.id, 'gigaam-v4');
  assert.equal(voice.extractOnly, true);
  assert.match(voice.archive.url, /^https:\/\/github\.com\/k2-fsa\/sherpa-onnx\/releases\/download\/asr-models\/sherpa-onnx-nemo-transducer-punct-giga-am-v4-ru-en-2026-11-28\.tar\.bz2$/);
  assert.equal(voice.archive.bytes, 166999918);
  assert.equal(voice.archive.sha256, 'e4221f872c942dd8b552df3c855eb7a7a01ab11893a0aceae7578bef2b5b2b23');
  assert.deepEqual(voice.files.map(file => [file.role, file.path, file.bytes]), [
    ['encoder', 'encoder.int8.onnx', 240077125],
    ['decoder', 'decoder.onnx', 4600143],
    ['joiner', 'joiner.onnx', 2712927],
    ['tokens', 'tokens.txt', 9982],
  ]);
  assert.ok(voice.files.every(file => /^[0-9a-f]{64}$/.test(file.sha256)));
  assert.match(voice.provenance.archiveIncludesLicense, /MIT/);
});

test('default accurate STT pins the Apache-2.0 Russian-English code-switch Turbo model and its isolated dependencies', () => {
  assert.equal(codeswitch.modelId, 'codeswitch-turbo-v1');
  assert.equal(codeswitch.license, 'Apache-2.0');
  assert.equal(codeswitch.upstream.repository, 'coriollon/whisper-large-v3-turbo-russian-codeswitch');
  assert.match(codeswitch.upstream.revision, /^[0-9a-f]{40}$/);
  assert.equal(codeswitch.sampleRate, 16000);
  assert.equal(codeswitch.python.minimum, '3.12');
  assert.equal(codeswitch.python.computeType, 'int8');
  assert.deepEqual(codeswitch.python.packages, ['faster-whisper==1.2.1', 'ctranslate2==4.9.4', 'numpy==2.5.5']);
  assert.match(codeswitch.python.initialPrompt, /README/);
  assert.match(codeswitch.python.initialPrompt, /GitHub Actions/);
  assert.equal(new Set(codeswitch.files.map(file => file.path)).size, 5);
  assert.equal(codeswitch.files.reduce((sum, file) => sum + file.bytes, 0), codeswitch.totalBytes);
  assert.equal(codeswitch.totalBytes, 819108016);
  const model = codeswitch.files.find(file => file.path === 'model.bin');
  assert.deepEqual({ bytes: model.bytes, sha256: model.sha256 }, { bytes: 814054531, sha256: 'c7d582e058485b7d5d4572afad105127a3d82e85bb0bf91bf8f91f05fc15c4e2' });
  assert.ok(codeswitch.files.every(file => /^[0-9a-f]{64}$/.test(file.sha256)));
});
