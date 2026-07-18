/**
 * A small, focused ICU MessageFormat parser.
 *
 * SCOPE (deliberately narrow — this is a linter, not a formatter):
 *   - Plain text with ICU apostrophe quoting (`''`, `'{'`, `'{escaped}'`).
 *   - Simple arguments:            {name}
 *   - Typed arguments + styles:    {name, number}  {ts, date, short}  {p, number, ::percent}
 *   - plural / selectordinal:      {count, plural, offset:1 =0 {..} one {..} other {..}}
 *   - select:                      {gender, select, male {..} female {..} other {..}}
 *   - The plural ordinal marker `#` inside plural/selectordinal branches.
 *   - Arbitrary nesting of the above.
 *
 * It intentionally does NOT validate `number`/`date` skeletons, and it does not
 * evaluate messages. Its job is to (a) extract every argument name, (b) collect
 * plural/selectordinal categories per argument, and (c) surface syntax errors
 * (unbalanced braces, missing argument name, malformed plural/select bodies).
 *
 * @typedef {Object} PluralInfo
 * @property {string} name           - the argument name (e.g. "count").
 * @property {'plural'|'selectordinal'} type
 * @property {Set<string>} categories - keyword categories present (one, few, other, ...).
 * @property {Set<string>} exacts      - explicit `=N` selectors present.
 * @property {number|null} offset      - the plural `offset:` value, if any.
 *
 * @typedef {Object} IcuParseResult
 * @property {boolean} ok            - true when no syntax errors were found.
 * @property {{message: string, offset: number}[]} errors
 * @property {{name: string, type: string}[]} args - every argument reference.
 * @property {Set<string>} argNames  - the set of distinct argument names.
 * @property {PluralInfo[]} plurals  - one entry per plural/selectordinal argument.
 * @property {boolean} hasIcuSyntax  - true when at least one `{argument}` was seen.
 */

const ID_RE = /[0-9a-zA-Z_$.\-]/;
const KEYWORD_CATEGORIES = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);
const SUBMESSAGE_TYPES = new Set(['plural', 'selectordinal', 'select']);

class IcuParser {
  /** @param {string} str */
  constructor(str) {
    this.str = str;
    this.pos = 0;
    this.len = str.length;
    /** @type {{message: string, offset: number}[]} */
    this.errors = [];
    /** @type {{name: string, type: string}[]} */
    this.args = [];
    /** @type {PluralInfo[]} */
    this.plurals = [];
    this.hasIcuSyntax = false;
  }

  error(message, offset = this.pos) {
    this.errors.push({ message, offset });
  }

  /** @returns {IcuParseResult} */
  parse() {
    this.parseMessage(false);
    // If we stopped before the end, an unmatched `}` is the only legal reason.
    if (this.pos < this.len && this.str[this.pos] === '}') {
      this.error("Unbalanced '}' — closing brace without a matching '{'", this.pos);
    }
    const argNames = new Set(this.args.map((a) => a.name));
    return {
      ok: this.errors.length === 0,
      errors: this.errors,
      args: this.args,
      argNames,
      plurals: this.plurals,
      hasIcuSyntax: this.hasIcuSyntax,
    };
  }

  /**
   * Consume text and arguments until end-of-string or an unescaped `}`.
   * @param {boolean} inPlural - whether `#` should be treated as the plural marker.
   */
  parseMessage(inPlural) {
    while (this.pos < this.len) {
      const ch = this.str[this.pos];
      if (ch === '}') return; // caller decides whether this is legal.
      if (ch === "'") {
        this.consumeQuoted();
        continue;
      }
      if (ch === '{') {
        this.parseArgument();
        continue;
      }
      // `#` and everything else is literal text for our purposes.
      this.pos++;
    }
  }

  /**
   * ICU apostrophe quoting. A single `'` only starts a quote when it precedes a
   * syntax character ({ } # |); otherwise it is a literal apostrophe. `''` is a
   * literal apostrophe.
   */
  consumeQuoted() {
    // current char is `'`
    const next = this.str[this.pos + 1];
    if (next === "'") {
      this.pos += 2; // escaped apostrophe
      return;
    }
    if (next === '{' || next === '}' || next === '#' || next === '|') {
      this.pos += 2; // skip the opening quote and the first quoted char
      // consume until the closing apostrophe (or end of string)
      while (this.pos < this.len) {
        if (this.str[this.pos] === "'") {
          // `''` inside a quote is a literal apostrophe
          if (this.str[this.pos + 1] === "'") {
            this.pos += 2;
            continue;
          }
          this.pos++; // closing quote
          return;
        }
        this.pos++;
      }
      return;
    }
    // Lone apostrophe: literal.
    this.pos++;
  }

  skipWhitespace() {
    while (this.pos < this.len && /\s/.test(this.str[this.pos])) this.pos++;
  }

  parseId() {
    const start = this.pos;
    while (this.pos < this.len && ID_RE.test(this.str[this.pos])) this.pos++;
    return this.str.slice(start, this.pos);
  }

  /** Parse a `{...}` argument. Assumes current char is `{`. */
  parseArgument() {
    this.hasIcuSyntax = true;
    const openAt = this.pos;
    this.pos++; // consume '{'
    this.skipWhitespace();

    const name = this.parseId();
    if (name === '') {
      this.error('Expected an argument name after {', openAt);
      this.recoverToBrace();
      return;
    }
    this.skipWhitespace();

    const ch = this.str[this.pos];
    if (ch === '}') {
      this.pos++;
      this.args.push({ name, type: 'string' });
      return;
    }
    if (ch !== ',') {
      this.error(`Expected ',' or '}' in argument {${name}}`, this.pos);
      this.recoverToBrace();
      return;
    }
    this.pos++; // consume ','
    this.skipWhitespace();

    const type = this.parseId();
    if (type === '') {
      this.error(`Expected an argument type after '{${name},'`, this.pos);
      this.recoverToBrace();
      return;
    }
    this.args.push({ name, type });
    this.skipWhitespace();

    if (SUBMESSAGE_TYPES.has(type)) {
      this.parseSubMessages(name, type, openAt);
      return;
    }

    // Simple typed argument, optionally followed by `, style`.
    const after = this.str[this.pos];
    if (after === '}') {
      this.pos++;
      return;
    }
    if (after === ',') {
      this.pos++;
      this.consumeSimpleStyle(name, openAt);
      return;
    }
    this.error(`Expected ',' or '}' after type in {${name}, ${type}}`, this.pos);
    this.recoverToBrace();
  }

  /**
   * Consume a simple argument style (e.g. `short`, `::currency/USD`, `#,##0.00`)
   * up to the matching closing brace. Nested `{...}` are respected so the brace
   * counting stays balanced.
   */
  consumeSimpleStyle(name, openAt) {
    let depth = 0;
    while (this.pos < this.len) {
      const ch = this.str[this.pos];
      if (ch === "'") {
        this.consumeQuoted();
        continue;
      }
      if (ch === '{') depth++;
      if (ch === '}') {
        if (depth === 0) {
          this.pos++; // closing brace of this argument
          return;
        }
        depth--;
      }
      this.pos++;
    }
    this.error(`Unclosed argument {${name}, ...} — missing '}'`, openAt);
  }

  /**
   * Parse the body of a plural / selectordinal / select argument: a sequence of
   * `selector { submessage }` pairs, with an optional leading `offset:N` (plural).
   */
  parseSubMessages(name, type, openAt) {
    if (this.str[this.pos] !== ',') {
      this.error(`Expected ',' before ${type} options in {${name}}`, this.pos);
      this.recoverToBrace();
      return;
    }
    this.pos++; // consume ','
    this.skipWhitespace();

    const categories = new Set();
    const exacts = new Set();
    let offset = null;
    let count = 0;

    while (this.pos < this.len) {
      this.skipWhitespace();
      if (this.pos >= this.len) break;
      if (this.str[this.pos] === '}') {
        this.pos++; // end of this argument
        this.finishSubMessages(name, type, categories, exacts, offset, count, openAt);
        return;
      }

      // Read a selector token: `offset:N`, `=N`, or a keyword.
      const selStart = this.pos;
      const selector = this.readSelector();
      if (selector === '') {
        this.error(`Malformed ${type} selector in {${name}}`, selStart);
        this.recoverToBrace();
        return;
      }
      if (/^offset:/.test(selector)) {
        if (type === 'select') {
          this.error("`offset:` is not valid in a select argument", selStart);
        }
        const raw = selector.slice('offset:'.length);
        const parsed = Number.parseInt(raw, 10);
        offset = Number.isNaN(parsed) ? null : parsed;
        if (Number.isNaN(parsed)) this.error(`Invalid offset value '${raw}'`, selStart);
        continue;
      }

      this.skipWhitespace();
      if (this.str[this.pos] !== '{') {
        this.error(`Expected '{' after selector '${selector}' in {${name}}`, this.pos);
        this.recoverToBrace();
        return;
      }
      this.pos++; // consume '{'
      this.parseMessage(type !== 'select'); // `#` is a marker in plural/selectordinal only
      if (this.str[this.pos] !== '}') {
        this.error(`Unclosed branch '${selector}' in {${name}} — missing '}'`, selStart);
        return;
      }
      this.pos++; // consume branch-closing '}'
      count++;

      if (selector.startsWith('=')) {
        exacts.add(selector);
      } else if (type === 'select') {
        categories.add(selector);
      } else if (KEYWORD_CATEGORIES.has(selector)) {
        categories.add(selector);
      } else {
        this.error(
          `Unknown ${type} category '${selector}' in {${name}} ` +
            `(expected one of ${[...KEYWORD_CATEGORIES].join(', ')} or =N)`,
          selStart,
        );
      }
    }

    // Ran off the end without a closing brace.
    this.error(`Unclosed ${type} argument {${name}, ...} — missing '}'`, openAt);
  }

  finishSubMessages(name, type, categories, exacts, offset, count, openAt) {
    if (count === 0) {
      this.error(`${type} argument {${name}} has no branches`, openAt);
    }
    if (type === 'plural' || type === 'selectordinal') {
      this.plurals.push({ name, type, categories, exacts, offset });
    }
    if ((type === 'plural' || type === 'selectordinal' || type === 'select') && !categories.has('other')) {
      // `other` is mandatory in every submessage argument.
      this.error(`${type} argument {${name}} is missing the required 'other' branch`, openAt);
    }
  }

  /** Read a selector token (stops at whitespace or `{`). */
  readSelector() {
    const start = this.pos;
    while (this.pos < this.len) {
      const ch = this.str[this.pos];
      if (/\s/.test(ch) || ch === '{' || ch === '}') break;
      this.pos++;
    }
    return this.str.slice(start, this.pos);
  }

  /** Error recovery: skip forward to the next `}` so parsing can continue. */
  recoverToBrace() {
    while (this.pos < this.len && this.str[this.pos] !== '}') this.pos++;
    if (this.pos < this.len) this.pos++; // consume the `}`
  }
}

/**
 * Parse an ICU message string.
 * @param {string} message
 * @returns {IcuParseResult}
 */
export function parseIcu(message) {
  return new IcuParser(String(message)).parse();
}

export { KEYWORD_CATEGORIES };
