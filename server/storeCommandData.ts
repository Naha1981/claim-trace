/** Detach command data, including before the first await. Structured cloning
 * alone is not an ownership boundary for SharedArrayBuffer-backed data.
 * This is not schema validation, authorisation or a command transaction.
 */
export function cloneCommandData<T>(value: T): T {
  if (Buffer.isBuffer(value)) return Buffer.from(structuredClone(value) as unknown as Uint8Array) as T;
  const copy = structuredClone(value);
  // structuredClone downgrades Buffer to Uint8Array; restore Buffer-ness node
  // by node (bytes stay independently owned) so binary payloads keep their type.
  const repaired = new WeakSet<object>();
  const repairBuffers = (orig: unknown, cloned: unknown): void => {
    if (!orig || typeof orig !== 'object' || repaired.has(orig)) return;
    repaired.add(orig);
    if (Buffer.isBuffer(orig)) return;
    if (ArrayBuffer.isView(orig) || orig instanceof ArrayBuffer) return;
    if (Array.isArray(orig) && Array.isArray(cloned)) { orig.forEach((v, i) => repairBuffers(v, cloned[i])); return; }
    if (orig instanceof Map && cloned instanceof Map) { for (const [k, v] of orig) repairBuffers(v, cloned.get(k)); return; }
    if (orig instanceof Set && cloned instanceof Set) { return; }
    if (orig instanceof Date || orig instanceof RegExp) return;
    const proto = Object.getPrototypeOf(orig);
    if (cloned && typeof cloned === 'object' && (proto === Object.prototype || proto === null)) {
      const o = orig as Record<string, unknown>; const c = cloned as Record<string, unknown>;
      for (const k of Object.keys(o)) {
        if (Buffer.isBuffer(o[k]) && c[k] instanceof Uint8Array) c[k] = Buffer.from(c[k] as Uint8Array);
        else repairBuffers(o[k], c[k]);
      }
    }
  };
  repairBuffers(value, copy);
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
