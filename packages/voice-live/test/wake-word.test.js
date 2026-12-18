import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_KEYWORD, normalizeSpeech, buildWakeTerms, findWakeWord, WakeWordDetector } from '../lib/wake-word.js';

test('default keyword is Дипсик with normalized recognition aliases', () => {
  assert.equal(DEFAULT_KEYWORD, 'Дипсик');
  assert.deepEqual(buildWakeTerms(), ['дипсик', 'дип сик', 'deepseek', 'deep seek']);
  assert.equal(normalizeSpeech('  ДИПСИК, ёлка!  '), 'дипсик елка');
});

test('wake-word match returns recognized alias and command remainder', () => {
  assert.deepEqual(findWakeWord('Дипсик, открой блокнот!'), { term: 'дипсик', normalized: 'дипсик открой блокнот', remainder: 'открой блокнот' });
  assert.equal(findWakeWord('deep seek, что на экране?').term, 'deep seek');
  assert.equal(findWakeWord('Дип сик, который час').term, 'дип сик');
});

test('matcher never fires inside a longer word or unrelated speech', () => {
  assert.equal(findWakeWord('супердипсик включи свет'), null);
  assert.equal(findWakeWord('привет, который час?'), null);
  assert.equal(findWakeWord(''), null);
  assert.equal(findWakeWord('   ...  '), null);
});

test('user can replace keyword and aliases without training a new model', () => {
  const config = { keyword: 'Слушай компьютер', aliases: ['слушай компьютар', 'эй комп'] };
  assert.deepEqual(findWakeWord('Слушай, компьютер! Открой почту', config), { term: 'слушай компьютер', normalized: 'слушай компьютер открой почту', remainder: 'открой почту' });
  assert.equal(findWakeWord('Дипсик открой почту', config), null);
  assert.equal(findWakeWord('эй, комп, стоп', config).term, 'эй комп');
  assert.throws(() => buildWakeTerms('а', []), error => error.code === 'bad-config');
});

test('evolving partial transcripts fire once per term and reset for the next command', () => {
  const detector = new WakeWordDetector();
  assert.equal(detector.feed('ди'), null);
  assert.equal(detector.feed('дипсик').term, 'дипсик');
  assert.equal(detector.feed('дипсик открой'), null, 'same partial revision is not retriggered');
  detector.reset();
  assert.equal(detector.feed('дипсик').term, 'дипсик');
});
