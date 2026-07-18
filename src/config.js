import { readFileSync, existsSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { RULES, RULE_NAMES } from './rules-meta.js';

const CONFIG_FILENAME = 'i18nlint.config.json';
const VALID_SEVERITIES = new Set(['off', 'warn', 'error']);

/**
 * @typedef {Object} ResolvedConfig
 * @property {string} base            - base locale name (e.g. "en").
 * @property {string} localesDir      - directory containing locale files.
 * @property {string[]} ignoreKeys    - glob-ish key patterns to skip (supports `*`).
 * @property {Record<string, 'off'|'warn'|'error'>} rules - resolved per-rule severity.
 * @property {string|null} configPath - the config file that was loaded, if any.
 */

/** Build the default severity map from the rule catalogue. */
function defaultRules() {
  const out = {};
  for (const name of RULE_NAMES) out[name] = RULES[name].defaultSeverity;
  return out;
}

/**
 * Load and merge configuration from (in increasing precedence):
 *   1. built-in defaults,
 *   2. an `i18nlint.config.json` file (explicit path, or discovered next to the
 *      locales dir / in the cwd),
 *   3. CLI overrides.
 *
 * @param {Object} [cli]
 * @param {string} [cli.configPath]  - explicit `--config` path.
 * @param {string} [cli.base]        - `--base` override.
 * @param {string} [cli.localesDir]  - positional locales dir argument.
 * @returns {ResolvedConfig}
 * @throws {Error} on unreadable/invalid config or bad severity values.
 */
export function loadConfig(cli = {}) {
  const config = {
    base: 'en',
    localesDir: null,
    ignoreKeys: [],
    rules: defaultRules(),
    configPath: null,
  };

  const configPath = resolveConfigPath(cli);
  if (configPath) {
    const raw = readConfigFile(configPath);
    config.configPath = configPath;
    if (typeof raw.base === 'string') config.base = raw.base;
    if (typeof raw.locales === 'string') config.localesDir = resolveLocalesDir(raw.locales, configPath);
    if (Array.isArray(raw.ignoreKeys)) config.ignoreKeys = raw.ignoreKeys.map(String);
    if (raw.rules && typeof raw.rules === 'object') mergeRules(config.rules, raw.rules, configPath);
  }

  // CLI overrides win.
  if (cli.base) config.base = cli.base;
  if (cli.localesDir) config.localesDir = resolve(cli.localesDir);

  if (!config.localesDir) {
    throw new Error(
      'No locales directory given. Pass one as an argument (e.g. `i18n-lint examples`) ' +
        'or set "locales" in i18nlint.config.json.',
    );
  }
  if (!existsSync(config.localesDir) || !statSync(config.localesDir).isDirectory()) {
    throw new Error(`Locales directory not found: ${config.localesDir}`);
  }

  return config;
}

/** Compile the ignoreKeys patterns into a single matcher. */
export function compileIgnore(patterns) {
  if (!patterns || patterns.length === 0) return () => false;
  const regexes = patterns.map((p) => {
    const escaped = String(p)
      .replace(/[.+^${}()|[\]\\]/g, '\\$&') // escape regex metachars...
      .replace(/\*/g, '.*'); // ...except `*`, which becomes a wildcard.
    return new RegExp(`^${escaped}$`);
  });
  return (key) => regexes.some((re) => re.test(key));
}

function resolveConfigPath(cli) {
  if (cli.configPath) {
    const p = resolve(cli.configPath);
    if (!existsSync(p)) throw new Error(`Config file not found: ${p}`);
    return p;
  }
  // Auto-discover: next to the locales dir, then in the cwd.
  const candidates = [];
  if (cli.localesDir) candidates.push(join(resolve(cli.localesDir), CONFIG_FILENAME));
  candidates.push(resolve(CONFIG_FILENAME));
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

function readConfigFile(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    throw new Error(`Could not read config file ${path}: ${err.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid JSON in config file ${path}: ${err.message}`);
  }
}

function resolveLocalesDir(locales, configPath) {
  // Resolve the config's `locales` relative to the config file's directory.
  const base = resolve(configPath, '..');
  return resolve(base, locales);
}

function mergeRules(target, incoming, configPath) {
  for (const [name, severity] of Object.entries(incoming)) {
    if (!RULE_NAMES.includes(name)) {
      throw new Error(`Unknown rule "${name}" in ${configPath}. Valid rules: ${RULE_NAMES.join(', ')}`);
    }
    if (!VALID_SEVERITIES.has(severity)) {
      throw new Error(`Invalid severity "${severity}" for rule "${name}" in ${configPath}. Use off|warn|error.`);
    }
    target[name] = severity;
  }
}
