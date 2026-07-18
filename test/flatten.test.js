import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flatten } from '../src/flatten.js';

test('flatten: nested object to dotted keys', () => {
  const map = flatten({ a: { b: { c: 'x' } }, d: 'y' });
  assert.equal(map.get('a.b.c'), 'x');
  assert.equal(map.get('d'), 'y');
  assert.equal(map.size, 2);
});

test('flatten: already-flat keys are preserved', () => {
  const map = flatten({ 'a.b': 'x', 'a.c': 'y' });
  assert.equal(map.get('a.b'), 'x');
  assert.equal(map.get('a.c'), 'y');
});

test('flatten: arrays use numeric index segments', () => {
  const map = flatten({ items: ['a', 'b'], nested: { list: [{ v: 1 }] } });
  assert.equal(map.get('items.0'), 'a');
  assert.equal(map.get('items.1'), 'b');
  assert.equal(map.get('nested.list.0.v'), 1);
});

test('flatten: preserves empty-string and non-string leaves', () => {
  const map = flatten({ a: '', b: 0, c: false, d: null });
  assert.equal(map.get('a'), '');
  assert.equal(map.get('b'), 0);
  assert.equal(map.get('c'), false);
  assert.equal(map.get('d'), null);
});
