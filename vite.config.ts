import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const root = import.meta.dirname;

/** Gets the first beacons and map images on their way before the main code has downloaded. */
function headStart(env: Record<string, string>): Plugin {
  const preconnect: { href: string; crossorigin?: true }[] = [];
  // Data requests use CORS and images don't, and browsers keep separate connections for each.
  if (env.VITE_SUPABASE_URL?.trim()) preconnect.push({ href: new URL(env.VITE_SUPABASE_URL.trim()).origin, crossorigin: true });
  if (env.VITE_CARTO_KEY?.trim()) preconnect.push({ href: 'https://basemaps.cartocdn.com' });
  else if (env.VITE_MAPTILER_KEY?.trim()) preconnect.push({ href: 'https://api.maptiler.com' });
  return {
    name: 'head-start',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        const early = Object.values(bundle ?? {}).find((f) => f.type === 'chunk' && f.name === 'early');
        if (!early) throw new Error('No "early" chunk was built');
        return [
          ...preconnect.map((attrs) => ({ tag: 'link', attrs: { rel: 'preconnect', ...attrs } })),
          // The main code imports this too; browsers run a module once, whoever asks first.
          { tag: 'script', attrs: { type: 'module', async: true, crossorigin: true, src: `/${early.fileName}` } },
        ].map((tag) => ({ ...tag, injectTo: 'head-prepend' as const }));
      },
    },
  };
}

/**
 * Lets the build leave out the Leaflet classes nothing uses (video overlays, GeoJSON, layer
 * controls…), by marking each class definition as having no effect of its own.
 */
function trimLeaflet(): Plugin {
  return {
    name: 'trim-leaflet',
    apply: 'build',
    transform(code, id) {
      if (!id.endsWith('leaflet-src.esm.js')) return null;
      return { code: code.replace(/^(\s*var \w+ = )(\w+\.extend\()/gm, '$1/*#__PURE__*/ $2'), map: null };
    },
  };
}

/**
 * Icons draw themselves in one step. The library's own way reads its settings from several places the
 * app doesn't use, which costs over 1 KB of the first download.
 */
function plainIcons(): Plugin {
  return {
    name: 'plain-icons',
    apply: 'build',
    transform(_code, id) {
      if (!/lucide-react\/dist\/esm\/createLucideIcon\.m?js$/.test(id)) return null;
      return {
        code: `import { createElement } from 'react';
const base = { xmlns: 'http://www.w3.org/2000/svg', width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
export default (icon) => (props) => createElement('svg', { ...base, ...props }, icon.node.map(([tag, attrs]) => createElement(tag, attrs)));`,
        map: null,
      };
    },
  };
}

/** Publishes service-worker.js as /sw.js, with the list of files this build is made of. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const files = Object.values(bundle).filter((f) => /^assets\/(.*\.(js|css)|readex-latin.*\.woff2)$/.test(f.fileName));
        const optional = files.filter((f) => f.type === 'chunk' && /^(sentry|auth)$/.test(f.name));
        const paths = (list: typeof files) => JSON.stringify(list.map((f) => `/${f.fileName}`).sort());
        const template = readFileSync(resolve(root, 'service-worker.js'), 'utf8');
        const page = bundle['index.html'];
        if (page?.type !== 'asset') throw new Error('index.html must be built before the service worker');
        const version = createHash('sha256').update(template).update(page.source).update(paths(files)).digest('hex').slice(0, 12);
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: template
            .replace("'__VERSION__'", JSON.stringify(version))
            .replace("['__FILES__']", paths(files.filter((f) => !optional.includes(f))))
            .replace("['__OPTIONAL__']", paths(optional)),
        });
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    trimLeaflet(),
    plainIcons(),
    headStart(loadEnv(mode, root, 'VITE_')),
    serviceWorker(),
    // Uploads source maps to Sentry, so crash reports show real file names and lines, then deletes
    // them so they aren't published (Vercel won't serve .map files anyway). Only on builds that
    // have SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT set (Vercel); others skip it. Keep last.
    process.env.SENTRY_AUTH_TOKEN
      ? sentryVitePlugin({
          sourcemaps: { filesToDeleteAfterUpload: ['dist/**/*.map'] },
          telemetry: false,
        })
      : [],
  ],
  resolve: {
    // Leaflet's default build can't have unused parts removed; this one can (see trimLeaflet).
    alias: [{ find: /^leaflet$/, replacement: 'leaflet/dist/leaflet-src.esm.js' }],
  },
  build: {
    // Slower to build than the default, but a few KB smaller.
    minify: 'terser',
    // Leaflet's stylesheet would otherwise carry images for controls the app doesn't have.
    assetsInlineLimit: 0,
    // Generated for the upload above, without the comment that points browsers at them.
    sourcemap: 'hidden',
    rollupOptions: {
      input: { index: resolve(root, 'index.html'), early: resolve(root, 'src/early.ts') },
      output: {
        // Otherwise the icon library's index brings every icon the app uses into the first download.
        onlyExplicitManualChunks: true,
        manualChunks: (id) => {
          // What the first screen is built on. It changes rarely, so it stays cached across deploys.
          if (/commonjsHelpers|node_modules\/(react|react-dom|scheduler|leaflet|react-leaflet|@react-leaflet)\//.test(id)) return 'vendor';
          // Small things several sheets share: together, because each extra file has a cost.
          // (Nothing here may import data code, or `early` would have to wait for it.)
          if (/src\/(components\/(BottomSheet|ui)|hooks\/(useEvent|useSwipeAway)|lib\/sheet)\./.test(id)) return 'shared';
          if (/lucide-react\/(?!.*\/icons\/)|lucide-react\/.*\/(badge-check|chevron-left|chevron-right|map-pin|navigation|repeat|triangle-alert|users|x)\./.test(id)) return 'shared';
          // Named so that the service worker can tell them apart.
          if (/node_modules\/@supabase\/auth-js\//.test(id)) return 'auth';
          return undefined;
        },
      },
    },
  },
}));
