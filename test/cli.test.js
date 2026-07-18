import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseArgs } from '../bin/i18n-lint.js';
import { makeLocaleDir } from './helpers.js';

const here = dirname(fileURLToPath(import.meta.url));
const BIN = join(here, '..', 'bin', 'i18n-lint.js');
const EXAMPLES = join(here, '..', 'examples');

/** Run the CLI, returning { code, stdout, stderr }. */
function runCli(args) {
  try {
    const stdout = execFileSync('node', [BIN, ...args], { encoding: 'utf8' });
    return { code: 0, stdout, stderr: '' };
  } catch (err) {
    return { code: err.status, stdout: err.stdout || '', stderr: err.stderr || '' };
  }
}

// --- argument parsing (unit) ---------------------------------------

test('parseArgs: positional locales dir', () => {
  const { options, error } = parseArgs(['examples']);
  assert.equal(error, undefined);
  assert.equal(options.localesDir, 'examples');
});

test('parseArgs: flags', () => {
  const { options } = parseArgs(['--base', 'de', '--format', 'json', './locales']);
  assert.equal(options.base, 'de');
  assert.equal(options.format, 'json');
  assert.equal(options.localesDir, './locales');
});

test('parseArgs: --format=json inline form', () => {
  const { options } = parseArgs(['--format=json', 'x']);
  assert.equal(options.format, 'json');
});

test('parseArgs: invalid format is rejected', () => {
  const { error } = parseArgs(['--format', 'xml']);
  assert.match(error, /--format must be/);
});

test('parseArgs: unknown option is rejected', () => {
  const { error } = parseArgs(['--wat']);
  assert.match(error, /Unknown option/);
});

test('parseArgs: --help / --version', () => {
  assert.equal(parseArgs(['--help']).help, true);
  assert.equal(parseArgs(['-v']).version, true);
});

// --- end-to-end (child process) ------------------------------------

test('CLI exits 1 on the drifted examples directory', () => {
  const { code, stdout } = runCli(['examples']);
  assert.equal(code, 1);
  assert.match(stdout, /error/);
  assert.match(stdout, /icu-plural-category-mismatch/);
});

test('CLI --format json produces parseable machine output', () => {
  const { code, stdout } = runCli(['--format', 'json', EXAMPLES]);
  assert.equal(code, 1);
  const data = JSON.parse(stdout);
  assert.equal(data.base, 'en');
  assert.ok(Array.isArray(data.findings));
  assert.ok(data.summary.errors > 0);
  assert.ok(data.findings.every((f) => f.rule && f.locale && f.hint));
});

test('CLI exits 0 when locales are clean', () => {
  const { dir, cleanup } = makeLocaleDir({
    en: { greeting: 'Hi {name}' },
    de: { greeting: 'Hallo {name}' },
  });
  try {
    const { code } = runCli([dir]);
    assert.equal(code, 0);
  } finally {
    cleanup();
  }
});

test('CLI exits 0 with warnings only (extra key is a warning)', () => {
  const { dir, cleanup } = makeLocaleDir({
    en: { greeting: 'Hi' },
    de: { greeting: 'Hallo', bonus: 'extra' },
  });
  try {
    const { code, stdout } = runCli([dir]);
    assert.equal(code, 0);
    assert.match(stdout, /warning/);
  } finally {
    cleanup();
  }
});

test('CLI exits 2 on usage error (missing dir)', () => {
  const { code, stderr } = runCli(['/no/such/place/here']);
  assert.equal(code, 2);
  assert.match(stderr, /Error:/);
});

test('CLI --help exits 0', () => {
  const { code, stdout } = runCli(['--help']);
  assert.equal(code, 0);
  assert.match(stdout, /Usage:/);
});
