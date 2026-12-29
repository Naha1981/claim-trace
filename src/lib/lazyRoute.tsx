import React from 'react';

/**
 * Lazy-load a named page export.
 *
 * Guarded on purpose: if a deploy serves a stale or mixed chunk set (old shell
 * still in a tab or in the field-capture service-worker cache), the dynamic
 * import can resolve without the expected export — or not resolve at all. The
 * unguarded `m[name]` then throws "Cannot read properties of undefined
 * (reading '<name>')" and the workspace dies on the recovery screen. Instead,
 * a missing export is reported as a chunk-load failure, which the error
 * boundary recognises (see lib/chunkReload) and recovers from by reloading
 * the fresh shell, bounded so it can never loop.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const lazyNamed = <M extends Record<K, React.ComponentType<any>>, K extends keyof M>(
  load: () => Promise<M>,
  name: K,
) =>
  React.lazy(() =>
    load().then((m) => {
      const comp = (m as M | null | undefined)?.[name];
      if (comp === undefined || comp === null) {
        throw new Error(`Failed to fetch dynamically imported module: ${String(name)}`);
      }
      return { default: comp };
    }),
  );
