#!/usr/bin/env node
/**
 * translation-key-linter CLI.
 *
 * Usage:
 *   node bin/i18n-lint.js [options] [locales-dir]
 *
 * Options:
 *   --config <path>        Path to an i18nlint.config.json (default: auto-discover).
 *   --base <locale>        Base locale name to compare against (default: "en" or config).
 *   --format <pretty|json> Output format (default: pretty).
 *   --no-color             Disable ANSI colours in pretty output.
 *   -h, --help             Show help.
 *   -v, --version          Show version.
 *
 * Exit codes:
 *   0  clean, or only warnings.
 *   1  at least one error-severity finding.
 *   2  bad usage / configuration error.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { lint } from '../src/linter.js';
import { formatPretty, formatJson, colorEnabled } from '../src/format.js';

const EXIT_OK = 0;
const EXIT_FINDINGS = 1;
const EXIT_USAGE = 2;

function printHelp() {
  process.stdout.write(
    `translation-key-linter — detect translation drift across locale files.

Usage:
  i18n-lint [options] [locales-dir]

Options:
  --config <path>          Path to i18nlint.config.json (default: auto-discover).
  --base <locale>          Base locale to compare against (default: "en" or config).
  --format <pretty|json>   Output format (default: pretty).
  --no-color               Disable ANSI colours in pretty output.
  -h, --help               Show this help.
  -v, --version            Show version.

Examples:
  i18n-lint examples
  i18n-lint --base en --format json ./locales
  i18n-lint --config i18nlint.config.json

Exit codes:
  0  clean (or warnings only)   1  error-severity findings   2  usage/config error
`,
  );
}

function getVersion() {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const pkg = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * Parse argv into structured options.
 * @param {string[]} argv
 * @returns {{ options: object, error?: string, help?: boolean, version?: boolean }}
 */
export function parseArgs(argv) {
  const options = { format: 'pretty', color: undefined };
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        return { help: true, options };
      case '-v':
      case '--version':
        return { version: true, options };
      case '--config':
        options.configPath = argv[++i];
        if (options.configPath === undefined) return { error: '--config requires a path', options };
        break;
      case '--base':
        options.base = argv[++i];
        if (options.base === undefined) return { error: '--base requires a locale', options };
        break;
      case '--format':
        options.format = argv[++i];
        if (options.format === undefined) return { error: '--format requires a value', options };
        if (options.format !== 'pretty' && options.format !== 'json') {
          return { error: `--format must be "pretty" or "json" (got "${options.format}")`, options };
        }
        break;
      case '--no-color':
        options.color = false;
        break;
      case '--color':
        options.color = true;
        break;
      default: {
        if (arg.startsWith('--format=')) {
          options.format = arg.slice('--format='.length);
          if (options.format !== 'pretty' && options.format !== 'json') {
            return { error: `--format must be "pretty" or "json" (got "${options.format}")`, options };
          }
        } else if (arg.startsWith('--base=')) {
          options.base = arg.slice('--base='.length);
        } else if (arg.startsWith('--config=')) {
          options.configPath = arg.slice('--config='.length);
        } else if (arg.startsWith('-')) {
          return { error: `Unknown option: ${arg}`, options };
        } else if (options.localesDir === undefined) {
          options.localesDir = arg;
        } else {
          return { error: `Unexpected extra argument: ${arg}`, options };
        }
      }
    }
    i++;
  }
  return { options };
}

function main() {
  const parsed = parseArgs(process.argv.slice(2));

  if (parsed.help) {
    printHelp();
    process.exit(EXIT_OK);
  }
  if (parsed.version) {
    process.stdout.write(`${getVersion()}\n`);
    process.exit(EXIT_OK);
  }
  if (parsed.error) {
    process.stderr.write(`Error: ${parsed.error}\n\nRun \`i18n-lint --help\` for usage.\n`);
    process.exit(EXIT_USAGE);
  }

  const { options } = parsed;
  let config;
  let result;
  try {
    config = loadConfig({
      configPath: options.configPath,
      base: options.base,
      localesDir: options.localesDir,
    });
    result = lint(config);
  } catch (err) {
    process.stderr.write(`Error: ${err.message}\n`);
    process.exit(EXIT_USAGE);
  }

  if (options.format === 'json') {
    process.stdout.write(formatJson(result) + '\n');
  } else {
    const useColor = options.color ?? colorEnabled(process.stdout);
    process.stdout.write(formatPretty(result, { color: useColor }) + '\n');
  }

  process.exit(result.summary.errors > 0 ? EXIT_FINDINGS : EXIT_OK);
}

// Only run when invoked directly (not when imported by tests).
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
