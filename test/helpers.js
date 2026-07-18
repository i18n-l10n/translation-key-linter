import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Create a throwaway directory of locale files.
 * @param {Record<string, object>} locales - map of locale name -> JSON object.
 * @param {Record<string, string>} [extraFiles] - map of filename -> raw text (e.g. config).
 * @returns {{ dir: string, cleanup: () => void }}
 */
export function makeLocaleDir(locales, extraFiles = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'i18nlint-test-'));
  for (const [name, obj] of Object.entries(locales)) {
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(obj, null, 2), 'utf8');
  }
  for (const [name, text] of Object.entries(extraFiles)) {
    writeFileSync(join(dir, name), text, 'utf8');
  }
  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

export { mkdirSync };
