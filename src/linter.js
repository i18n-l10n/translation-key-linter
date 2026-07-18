import { readFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { flatten } from './flatten.js';
import { parseIcu } from './icu-parser.js';
import { extractPlaceholders, comparePlaceholders } from './placeholders.js';
import { checkCategories } from './plural-categories.js';
import { compileIgnore } from './config.js';
import { RULES } from './rules-meta.js';

/**
 * @typedef {Object} Finding
 * @property {string} locale    - locale the finding belongs to (e.g. "fr").
 * @property {string} rule      - rule id (e.g. "missing-key").
 * @property {'warn'|'error'} severity
 * @property {string} key       - the dotted key involved ("" when not key-specific).
 * @property {string} message   - human-readable description.
 * @property {string} hint      - remediation hint (with a guide URL).
 */

/**
 * Run the full lint over a resolved config.
 * @param {import('./config.js').ResolvedConfig} config
 * @returns {{
 *   base: string,
 *   locales: string[],
 *   findings: Finding[],
 *   summary: { errors: number, warnings: number, byRule: Record<string, number> },
 * }}
 */
export function lint(config) {
  const isIgnored = compileIgnore(config.ignoreKeys);
  const files = discoverLocaleFiles(config.localesDir);

  const baseFile = files.find((f) => f.locale === config.base);
  if (!baseFile) {
    throw new Error(
      `Base locale "${config.base}" not found in ${config.localesDir}. ` +
        `Found: ${files.map((f) => f.locale).join(', ') || '(none)'}`,
    );
  }

  const baseMap = loadLocale(baseFile.path);
  /** @type {Finding[]} */
  const findings = [];

  // The base locale is still a locale: check its own values for emptiness and
  // ICU validity so a broken source string is caught too.
  auditSelf(config.base, baseMap, isIgnored, config, findings);

  const targets = files.filter((f) => f.locale !== config.base).sort((a, b) => a.locale.localeCompare(b.locale));
  for (const target of targets) {
    const targetMap = loadLocale(target.path);
    auditSelf(target.locale, targetMap, isIgnored, config, findings);
    compareToBase(config.base, baseMap, target.locale, targetMap, isIgnored, config, findings);
  }

  return {
    base: config.base,
    locales: files.map((f) => f.locale),
    findings,
    summary: summarize(findings),
  };
}

/** Checks that apply to a single locale in isolation (emptiness + ICU health). */
function auditSelf(locale, map, isIgnored, config, findings) {
  for (const [key, value] of map) {
    if (isIgnored(key)) continue;
    const str = typeof value === 'string' ? value : String(value ?? '');

    if (isEnabled(config, 'empty-value') && typeof value === 'string' && value.trim() === '') {
      push(findings, config, locale, 'empty-value', key, `"${key}" is empty in ${locale}.`);
    }

    if (typeof value === 'string') {
      auditIcu(locale, key, str, config, findings);
    }
  }
}

/** ICU syntax + CLDR plural-category checks for one message. */
function auditIcu(locale, key, str, config, findings) {
  const parsed = parseIcu(str);
  if (!parsed.hasIcuSyntax) return; // not an ICU message; nothing to check.

  if (isEnabled(config, 'icu-syntax-error') && !parsed.ok) {
    const detail = parsed.errors.map((e) => e.message).join('; ');
    push(findings, config, locale, 'icu-syntax-error', key, `"${key}" has invalid ICU syntax in ${locale}: ${detail}.`);
    return; // a broken message can't be meaningfully checked further.
  }

  if (!isEnabled(config, 'icu-plural-category-mismatch')) return;
  for (const plural of parsed.plurals) {
    const result = checkCategories(locale, plural.type, plural.categories);
    if (result.unsupportedLocale) {
      push(
        findings,
        config,
        locale,
        'icu-plural-category-mismatch',
        key,
        `"${key}" uses a ${plural.type}, but "${locale}" is not a locale Intl.PluralRules understands; cannot verify categories.`,
      );
      continue;
    }
    if (result.ok) continue;
    const parts = [];
    if (result.missing.length) {
      parts.push(`is missing the required ${result.type} ${pluralize('category', result.missing.length)} [${result.missing.join(', ')}]`);
    }
    if (result.extra.length) {
      parts.push(`declares ${pluralize('category', result.extra.length)} [${result.extra.join(', ')}] that "${locale}" never uses`);
    }
    push(
      findings,
      config,
      locale,
      'icu-plural-category-mismatch',
      key,
      `"${key}" {${plural.name}, ${plural.type}} in ${locale} ${parts.join('; ')}. ` +
        `CLDR ${result.type} categories for "${locale}": [${result.required.join(', ')}].`,
    );
  }
}

/** Checks that compare a target locale against the base. */
function compareToBase(baseLocale, baseMap, locale, targetMap, isIgnored, config, findings) {
  // missing-key: in base, not in target.
  if (isEnabled(config, 'missing-key')) {
    for (const key of baseMap.keys()) {
      if (isIgnored(key)) continue;
      if (!targetMap.has(key)) {
        push(findings, config, locale, 'missing-key', key, `"${key}" is defined in ${baseLocale} but missing from ${locale}.`);
      }
    }
  }

  // extra-key: in target, not in base.
  if (isEnabled(config, 'extra-key')) {
    for (const key of targetMap.keys()) {
      if (isIgnored(key)) continue;
      if (!baseMap.has(key)) {
        push(findings, config, locale, 'extra-key', key, `"${key}" exists in ${locale} but not in base ${baseLocale}.`);
      }
    }
  }

  // placeholder-mismatch: keys present in both.
  if (isEnabled(config, 'placeholder-mismatch')) {
    for (const [key, baseValue] of baseMap) {
      if (isIgnored(key) || !targetMap.has(key)) continue;
      const targetValue = targetMap.get(key);
      if (typeof baseValue !== 'string' || typeof targetValue !== 'string') continue;

      // A separate rule reports ICU syntax errors; don't double-flag those here.
      if (detectHasIcuSyntaxError(baseValue) || detectHasIcuSyntaxError(targetValue)) continue;

      const cmp = comparePlaceholders(extractPlaceholders(baseValue), extractPlaceholders(targetValue));
      if (cmp.equal) continue;
      const parts = [];
      if (cmp.styleMismatch) parts.push('uses a different interpolation style than the base string');
      if (cmp.missing.length) parts.push(`missing ${formatTokens(cmp.missing)}`);
      if (cmp.extra.length) parts.push(`has unexpected ${formatTokens(cmp.extra)}`);
      push(findings, config, locale, 'placeholder-mismatch', key, `"${key}" in ${locale} ${parts.join('; ')}.`);
    }
  }
}

function formatTokens(tokens) {
  return `${pluralize('placeholder', tokens.length)} ${tokens.map((t) => `\`${t}\``).join(', ')}`;
}

/** Naive English pluralisation for finding messages ("category" -> "categories"). */
function pluralize(word, count) {
  if (count === 1) return word;
  if (word.endsWith('y')) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

function detectHasIcuSyntaxError(value) {
  const parsed = parseIcu(value);
  return parsed.hasIcuSyntax && !parsed.ok;
}

/* ------------------------------------------------------------------ */
/* Locale file discovery + loading                                    */
/* ------------------------------------------------------------------ */

const CONFIG_FILENAME = 'i18nlint.config.json';

/**
 * Discover `*.json` locale files directly inside a directory.
 * The linter's own config file is skipped.
 * @param {string} dir
 * @returns {{ locale: string, path: string }[]}
 */
export function discoverLocaleFiles(dir) {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith('.json')) continue;
    if (entry.name === CONFIG_FILENAME) continue;
    files.push({ locale: basename(entry.name, '.json'), path: join(dir, entry.name) });
  }
  return files;
}

function loadLocale(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    throw new Error(`Could not read locale file ${path}: ${err.message}`);
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid JSON in locale file ${path}: ${err.message}`);
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error(`Locale file ${path} must contain a JSON object at the top level.`);
  }
  return flatten(json);
}

/* ------------------------------------------------------------------ */
/* Finding helpers                                                    */
/* ------------------------------------------------------------------ */

function isEnabled(config, rule) {
  return config.rules[rule] !== 'off';
}

function push(findings, config, locale, rule, key, message) {
  const severity = config.rules[rule];
  if (severity === 'off') return;
  findings.push({ locale, rule, severity, key, message, hint: RULES[rule].hint });
}

function summarize(findings) {
  const byRule = {};
  let errors = 0;
  let warnings = 0;
  for (const f of findings) {
    byRule[f.rule] = (byRule[f.rule] || 0) + 1;
    if (f.severity === 'error') errors++;
    else if (f.severity === 'warn') warnings++;
  }
  return { errors, warnings, byRule };
}
