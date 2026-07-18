/**
 * Rule catalogue: default severity + a one-line fix hint for each rule.
 *
 * Every hint points at the most relevant guide on i18n-l10n.com so that a
 * developer who hits the finding can go read exactly how to resolve it.
 */

const SITE = 'https://www.i18n-l10n.com';

/** Canonical guide URLs used in fix hints. */
export const GUIDES = {
  icuDeepDive: `${SITE}/core-i18n-architecture-locale-negotiation/icu-message-format-deep-dive/`,
  icuComplexPlurals: `${SITE}/core-i18n-architecture-locale-negotiation/icu-message-format-deep-dive/icu-message-format-syntax-for-complex-plurals/`,
  pluralRules: `${SITE}/core-i18n-architecture-locale-negotiation/pluralization-rules-across-languages/`,
  cldrMismatch: `${SITE}/core-i18n-architecture-locale-negotiation/pluralization-rules-across-languages/cldr-plural-category-mismatch-debugging/`,
  arabicSlavic: `${SITE}/core-i18n-architecture-locale-negotiation/pluralization-rules-across-languages/handling-pluralization-in-arabic-and-slavic-languages/`,
  failingBuild: `${SITE}/translation-workflows-cicd-pipeline-sync/github-actions-i18n-ci-gates/failing-build-on-untranslated-keys/`,
  ciGates: `${SITE}/translation-workflows-cicd-pipeline-sync/github-actions-i18n-ci-gates/`,
  fallbackChains: `${SITE}/core-i18n-architecture-locale-negotiation/fallback-chain-configuration/setting-up-graceful-fallback-chains-for-missing-strings/`,
};

/**
 * @typedef {'off'|'warn'|'error'} Severity
 * @typedef {Object} RuleMeta
 * @property {Severity} defaultSeverity
 * @property {string} summary  - short description of what the rule detects.
 * @property {string} hint     - one-line remediation hint, includes a guide URL.
 */

/** @type {Record<string, RuleMeta>} */
export const RULES = {
  'missing-key': {
    defaultSeverity: 'error',
    summary: 'Key present in the base locale but absent from a target locale.',
    hint: `Add the missing translation or wire up a fallback chain. See ${GUIDES.failingBuild}`,
  },
  'extra-key': {
    defaultSeverity: 'warn',
    summary: 'Key present in a target locale but not in the base locale.',
    hint: `Remove the stale key or add it to the base locale. See ${GUIDES.failingBuild}`,
  },
  'empty-value': {
    defaultSeverity: 'warn',
    summary: 'Key exists but its value is empty or whitespace-only.',
    hint: `Provide a real translation, or rely on a fallback string. See ${GUIDES.fallbackChains}`,
  },
  'placeholder-mismatch': {
    defaultSeverity: 'error',
    summary: 'The set of interpolation placeholders differs from the base string.',
    hint: `Match the base string's placeholders exactly. See ${GUIDES.icuDeepDive}`,
  },
  'icu-plural-category-mismatch': {
    defaultSeverity: 'error',
    summary: "The ICU plural branches don't match the locale's CLDR plural categories.",
    hint: `Provide every CLDR category your language needs (and no dead branches). See ${GUIDES.cldrMismatch}`,
  },
  'icu-syntax-error': {
    defaultSeverity: 'error',
    summary: 'The ICU message failed to parse (unbalanced braces, bad plural/select body).',
    hint: `Fix the ICU syntax. See ${GUIDES.icuDeepDive}`,
  },
};

export const RULE_NAMES = Object.keys(RULES);
