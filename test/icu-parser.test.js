import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIcu } from '../src/icu-parser.js';

test('parses plain text as a valid message with no args', () => {
  const r = parseIcu('Just some text, 100% fine.');
  assert.equal(r.ok, true);
  assert.equal(r.hasIcuSyntax, false);
  assert.equal(r.argNames.size, 0);
});

test('extracts a simple argument name', () => {
  const r = parseIcu('Welcome, {name}!');
  assert.equal(r.ok, true);
  assert.equal(r.hasIcuSyntax, true);
  assert.deepEqual([...r.argNames], ['name']);
});

test('extracts multiple argument names', () => {
  const r = parseIcu('{done} of {total} complete');
  assert.deepEqual([...r.argNames].sort(), ['done', 'total']);
});

test('extracts typed argument with a style', () => {
  const r = parseIcu('Only {count, number, ::currency/USD} left');
  assert.equal(r.ok, true);
  assert.deepEqual([...r.argNames], ['count']);
  assert.equal(r.args[0].type, 'number');
});

test('collects plural categories', () => {
  const r = parseIcu('{count, plural, one {# item} other {# items}}');
  assert.equal(r.ok, true);
  assert.equal(r.plurals.length, 1);
  assert.equal(r.plurals[0].name, 'count');
  assert.equal(r.plurals[0].type, 'plural');
  assert.deepEqual([...r.plurals[0].categories].sort(), ['one', 'other']);
});

test('collects plural categories with offset and exact matches', () => {
  const r = parseIcu('{n, plural, offset:1 =0 {none} one {# one} other {# many}}');
  assert.equal(r.ok, true);
  assert.equal(r.plurals[0].offset, 1);
  assert.deepEqual([...r.plurals[0].categories].sort(), ['one', 'other']);
  assert.deepEqual([...r.plurals[0].exacts], ['=0']);
});

test('handles selectordinal', () => {
  const r = parseIcu('{place, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}');
  assert.equal(r.ok, true);
  assert.equal(r.plurals[0].type, 'selectordinal');
  assert.deepEqual([...r.plurals[0].categories].sort(), ['few', 'one', 'other', 'two']);
});

test('handles select with nested arguments', () => {
  const r = parseIcu('{gender, select, male {He invited {who}} female {She invited {who}} other {They invited {who}}}');
  assert.equal(r.ok, true);
  assert.deepEqual([...r.argNames].sort(), ['gender', 'who']);
  // select args are not plurals
  assert.equal(r.plurals.length, 0);
});

test('handles nested plural inside select', () => {
  const msg = '{gender, select, other {{count, plural, one {# guest} other {# guests}}}}';
  const r = parseIcu(msg);
  assert.equal(r.ok, true);
  assert.deepEqual([...r.argNames].sort(), ['count', 'gender']);
  assert.equal(r.plurals.length, 1);
  assert.equal(r.plurals[0].name, 'count');
});

test('respects apostrophe quoting of braces', () => {
  const r = parseIcu("This '{is}' not an argument but {real} is");
  assert.equal(r.ok, true);
  assert.deepEqual([...r.argNames], ['real']);
});

// --- syntax errors -------------------------------------------------

test('error: unclosed argument', () => {
  const r = parseIcu('Only {count, number, ::currency/USD left');
  assert.equal(r.ok, false);
  assert.equal(r.hasIcuSyntax, true);
  assert.match(r.errors[0].message, /Unclosed/);
});

test('error: unbalanced closing brace', () => {
  const r = parseIcu('Hello } world');
  assert.equal(r.ok, false);
  assert.match(r.errors[0].message, /Unbalanced/);
});

test('error: empty argument braces', () => {
  const r = parseIcu('Value: {}');
  assert.equal(r.ok, false);
  assert.match(r.errors[0].message, /argument name/);
});

test('error: plural missing required other branch', () => {
  const r = parseIcu('{count, plural, one {# item}}');
  assert.equal(r.ok, false);
  assert.match(r.errors.map((e) => e.message).join(' '), /missing the required 'other'/);
});

test('error: unknown plural category', () => {
  const r = parseIcu('{count, plural, bogus {x} other {y}}');
  assert.equal(r.ok, false);
  assert.match(r.errors.map((e) => e.message).join(' '), /Unknown plural category 'bogus'/);
});

test('error: unclosed plural branch', () => {
  const r = parseIcu('{count, plural, one {# item other {# items}}');
  assert.equal(r.ok, false);
});
