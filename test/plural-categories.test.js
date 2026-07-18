import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requiredCategories, checkCategories } from '../src/plural-categories.js';

test('requiredCategories reflects CLDR via Intl for cardinal', () => {
  assert.deepEqual(requiredCategories('en', 'cardinal').categories.sort(), ['one', 'other']);
  assert.deepEqual(requiredCategories('ar', 'cardinal').categories.sort(), ['few', 'many', 'one', 'other', 'two', 'zero']);
  assert.deepEqual(requiredCategories('pl', 'cardinal').categories.sort(), ['few', 'many', 'one', 'other']);
});

test('requiredCategories differs for ordinal', () => {
  assert.deepEqual(requiredCategories('ar', 'ordinal').categories, ['other']);
  // English ordinals need one/two/few/other (1st, 2nd, 3rd, 4th).
  assert.deepEqual(requiredCategories('en', 'ordinal').categories.sort(), ['few', 'one', 'other', 'two']);
});

test('requiredCategories returns null for an unsupported locale tag', () => {
  assert.equal(requiredCategories('not-a-locale!!', 'cardinal'), null);
});

test('checkCategories: complete English plural is ok', () => {
  const r = checkCategories('en', 'plural', ['one', 'other']);
  assert.equal(r.ok, true);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.extra, []);
});

test('checkCategories: Arabic plural missing categories', () => {
  const r = checkCategories('ar', 'plural', ['one', 'other']);
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing.sort(), ['few', 'many', 'two', 'zero']);
  assert.deepEqual(r.extra, []);
});

test('checkCategories: Polish plural with a dead "two" branch', () => {
  const r = checkCategories('pl', 'plural', ['one', 'two', 'other']);
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing.sort(), ['few', 'many']);
  assert.deepEqual(r.extra, ['two']);
});

test('checkCategories: selectordinal uses ordinal rules', () => {
  // ar ordinal only needs "other"; providing extra keyword categories is dead code.
  const r = checkCategories('ar', 'selectordinal', ['one', 'other']);
  assert.equal(r.type, 'ordinal');
  assert.deepEqual(r.extra, ['one']);
  assert.deepEqual(r.missing, []);
});

test('checkCategories: unsupported locale is reported', () => {
  const r = checkCategories('zz-nope!!', 'plural', ['other']);
  assert.equal(r.unsupportedLocale, true);
});
