import { parseIcu } from './icu-parser.js';

/**
 * Placeholder / interpolation analysis.
 *
 * Different i18n stacks use different interpolation syntaxes. This module detects
 * which style a message uses and extracts a comparable "signature" so the linter
 * can tell whether a translation carries the same set of interpolations as the
 * base string.
 *
 * Supported styles:
 *   - "icu"      : {name}, {count, number}, {count, plural, ...}  -> compares argument NAMES
 *   - "mustache" : {{ name }}                                     -> compares variable NAMES
 *   - "printf"   : %s %d %1$s %(name)s                            -> compares the ordered specifiers
 *   - "none"     : no interpolation detected
 *
 * @typedef {Object} PlaceholderInfo
 * @property {'icu'|'mustache'|'printf'|'none'} style
 * @property {string[]} tokens  - canonical, comparable tokens (names or specifiers).
 * @property {boolean} named    - whether tokens are argument names (order-insensitive).
 */

const MUSTACHE_RE = /\{\{\s*([\w.$-]+)\s*\}\}/g;
// printf: optional positional (1$), optional (name), flags/width/precision, then a conversion char.
const PRINTF_RE = /%(?:(\d+)\$)?(?:\((\w+)\))?[-+ 0#]*\d*(?:\.\d+)?([sdifgGeExXoc])/g;

/**
 * Detect the interpolation style of a message.
 * @param {string} message
 * @returns {'icu'|'mustache'|'printf'|'none'}
 */
export function detectStyle(message) {
  const str = String(message);
  if (/\{\{/.test(str)) return 'mustache';
  PRINTF_RE.lastIndex = 0;
  if (PRINTF_RE.test(str)) return 'printf';
  if (str.includes('{')) return 'icu';
  return 'none';
}

/**
 * Extract a comparable placeholder signature from a message.
 * @param {string} message
 * @returns {PlaceholderInfo}
 */
export function extractPlaceholders(message) {
  const str = String(message);
  const style = detectStyle(str);

  if (style === 'mustache') {
    const names = new Set();
    let m;
    MUSTACHE_RE.lastIndex = 0;
    while ((m = MUSTACHE_RE.exec(str)) !== null) names.add(m[1]);
    return { style, tokens: [...names].sort(), named: true };
  }

  if (style === 'printf') {
    const specs = [];
    let m;
    PRINTF_RE.lastIndex = 0;
    while ((m = PRINTF_RE.exec(str)) !== null) {
      const [, positional, name, conv] = m;
      if (name) specs.push(`(${name})${conv}`);
      else if (positional) specs.push(`${positional}$${conv}`);
      else specs.push(`%${conv}`);
    }
    // printf is positional: order is significant, so we keep it (do not sort).
    return { style, tokens: specs, named: false };
  }

  if (style === 'icu') {
    const parsed = parseIcu(str);
    return { style, tokens: [...parsed.argNames].sort(), named: true };
  }

  return { style, tokens: [], named: false };
}

/**
 * Compare two placeholder signatures.
 *
 * For named styles (icu, mustache) the comparison is set-based. For printf it is
 * an ordered/multiset comparison because positional specifiers are order-sensitive.
 *
 * @param {PlaceholderInfo} base
 * @param {PlaceholderInfo} target
 * @returns {{ equal: boolean, missing: string[], extra: string[], styleMismatch: boolean }}
 *   `missing` = present in base but not target; `extra` = present in target but not base.
 */
export function comparePlaceholders(base, target) {
  const styleMismatch =
    base.style !== 'none' && target.style !== 'none' && base.style !== target.style;

  if (base.named && target.named) {
    const baseSet = new Set(base.tokens);
    const targetSet = new Set(target.tokens);
    const missing = [...baseSet].filter((t) => !targetSet.has(t));
    const extra = [...targetSet].filter((t) => !baseSet.has(t));
    return { equal: missing.length === 0 && extra.length === 0 && !styleMismatch, missing, extra, styleMismatch };
  }

  // Multiset comparison (covers printf and mixed styles).
  const missing = multisetDiff(base.tokens, target.tokens);
  const extra = multisetDiff(target.tokens, base.tokens);
  return { equal: missing.length === 0 && extra.length === 0 && !styleMismatch, missing, extra, styleMismatch };
}

/** Items in `a` that are not covered by `b`, honouring multiplicity. */
function multisetDiff(a, b) {
  const counts = new Map();
  for (const item of b) counts.set(item, (counts.get(item) || 0) + 1);
  const result = [];
  for (const item of a) {
    const c = counts.get(item) || 0;
    if (c > 0) counts.set(item, c - 1);
    else result.push(item);
  }
  return result;
}
