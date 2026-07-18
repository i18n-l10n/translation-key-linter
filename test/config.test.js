import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, compileIgnore } from '../src/config.js';
import { makeLocaleDir } from './helpers.js';

test('loadConfig: defaults applied when no config file present', () => {
  const { dir, cleanup } = makeLocaleDir({ en: { a: 'x' } });
  try {
    const config = loadConfig({ localesDir: dir });
    assert.equal(config.base, 'en');
    assert.equal(config.rules['missing-key'], 'error');
    assert.equal(config.rules['extra-key'], 'warn');
  } finally {
    cleanup();
  }
});

test('loadConfig: reads config file and resolves "locales" relative to it', () => {
  const { dir, cleanup } = makeLocaleDir(
    { en: { a: 'x' } },
    {
      'i18nlint.config.json': JSON.stringify({
        base: 'en',
        locales: '.',
        rules: { 'extra-key': 'error' },
      }),
    },
  );
  try {
    const config = loadConfig({ configPath: `${dir}/i18nlint.config.json` });
    assert.equal(config.rules['extra-key'], 'error');
    assert.equal(config.localesDir, dir);
  } finally {
    cleanup();
  }
});

test('loadConfig: CLI base overrides config base', () => {
  const { dir, cleanup } = makeLocaleDir(
    { en: { a: 'x' }, de: { a: 'y' } },
    { 'i18nlint.config.json': JSON.stringify({ base: 'en', locales: '.' }) },
  );
  try {
    const config = loadConfig({ configPath: `${dir}/i18nlint.config.json`, base: 'de', localesDir: dir });
    assert.equal(config.base, 'de');
  } finally {
    cleanup();
  }
});

test('loadConfig: rejects unknown rule name', () => {
  const { dir, cleanup } = makeLocaleDir(
    { en: { a: 'x' } },
    { 'i18nlint.config.json': JSON.stringify({ locales: '.', rules: { 'nope-rule': 'error' } }) },
  );
  try {
    assert.throws(() => loadConfig({ configPath: `${dir}/i18nlint.config.json` }), /Unknown rule/);
  } finally {
    cleanup();
  }
});

test('loadConfig: rejects invalid severity', () => {
  const { dir, cleanup } = makeLocaleDir(
    { en: { a: 'x' } },
    { 'i18nlint.config.json': JSON.stringify({ locales: '.', rules: { 'missing-key': 'fatal' } }) },
  );
  try {
    assert.throws(() => loadConfig({ configPath: `${dir}/i18nlint.config.json` }), /Invalid severity/);
  } finally {
    cleanup();
  }
});

test('loadConfig: throws for a missing locales directory', () => {
  assert.throws(() => loadConfig({ localesDir: '/definitely/not/here/xyz' }), /Locales directory not found/);
});

test('compileIgnore: exact and wildcard matching', () => {
  const ignore = compileIgnore(['debug.*', 'exact.key']);
  assert.equal(ignore('debug.anything.here'), true);
  assert.equal(ignore('exact.key'), true);
  assert.equal(ignore('other.key'), false);
});

test('compileIgnore: empty patterns never match', () => {
  const ignore = compileIgnore([]);
  assert.equal(ignore('anything'), false);
});
