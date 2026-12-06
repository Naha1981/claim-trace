/** Detach command data, including before the first await. Structured cloning
 * alone is not an ownership boundary for SharedArrayBuffer-backed data.
 * This is not schema validation, authorisation or a command transaction.
 */
export function cloneCommandData<T>(value: T): T {
  const copy = structuredClone(value);
  const seen = new WeakSet<object>();
  const inspect = (node: unknown): void => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node instanceof SharedArrayBuffer || (ArrayBuffer.isView(node) && node.buffer instanceof SharedArrayBuffer) || (node instanceof WebAssembly.Memory && node.buffer instanceof SharedArrayBuffer)) {
      throw Error('STORE_SHARED_MEMORY_NOT_SUPPORTED: command data must not share mutable memory');
    }
    // Binary originals can be megabytes; do not walk every byte as a property.
    if (ArrayBuffer.isView(node) || node instanceof ArrayBuffer) return;
    if (node instanceof Map) { for (const [key, item] of node) { inspect(key); inspect(item); } }
    else if (node instanceof Set) { for (const item of node) inspect(item); }
    else if (node instanceof Date || node instanceof RegExp) return;
    else if (Array.isArray(node) || Object.getPrototypeOf(node) === Object.prototype || Object.getPrototypeOf(node) === null) {
      for (const item of Object.values(node)) inspect(item);
    } else {
      // Native host objects can hide mutable/shared state in non-enumerable slots
      // (for example Error.cause). Do not assume enumeration proves ownership.
      throw Error('STORE_DATA_TYPE_NOT_SUPPORTED: command data requires supported data-only values');
    }
  };
  inspect(copy);
  return copy;
}
