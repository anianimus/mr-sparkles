import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { SIM_ROUTE } from './src/platform/simRoute';

/**
 * Writes the files of src/page/ into index.html where it says %src/page/<file>%. They live apart so
 * that each is small to read, and inline so that the start screen paints before any request.
 */
function pageFilesInHtml(): Plugin {
  return {
    name: 'page-files',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replace(/%(src\/page\/[\w.]+)%/g, (_, f) => readFileSync(new URL(f, import.meta.url), 'utf8')),
    },
    handleHotUpdate({ file, server }) {
      if (file.includes('/src/page/')) server.ws.send({ type: 'full-reload' });
    },
  };
}

/**
 * The boot script in src/page/boot.js runs before any JavaScript file has loaded, so what it needs is
 * written into it here:
 * - %WL_TILES%: the tile URL, read from src/data/tileUrl.ts (the one place it lives), so the first
 *   tile download starts at once;
 * - %WL_WORKER%: the built MapLibre worker. MapLibre asks for it only once the app bundle has run;
 *   fetched at boot, it downloads alongside the bundle instead, and the worker then loads from the
 *   HTTP cache. Empty in dev.
 */
function bootValuesInHtml(): Plugin {
  const src = readFileSync(new URL('./src/data/tileUrl.ts', import.meta.url), 'utf8');
  const tiles = /export const DEFAULT_TILES = '([^']+)'/.exec(src)?.[1];
  if (!tiles) throw new Error('DEFAULT_TILES not found in src/data/tileUrl.ts');
  const demo = JSON.stringify({ lon: SIM_ROUTE[0], lat: SIM_ROUTE[1] });
  let base = '/';
  return {
    name: 'boot-values',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      // After the bundle is written, so the worker's hashed file name is known.
      order: 'post',
      handler(html, ctx) {
        const worker = Object.keys(ctx.bundle ?? {}).find((f) => /maplibre-gl-worker[^/]*\.m?js$/.test(f));
        if (ctx.bundle && !worker) throw new Error('MapLibre worker not found in the bundle');
        return html.replace('%WL_TILES%', tiles).replace('%WL_DEMO%', demo).replace('%WL_WORKER%', worker ? base + worker : '');
      },
    },
  };
}

// BASE_PATH is "/<repository name>/" on GitHub Pages, "/" everywhere else.
export default defineConfig(({ mode }) => ({
  base: process.env.BASE_PATH || '/',
  plugins: [pageFilesInHtml(), bootValuesInHtml()],
  build: {
    // MapLibre is most of the app (~340 KB gzipped); one chunk loads in one round trip.
    chunkSizeWarningLimit: 1300,
    target: 'es2022',
    // The website is a page beside the app, and the iPhone app (`--mode ios`) leaves it out (ADR 0036).
    rolldownOptions: { input: mode === 'ios' ? ['index.html'] : ['index.html', 'landing-page/index.html'] },
  },
  // .context/ holds design prototypes; edits there must not reload the app.
  server: { host: true, watch: { ignored: ['**/.context/**', '**/.malini/**'] } },
  preview: { host: true },
}));
