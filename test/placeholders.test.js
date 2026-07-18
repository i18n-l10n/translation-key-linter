import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectStyle, extractPlaceholders, comparePlaceholders } from '../src/placeholders.js';

test('detectStyle: icu / mustache / printf / none', () => {
  assert.equal(detectStyle('Hi {name}'), 'icu');
  assert.equal(detectStyle('Hi {{name}}'), 'mustache');
  assert.equal(detectStyle('Hi %s'), 'printf');
  assert.equal(detectStyle('Hi there'), 'none');
});

test('extractPlaceholders: icu argument names', () => {
  const info = extractPlaceholders('{count, plural, one {# of {total}} other {# of {total}}}');
  assert.equal(info.style, 'icu');
  assert.deepEqual(info.tokens, ['count', 'total']);
  assert.equal(info.named, true);
});

test('extractPlaceholders: mustache names', () => {
  const info = extractPlaceholders('Hello {{ user }}, you have {{count}} messages');
  assert.equal(info.style, 'mustache');
  assert.deepEqual(info.tokens, ['count', 'user']);
});

test('extractPlaceholders: printf specifiers keep order', () => {
  const info = extractPlaceholders('%s scored %d points');
  assert.equal(info.style, 'printf');
  assert.deepEqual(info.tokens, ['%s', '%d']);
  assert.equal(info.named, false);
});

test('extractPlaceholders: printf positional and named', () => {
  const info = extractPlaceholders('%1$s owes %(amount)d');
  assert.deepEqual(info.tokens, ['1$s', '(amount)d']);
});

test('comparePlaceholders: equal ICU sets', () => {
  const cmp = comparePlaceholders(
    extractPlaceholders('Hi {name}, {count} left'),
    extractPlaceholders('{count} restants, {name}'),
  );
  assert.equal(cmp.equal, true);
});

test('comparePlaceholders: renamed ICU argument is missing + extra', () => {
  const cmp = comparePlaceholders(
    extractPlaceholders('Welcome, {name}!'),
    extractPlaceholders('Bienvenue, {nom} !'),
  );
  assert.equal(cmp.equal, false);
  assert.deepEqual(cmp.missing, ['name']);
  assert.deepEqual(cmp.extra, ['nom']);
});

test('comparePlaceholders: printf count mismatch detected', () => {
  const cmp = comparePlaceholders(
    extractPlaceholders('%s scored %d'),
    extractPlaceholders('%s scored'),
  );
  assert.equal(cmp.equal, false);
  assert.deepEqual(cmp.missing, ['%d']);
  assert.deepEqual(cmp.extra, []);
});

test('comparePlaceholders: style mismatch flagged', () => {
  const cmp = comparePlaceholders(
    extractPlaceholders('Hi {name}'),
    extractPlaceholders('Hi {{name}}'),
  );
  assert.equal(cmp.styleMismatch, true);
  assert.equal(cmp.equal, false);
});

test('comparePlaceholders: no-placeholder strings are equal', () => {
  const cmp = comparePlaceholders(extractPlaceholders('Log out'), extractPlaceholders('Se déconnecter'));
  assert.equal(cmp.equal, true);
});
