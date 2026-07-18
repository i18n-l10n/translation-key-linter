import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lint } from '../src/linter.js';
import { loadConfig } from '../src/config.js';
import { makeLocaleDir } from './helpers.js';

/** Run the linter against an in-memory set of locales. */
function run(locales, { base = 'en', rules, ignoreKeys } = {}) {
  const { dir, cleanup } = makeLocaleDir(locales);
  try {
    const config = loadConfig({ localesDir: dir, base });
    if (rules) Object.assign(config.rules, rules);
    if (ignoreKeys) config.ignoreKeys = ignoreKeys;
    return lint(config);
  } finally {
    cleanup();
  }
}

/** All findings for a given rule id. */
const forRule = (result, rule) => result.findings.filter((f) => f.rule === rule);

test('missing-key: base key absent from target', () => {
  const result = run({
    en: { greeting: 'Hi', farewell: 'Bye' },
    de: { greeting: 'Hallo' },
  });
  const found = forRule(result, 'missing-key');
  assert.equal(found.length, 1);
  assert.equal(found[0].locale, 'de');
  assert.equal(found[0].key, 'farewell');
  assert.equal(found[0].severity, 'error');
});

test('missing-key: negative — locales in sync produce none', () => {
  const result = run({
    en: { greeting: 'Hi' },
    de: { greeting: 'Hallo' },
  });
  assert.equal(forRule(result, 'missing-key').length, 0);
});

test('extra-key: target key not in base', () => {
  const result = run({
    en: { greeting: 'Hi' },
    de: { greeting: 'Hallo', bonus: 'Extra' },
  });
  const found = forRule(result, 'extra-key');
  assert.equal(found.length, 1);
  assert.equal(found[0].key, 'bonus');
  assert.equal(found[0].severity, 'warn');
});

test('empty-value: whitespace-only value flagged', () => {
  const result = run({
    en: { a: 'x', b: 'y' },
    de: { a: 'x', b: '   ' },
  });
  const found = forRule(result, 'empty-value');
  assert.equal(found.length, 1);
  assert.equal(found[0].locale, 'de');
  assert.equal(found[0].key, 'b');
});

test('empty-value: negative — non-empty values pass', () => {
  const result = run({ en: { a: 'x' }, de: { a: 'y' } });
  assert.equal(forRule(result, 'empty-value').length, 0);
});

test('placeholder-mismatch: renamed argument flagged', () => {
  const result = run({
    en: { welcome: 'Hi {name}' },
    fr: { welcome: 'Salut {nom}' },
  });
  const found = forRule(result, 'placeholder-mismatch');
  assert.equal(found.length, 1);
  assert.match(found[0].message, /missing placeholder `name`/);
  assert.match(found[0].message, /unexpected placeholder `nom`/);
});

test('placeholder-mismatch: negative — matching placeholders pass', () => {
  const result = run({
    en: { welcome: 'Hi {name}, {count} left' },
    fr: { welcome: '{count} restants pour {name}' },
  });
  assert.equal(forRule(result, 'placeholder-mismatch').length, 0);
});

test('placeholder-mismatch: printf specifier drift flagged', () => {
  const result = run({
    en: { stat: '%s scored %d' },
    de: { stat: '%s hat gepunktet' },
  });
  assert.equal(forRule(result, 'placeholder-mismatch').length, 1);
});

test('icu-plural-category-mismatch: Arabic missing categories', () => {
  const result = run({
    en: { n: '{count, plural, one {# item} other {# items}}' },
    ar: { n: '{count, plural, one {عنصر} other {# عناصر}}' },
  });
  const found = forRule(result, 'icu-plural-category-mismatch').filter((f) => f.locale === 'ar');
  assert.equal(found.length, 1);
  assert.match(found[0].message, /missing the required cardinal categories/);
  assert.match(found[0].message, /few/);
});

test('icu-plural-category-mismatch: negative — complete Polish plural passes', () => {
  const result = run({
    en: { n: '{count, plural, one {# item} other {# items}}' },
    pl: { n: '{count, plural, one {# element} few {# elementy} many {# elementów} other {# elementu}}' },
  });
  const found = forRule(result, 'icu-plural-category-mismatch').filter((f) => f.locale === 'pl');
  assert.equal(found.length, 0);
});

test('icu-plural-category-mismatch: dead category flagged as extra', () => {
  const result = run({
    en: { n: '{count, plural, one {# item} other {# items}}' },
    pl: { n: '{count, plural, one {a} two {b} few {c} many {d} other {e}}' },
  });
  const found = forRule(result, 'icu-plural-category-mismatch').filter((f) => f.locale === 'pl');
  assert.equal(found.length, 1);
  assert.match(found[0].message, /never uses/);
  assert.match(found[0].message, /two/);
});

test('icu-syntax-error: unclosed argument flagged', () => {
  const result = run({
    en: { n: 'Only {count} left' },
    pl: { n: 'Tylko {count' },
  });
  const found = forRule(result, 'icu-syntax-error');
  assert.equal(found.length, 1);
  assert.equal(found[0].locale, 'pl');
});

test('icu-syntax-error suppresses placeholder-mismatch on same broken key', () => {
  const result = run({
    en: { n: 'Only {count} left' },
    pl: { n: 'Tylko {count' },
  });
  assert.equal(forRule(result, 'placeholder-mismatch').length, 0);
});

test('base locale is itself audited for syntax + emptiness', () => {
  const result = run({
    en: { broken: '{count, plural, one {x}}', blank: '   ' },
    de: { broken: '{count, plural, one {x} other {y}}', blank: 'ok' },
  });
  assert.ok(forRule(result, 'icu-syntax-error').some((f) => f.locale === 'en'));
  assert.ok(forRule(result, 'empty-value').some((f) => f.locale === 'en'));
});

test('rule severity "off" disables a rule', () => {
  const result = run(
    { en: { a: 'x', b: 'y' }, de: { a: 'x' } },
    { rules: { 'missing-key': 'off' } },
  );
  assert.equal(forRule(result, 'missing-key').length, 0);
});

test('ignoreKeys skips matching keys (with wildcard)', () => {
  const result = run(
    { en: { 'debug.a': 'x', 'debug.b': 'y', real: 'z' }, de: { real: 'z' } },
    { ignoreKeys: ['debug.*'] },
  );
  const missing = forRule(result, 'missing-key');
  assert.equal(missing.length, 0);
});

test('nested and flat locale files compare equivalently', () => {
  const result = run({
    en: { a: { b: 'x' } },
    de: { 'a.b': 'y' },
  });
  assert.equal(result.findings.length, 0);
});

test('summary counts errors and warnings by severity', () => {
  const result = run({
    en: { a: 'x', b: 'y' },
    de: { a: 'x', c: 'extra' },
  });
  // missing "b" -> error; extra "c" -> warning
  assert.equal(result.summary.errors, 1);
  assert.equal(result.summary.warnings, 1);
});

test('throws when the base locale file is absent', () => {
  const { dir, cleanup } = makeLocaleDir({ de: { a: 'x' } });
  try {
    const config = loadConfig({ localesDir: dir, base: 'en' });
    assert.throws(() => lint(config), /Base locale "en" not found/);
  } finally {
    cleanup();
  }
});
