import test from 'node:test';
import assert from 'node:assert/strict';
import { validateArchiveListing } from '../lib/archive.js';
import { loadManifest } from '../lib/runtime.js';

const voice = loadManifest().voices[0];
const root = voice.archive.root;

test('archive listing inside the pinned root is accepted', () => {
  const listing = `${root}/\n${root}/ru_RU-dmitri-medium.onnx\n${root}/tokens.txt\n${root}/espeak-ng-data/ru_dict\n`;
  assert.equal(validateArchiveListing(listing, voice), 4);
});

test('path traversal, absolute entries, and foreign roots are rejected', () => {
  for (const bad of [
    `${root}/../../evil.txt`, '/etc/passwd', 'C:\\Windows\\evil.dll',
    `${root}/..\\evil.txt`, 'another-root/tokens.txt',
  ]) {
    assert.throws(() => validateArchiveListing(`${root}/tokens.txt\n${bad}\n`, voice), error => error.code === 'extraction');
  }
});

test('an archive missing a required model file is rejected', () => {
  assert.throws(() => validateArchiveListing(`${root}/tokens.txt\n`, voice), error => error.code === 'extraction');
  assert.throws(() => validateArchiveListing('', voice), error => error.code === 'extraction');
});
