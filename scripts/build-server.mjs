// Builds the production server so `npm start` runs plain `node` instead of the tsx dev toolchain
// (the dev toolchain transpiles every file at run time and held about 190 MB more; docs/MEMORY.md).
// Output sits in server/ (git-ignored) so every server/*.ts file that finds a neighbour through
// import.meta.url (JSON data, .mjs workers, ../vendor) still finds it. Packages in node_modules stay
// external: native modules (pg, canvas, onnxruntime-node) load exactly as before.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const common = {
  bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external',
  sourcemap: 'linked', legalComments: 'none', logLevel: 'warning', outdir: 'server', outExtension: { '.js': '.mjs' },
  // Browser-only imports reached through shared components: nothing server-side reads them.
  loader: { '.css': 'empty', '.svg': 'empty', '.png': 'empty', '.jpg': 'empty', '.woff2': 'empty' },
};

/** Builds the server and its two TypeScript workers. With write: false nothing is written (used by the gate). */
export async function buildServer({ write = true } = {}) {
  // Code splitting keeps a dynamic import() lazy: without it the bundler would hoist that module's package
  // imports (for example the icon set behind /review) to start-up. Lazy chunks go to server/built-chunks/.
  const app = await build({ ...common, write, entryPoints: { 'app.built': 'server.ts' }, splitting: true, chunkNames: 'built-chunks/[name]-[hash]' });
  const workers = await build({ ...common, write, entryPoints: { 'leakageWorker.built': 'server/leakageWorker.ts', 'lookbackLabWorker.built': 'server/lookbackLabWorker.ts' } });
  return { app, workers };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await buildServer();
  console.log('server build: server/app.built.mjs, server/leakageWorker.built.mjs, server/lookbackLabWorker.built.mjs, server/built-chunks/');
}
