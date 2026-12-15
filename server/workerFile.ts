// Which file a worker thread runs. From source (tsx) it is the .ts worker beside the caller; in the production
// build (scripts/build-server.mjs) it is the bundled <name>.built.mjs beside server/app.built.mjs, so plain
// `node` can start it without a TypeScript loader.
export function workerFile(name: string, callerUrl: string): URL {
  return new URL(/\.tsx?$/.test(new URL(callerUrl).pathname) ? `./${name}.ts` : `./${name}.built.mjs`, callerUrl);
}
