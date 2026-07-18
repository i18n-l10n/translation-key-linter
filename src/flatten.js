/**
 * Flatten a (possibly nested) locale object into a Map of dotted keys -> leaf value.
 *
 * Both nested JSON (`{"a":{"b":"x"}}`) and already-flat JSON (`{"a.b":"x"}`) are
 * supported. Arrays are flattened using their numeric index as a path segment
 * (`{"items":["a","b"]}` -> `items.0`, `items.1`), which mirrors how most i18n
 * runtimes address array-valued messages.
 *
 * Leaf values are returned verbatim (strings, numbers, booleans, null). Callers
 * that only care about message strings can coerce as needed.
 *
 * @param {unknown} obj - the parsed JSON value.
 * @param {string} [prefix] - internal accumulator for the current dotted path.
 * @param {Map<string, unknown>} [out] - internal accumulator.
 * @returns {Map<string, unknown>} map of dotted key -> leaf value.
 */
export function flatten(obj, prefix = '', out = new Map()) {
  if (obj === null || typeof obj !== 'object') {
    // A bare scalar at the root has no key; ignore it (callers pass objects).
    if (prefix !== '') out.set(prefix, obj);
    return out;
  }

  if (Array.isArray(obj)) {
    obj.forEach((value, index) => {
      const key = prefix === '' ? String(index) : `${prefix}.${index}`;
      flatten(value, key, out);
    });
    return out;
  }

  for (const [rawKey, value] of Object.entries(obj)) {
    const key = prefix === '' ? rawKey : `${prefix}.${rawKey}`;
    if (value !== null && typeof value === 'object') {
      flatten(value, key, out);
    } else {
      out.set(key, value);
    }
  }
  return out;
}
