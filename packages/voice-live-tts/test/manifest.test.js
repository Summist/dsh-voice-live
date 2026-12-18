import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadManifest, packageVersion } from '../lib/runtime.js';

test('voice manifest pins HTTPS sources, sizes, SHA-256 digests, and CC0-backed voices', () => {
  const manifest = loadManifest();
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.providerId, 'voice-live-local');
  assert.deepEqual(manifest.voices.map(voice => voice.id), ['dmitri', 'denis']);
  assert.equal(new Set(manifest.voices.map(voice => voice.id)).size, manifest.voices.length);
  for (const voice of manifest.voices) {
    assert.equal(voice.language, 'ru-RU');
    const archive = new URL(voice.archive.url);
    assert.equal(archive.protocol, 'https:');
    assert.equal(archive.hostname, 'github.com');
    assert.match(archive.pathname, /^\/k2-fsa\/sherpa-onnx\/releases\/download\/tts-models\//);
    assert.match(voice.archive.sha256, /^[0-9a-f]{64}$/);
    assert.ok(Number.isSafeInteger(voice.archive.bytes) && voice.archive.bytes > 0);
    assert.match(voice.archive.root, /^vits-piper-ru_RU-[a-z]+-medium-int8$/);
    assert.equal(voice.provenance.datasetLicense, 'CC0');
    assert.equal(voice.provenance.repositoryLicense, 'MIT');
    const roles = voice.files.map(file => file.role).sort();
    assert.deepEqual(roles, ['model', 'tokens']);
    for (const file of voice.files) {
      assert.ok(!file.path.includes('/') && !file.path.includes('\\') && !file.path.includes('..'));
      assert.match(file.sha256, /^[0-9a-f]{64}$/);
      assert.ok(file.bytes > 0);
    }
  }
});

test('package runtime pins match the manifest and package version is readable', () => {
  const manifest = loadManifest();
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.2');
  assert.equal(pkg.dependencies['sherpa-onnx-node'], manifest.runtime.sherpaOnnxNode);
  assert.equal(pkg.dependencies['piper-phonemize-node'], manifest.runtime.piperPhonemizeNode);
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.match(packageVersion(), /^\d+\.\d+\.\d+$/);
});
