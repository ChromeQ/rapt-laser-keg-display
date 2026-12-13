// Bundles the service for its container (Dockerfile): src/main.ts, and
// scripts/draw.ts for checking a keg state draws, each into one file in dist/,
// with the shared code from the web app, spectra6 and app/scripts inside. Only
// sharp and @napi-rs/canvas stay packages, as they're native; the container
// installs just those (pnpm deploy --prod).
//
// Usage (from app/): pnpm --dir voice-service bundle
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  entryPoints: { main: 'src/main.ts', draw: 'scripts/draw.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node26',
  external: ['sharp', '@napi-rs/canvas'],
  // For stack traces in the log (node --enable-source-maps)
  sourcemap: 'linked',
  legalComments: 'none',
  logLevel: 'info',
});
