# translation-key-linter

A **zero-dependency** Node.js CLI and CI check that scans your base locale and every other locale
file in a project and reports **translation drift** — the small, silent divergences that pile up as
a codebase grows: keys that never got translated, placeholders a translator accidentally renamed,
and (the hard one) ICU plural messages that are missing the plural categories a language actually
requires.

It is the kind of gate you drop into GitHub Actions to **fail a build when translations fall out of
sync**, so drift is caught in review instead of shipping to users.

- **Zero runtime dependencies.** Just Node 18+ (`git clone` and run — nothing to `npm install`).
- **CLDR-aware pluralization checks** powered by the platform's own `Intl.PluralRules` — no bundled
  CLDR tables that go stale.
- **Understands multiple placeholder styles**: ICU (`{name}`), mustache (`{{name}}`) and printf
  (`%s`, `%d`, `%1$s`, `%(name)s`).
- **Nested or flat JSON** locale files, compared on equal footing.
- **Pretty** human output and **JSON** machine output for CI.

---

## Why this exists

Most "missing translations" scripts stop at set-differencing the keys. That catches untranslated
strings, but it sails straight past the two bugs that actually reach production:

1. **Placeholder drift.** A translator turns `Welcome, {name}!` into `Bienvenue, {nom} !`. Every key
   is present, nothing is empty — and yet the app now renders a literal `{name}` (or throws) because
   the runtime can't find that argument.
2. **Wrong plural categories.** English needs `one` / `other`. Arabic needs `zero`, `one`, `two`,
   `few`, `many`, `other`. Polish needs `one`, `few`, `many`, `other`. If an Arabic message only
   supplies `one` / `other`, most counts silently fall through to `other` and read as broken grammar
   to native speakers. This is subtle enough that it survives code review unless a tool checks it.
   See [CLDR plural category mismatch debugging](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/pluralization-rules-across-languages/cldr-plural-category-mismatch-debugging/)
   for the background.

`translation-key-linter` checks all of it in one pass.

---

## Install

These tools are distributed by cloning the repo (not published to npm), so there is nothing to
globally install:

```bash
git clone https://github.com/i18n-l10n/translation-key-linter.git
cd translation-key-linter

# Zero dependencies — you can run it immediately:
node bin/i18n-lint.js examples
```

Requires **Node.js 18 or newer** (for built-in `Intl.PluralRules`, `fs`, and `node:test`).

---

## Quick start

Point it at a directory of locale JSON files (one file per locale, named `<locale>.json`):

```bash
node bin/i18n-lint.js path/to/locales
# or, with the bundled fixtures:
node bin/i18n-lint.js examples
```

By default the base locale is `en` and the linter compares every other `*.json` file against it.

---

## The rules

| Rule | Default | What it catches |
|------|---------|-----------------|
| `missing-key` | error | Key present in the base locale but absent from a target locale. |
| `extra-key` | warn | Key present in a target locale (or stale) but not in the base. |
| `empty-value` | warn | Key exists but the value is an empty / whitespace-only string. |
| `placeholder-mismatch` | error | The set of interpolation placeholders differs from the base string. |
| `icu-plural-category-mismatch` | error | ICU `plural` / `selectordinal` branches don't match the locale's CLDR categories. |
| `icu-syntax-error` | error | An ICU message fails to parse (unbalanced braces, bad plural/select body). |

A few details worth knowing:

- **`placeholder-mismatch`** detects the interpolation style in use and compares argument *names*
  for named styles (ICU, mustache) or the ordered specifier list for positional `printf`. Mixing
  styles between base and target is itself flagged. Placeholder rules map to the
  [ICU Message Format deep dive](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/icu-message-format-deep-dive/).
- **`icu-plural-category-mismatch`** is the flagship rule. For each `plural` (cardinal) or
  `selectordinal` (ordinal) message, it asks `Intl.PluralRules(locale).resolvedOptions()
  .pluralCategories` for the categories that locale *actually* uses, then reports both **missing**
  required categories and **dead** categories the locale never selects. Read
  [pluralization rules across languages](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/pluralization-rules-across-languages/)
  and, for the trickiest cases,
  [handling pluralization in Arabic & Slavic languages](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/pluralization-rules-across-languages/handling-pluralization-in-arabic-and-slavic-languages/).
- The base locale is checked too — a broken source string (empty value or invalid ICU) is reported
  against the base locale itself.

---

## Example output

The bundled [`examples/`](examples) directory ships deliberate drift. Running the linter against it:

```text
$ node bin/i18n-lint.js examples

translation-key-linter — base locale: en
locales checked: ar, en, fr, pl

ar  (1 finding)
  error icu-plural-category-mismatch
    • "app.itemCount" {count, plural} in ar is missing the required cardinal categories [zero, two, few, many]. CLDR cardinal categories for "ar": [zero, one, two, few, many, other].
    ↳ Provide every CLDR category your language needs (and no dead branches). See https://www.i18n-l10n.com/.../cldr-plural-category-mismatch-debugging/

fr  (5 findings)
  error icu-plural-category-mismatch
    • "app.itemCount" {count, plural} in fr is missing the required cardinal category [many]. CLDR cardinal categories for "fr": [one, many, other].
  warn  empty-value
    • "footer.copyright" is empty in fr.
  error missing-key
    • "errors.maxLength" is defined in en but missing from fr.
  warn  extra-key
    • "app.tagline" exists in fr but not in base en.
  error placeholder-mismatch
    • "app.welcome" in fr missing placeholder `name`; has unexpected placeholder `nom`.

pl  (3 findings)
  error icu-syntax-error
    • "app.priceNote" has invalid ICU syntax in pl: Unclosed argument {count, ...} — missing '}'.
  error icu-plural-category-mismatch
    • "app.extraPlural" {n, plural} in pl is missing the required cardinal categories [few, many]; declares category [two] that "pl" never uses. CLDR cardinal categories for "pl": [one, few, many, other].
  warn  extra-key
    • "app.extraPlural" exists in pl but not in base en.

6 errors, 3 warnings

Wire this into CI as a merge gate: https://www.i18n-l10n.com/.../github-actions-i18n-ci-gates/
```

(Each finding prints a full guide URL in real output; trimmed here for readability. Note how the
French `itemCount` is flagged for missing `many` — modern CLDR gives French a `many` cardinal
category, and the linter knows it because it asks `Intl`, not a hard-coded table.)

---

## JSON output (for CI)

```bash
node bin/i18n-lint.js --format json examples
```

```json
{
  "base": "en",
  "locales": ["ar", "en", "fr", "pl"],
  "summary": { "errors": 6, "warnings": 3, "byRule": { "icu-plural-category-mismatch": 3, "empty-value": 1, "missing-key": 1, "extra-key": 2, "placeholder-mismatch": 1, "icu-syntax-error": 1 } },
  "findings": [
    {
      "locale": "ar",
      "rule": "icu-plural-category-mismatch",
      "severity": "error",
      "key": "app.itemCount",
      "message": "\"app.itemCount\" {count, plural} in ar is missing the required cardinal categories [zero, two, few, many]. ...",
      "hint": "Provide every CLDR category your language needs (and no dead branches). See https://www.i18n-l10n.com/..."
    }
  ]
}
```

---

## Configuration

Configuration is optional. Drop an `i18nlint.config.json` next to your locales directory or in the
project root, or pass everything via CLI flags. CLI flags win over the config file.

```json
{
  "base": "en",
  "locales": "examples",
  "ignoreKeys": ["debug.*", "internal.experimentalFlag"],
  "rules": {
    "missing-key": "error",
    "extra-key": "warn",
    "empty-value": "warn",
    "placeholder-mismatch": "error",
    "icu-plural-category-mismatch": "error",
    "icu-syntax-error": "error"
  }
}
```

| Field | Type | Meaning |
|-------|------|---------|
| `base` | string | Base locale name (the `<locale>` in `<locale>.json`). Default `"en"`. |
| `locales` | string | Directory of locale files, resolved **relative to the config file**. |
| `ignoreKeys` | string[] | Key patterns to skip. `*` is a wildcard (`debug.*` matches `debug.anything`). |
| `rules` | object | Per-rule severity: `"off"`, `"warn"` or `"error"`. |

Severity semantics: `error` findings fail the build (exit 1); `warn` findings are reported but do
not fail; `off` disables the rule entirely.

---

## CLI reference

```text
i18n-lint [options] [locales-dir]

Options:
  --config <path>          Path to i18nlint.config.json (default: auto-discover).
  --base <locale>          Base locale to compare against (default: "en" or config).
  --format <pretty|json>   Output format (default: pretty).
  --no-color               Disable ANSI colours in pretty output.
  -h, --help               Show help.
  -v, --version            Show version.
```

Colour is auto-enabled on a TTY and respects the `NO_COLOR` / `FORCE_COLOR` environment variables.

### Exit codes

| Code | Meaning |
|------|---------|
| `0` | Clean, or only `warn`-severity findings. |
| `1` | At least one `error`-severity finding. |
| `2` | Usage or configuration error (bad flag, missing directory, invalid config/JSON). |

---

## Use it as a CI gate

The repo ships a ready-to-copy workflow at
[`.github/workflows/i18n-lint.yml`](.github/workflows/i18n-lint.yml):

```yaml
name: i18n-lint
on:
  push:
    branches: [main]
  pull_request:
jobs:
  i18n-lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      # Zero dependencies — nothing to install.
      - name: Check translation drift
        run: node bin/i18n-lint.js locales
```

Because an `error`-severity finding exits non-zero, the job fails and the PR is blocked. For the
full pattern — including how to comment on PRs and stage rules from `warn` to `error` — see
[GitHub Actions i18n CI gates](https://www.i18n-l10n.com/translation-workflows-cicd-pipeline-sync/github-actions-i18n-ci-gates/)
and [failing the build on untranslated keys](https://www.i18n-l10n.com/translation-workflows-cicd-pipeline-sync/github-actions-i18n-ci-gates/failing-build-on-untranslated-keys/).

---

## How it works

```
bin/i18n-lint.js      CLI: arg parsing, output, exit codes.
src/config.js         Loads + merges defaults, config file and CLI flags.
src/linter.js         Orchestration: discover locales, run every rule, collect findings.
src/flatten.js        Nested JSON -> dotted keys (and passes flat JSON through).
src/icu-parser.js     A small, focused ICU MessageFormat parser.
src/placeholders.js   Detect interpolation style + extract/compare placeholder signatures.
src/plural-categories.js  CLDR category lookup via Intl.PluralRules + diffing.
src/format.js         Pretty and JSON renderers.
src/rules-meta.js     Rule catalogue: default severities + guide-linked fix hints.
```

### About the ICU parser

`src/icu-parser.js` is a **deliberately small** recursive-descent parser. Its job is to (a) extract
every argument name, (b) collect plural/selectordinal categories per argument, and (c) surface
syntax errors — **not** to format messages. It handles:

- plain text with ICU apostrophe quoting (`'{'`, `''`),
- simple and typed arguments (`{name}`, `{count, number, ::currency/USD}`),
- `plural` / `selectordinal` with `offset:` and explicit `=N` matches,
- `select`, the `#` marker, and arbitrary nesting.

It intentionally does **not** validate `number`/`date` skeletons or evaluate messages. For the full
message-format specification and the pitfalls this parser is designed around, see the
[ICU Message Format deep dive](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/icu-message-format-deep-dive/)
and [selectordinal vs plural pitfalls](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/icu-message-format-deep-dive/icu-select-ordinal-vs-plural-pitfalls/).

---

## Tests

The full suite runs on Node's built-in test runner with zero external dependencies:

```bash
node --test
# or
npm test
```

It covers every rule (positive **and** negative cases), the ICU parser, placeholder extraction, the
CLDR category logic, config loading, and the CLI end-to-end (including exit codes).

---

## Further reading

This tool is a companion to the **i18n & l10n Pipelines** reference. If a finding sends you looking
for the "why", these guides go deep:

- [ICU Message Format deep dive](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/icu-message-format-deep-dive/) — placeholder and syntax rules.
- [Pluralization rules across languages](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/pluralization-rules-across-languages/) — why plural categories differ.
- [Handling pluralization in Arabic & Slavic languages](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/pluralization-rules-across-languages/handling-pluralization-in-arabic-and-slavic-languages/) — the six-category and four-category cases.
- [CLDR plural category mismatch debugging](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/pluralization-rules-across-languages/cldr-plural-category-mismatch-debugging/) — diagnosing the flagship rule's findings.
- [Setting up graceful fallback chains for missing strings](https://www.i18n-l10n.com/core-i18n-architecture-locale-negotiation/fallback-chain-configuration/setting-up-graceful-fallback-chains-for-missing-strings/) — what to do about `missing-key`.
- [GitHub Actions i18n CI gates](https://www.i18n-l10n.com/translation-workflows-cicd-pipeline-sync/github-actions-i18n-ci-gates/) — wiring this into CI.

---

## License

[MIT](LICENSE) © 2026 i18n-l10n.

Built as an open tool for the [i18n & l10n Pipelines](https://www.i18n-l10n.com) reference.
