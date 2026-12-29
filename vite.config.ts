import {createHash} from 'node:crypto';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {execSync} from 'child_process';
import {aiAgentsMenuOn, uiSettings} from './server/uiSettings';

// Short commit of the code in this build, shown in the page footer so a tester can name the exact version.
function buildCommit(): string {
  const fromHost = process.env.RENDER_GIT_COMMIT || process.env.RAILWAY_GIT_COMMIT_SHA || process.env.BUILD_COMMIT;
  if (fromHost) return fromHost.slice(0, 8);
  try { return execSync('git rev-parse --short=8 HEAD', {stdio: ['ignore', 'pipe', 'ignore']}).toString().trim() || 'dev'; } catch { return 'dev'; }
}

export default defineConfig(() => {
  return {
    // Starting value of the AI agents menu switch, by the same rule the server uses (server/uiSettings.ts),
    // so the menu never flickers while the live setting is read.
    define: {__BUILD_COMMIT__: JSON.stringify(buildCommit()), __CT_AGENTS_MENU_DEFAULT__: JSON.stringify(aiAgentsMenuOn(process.env) ? 'on' : 'off'), __CT_DATA_MODE_DEFAULT__: JSON.stringify(uiSettings(process.env).data_mode)},
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'field-capture-static-shell',
        apply: 'build',
        generateBundle(_options, bundle) {
          const assets = Object.keys(bundle).filter(p => /^assets\/[A-Za-z0-9_.-]+\.(?:js|css|woff2?)$/.test(p)).map(p => '/' + p);
          this.emitFile({ type: 'asset', fileName: 'field-assets.json', source: JSON.stringify(assets) });
        },
        closeBundle() {
          const distDir = path.resolve(__dirname, 'dist');
          const manifestPath = path.resolve(distDir, 'field-assets.json');
          // Rolldown can list bundle chunk names that never land on disk (CSS-entry stubs).
          // The field shell precaches every manifest entry and fails wholesale on one missing
          // file, so the shipped manifest must only name files that actually shipped.
          const shipped = (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as string[]).filter((asset) => fs.existsSync(path.join(distDir, asset)));
          const manifest = JSON.stringify(shipped);
          fs.writeFileSync(manifestPath, manifest);
          const id = createHash('sha256').update(manifest).update(fs.readFileSync(path.resolve(distDir, 'index.html'))).update(fs.readFileSync(path.resolve(__dirname, 'public/field-sw.js'))).digest('hex').slice(0, 16);
          const file = path.resolve(distDir, 'field-sw.js');
          fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('__FIELD_BUILD_ID__', id));
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string): string | undefined {
            if (id.includes('/node_modules/react/') || id.includes('/node_modules/react-dom/')) return 'react-vendor';
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // Explicit development-preview hosts; never disable host checks globally.
      allowedHosts: (process.env.CLAIMTRACE_DEV_HOSTS || '').split(',').map(host => host.trim()).filter(Boolean),
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
