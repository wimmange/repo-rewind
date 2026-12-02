import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UsageError, parseTarget } from '../src/lineRange.js';

test('parses a single line', () => {
  assert.deepEqual(parseTarget('src/app.js:12'), { file: 'src/app.js', start: 12, end: 12 });
});

test('parses a range', () => {
  assert.deepEqual(parseTarget('src/app.js:40-58'), { file: 'src/app.js', start: 40, end: 58 });
});

test('keeps colons inside the path', () => {
  assert.deepEqual(parseTarget('src/weird:name.js:3-4'), { file: 'src/weird:name.js', start: 3, end: 4 });
});

test('rejects a missing colon', () => {
  assert.throws(() => parseTarget('src/app.js'), UsageError);
});

test('rejects a reversed range', () => {
  assert.throws(() => parseTarget('src/app.js:20-10'), /reversed/);
});

test('rejects non numeric lines', () => {
  assert.throws(() => parseTarget('src/app.js:one-two'), UsageError);
  assert.throws(() => parseTarget('src/app.js:0'), /start at 1/);
});

test('rejects a missing file name', () => {
  assert.throws(() => parseTarget(':10'), /missing file/);
  assert.throws(() => parseTarget(''), /expected/);
});
