import { GUIDES } from './rules-meta.js';

/**
 * Output formatting for lint results — `pretty` (human) and `json` (machine/CI).
 */

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  green: '\x1b[32m',
  cyan: '\x1b[36m',
};

/** Decide whether ANSI colour is appropriate for the current stream. */
export function colorEnabled(stream = process.stdout) {
  if (process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR) return true;
  return Boolean(stream && stream.isTTY);
}

function makePaint(enabled) {
  return (code, text) => (enabled ? `${code}${text}${ANSI.reset}` : text);
}

/**
 * Render a pretty, grouped report.
 * @param {ReturnType<import('./linter.js').lint>} result
 * @param {{ color?: boolean }} [opts]
 * @returns {string}
 */
export function formatPretty(result, opts = {}) {
  const enabled = opts.color ?? false;
  const paint = makePaint(enabled);
  const lines = [];

  lines.push(paint(ANSI.bold, `translation-key-linter — base locale: ${result.base}`));
  lines.push(paint(ANSI.dim, `locales checked: ${result.locales.join(', ')}`));
  lines.push('');

  if (result.findings.length === 0) {
    lines.push(paint(ANSI.green, '✓ No translation drift found. All locales are in sync.'));
    lines.push('');
    lines.push(paint(ANSI.dim, learnMore()));
    return lines.join('\n');
  }

  // Group findings by locale, then by rule.
  const byLocale = groupBy(result.findings, (f) => f.locale);
  const locales = [...byLocale.keys()].sort();

  for (const locale of locales) {
    const localeFindings = byLocale.get(locale);
    lines.push(paint(ANSI.bold + ANSI.cyan, `${locale}  ${paint(ANSI.dim, `(${localeFindings.length} finding${localeFindings.length > 1 ? 's' : ''})`)}`));

    const byRule = groupBy(localeFindings, (f) => f.rule);
    for (const [rule, ruleFindings] of byRule) {
      const sev = ruleFindings[0].severity;
      const badge = sev === 'error' ? paint(ANSI.red, 'error') : paint(ANSI.yellow, 'warn ');
      lines.push(`  ${badge} ${paint(ANSI.bold, rule)}`);
      for (const f of ruleFindings) {
        lines.push(`    • ${f.message}`);
      }
      // One shared hint per rule, not per finding, to keep output tidy.
      lines.push(`    ${paint(ANSI.dim, '↳ ' + ruleFindings[0].hint)}`);
    }
    lines.push('');
  }

  const { errors, warnings } = result.summary;
  const summaryColor = errors > 0 ? ANSI.red : warnings > 0 ? ANSI.yellow : ANSI.green;
  lines.push(paint(ANSI.bold + summaryColor, `${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`));
  lines.push('');
  lines.push(paint(ANSI.dim, learnMore()));

  return lines.join('\n');
}

function learnMore() {
  return `Wire this into CI as a merge gate: ${GUIDES.ciGates}`;
}

/**
 * Render a machine-readable JSON report for CI consumption.
 * @param {ReturnType<import('./linter.js').lint>} result
 * @returns {string}
 */
export function formatJson(result) {
  return JSON.stringify(
    {
      base: result.base,
      locales: result.locales,
      summary: result.summary,
      findings: result.findings,
    },
    null,
    2,
  );
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}
