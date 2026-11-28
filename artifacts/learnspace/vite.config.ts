import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';
import { site } from '@workspace/site-config';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Fills the %SITE_*% placeholders in index.html from site.config.ts (default language). */
function siteHead(): Plugin {
  const lang = site.defaultLocale;
  const ga = site.googleAnalyticsId.trim();
  if (ga && !/^G-[A-Z0-9]+$/.test(ga)) throw new Error(`site.googleAnalyticsId "${ga}" is not a G-XXXX measurement ID`);
  const analytics = ga
    ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${ga}"></script>\n` +
      `    <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}` +
      `gtag('js',new Date());gtag('config','${ga}');</script>`
    : '';
  const values: Record<string, string> = {
    '%SITE_LANG%': lang,
    '%SITE_TITLE%': escapeHtml(`${site.name} — ${site.hero.title[lang]}`),
    '%SITE_DESCRIPTION%': escapeHtml(site.tagline[lang]),
    '<!--%SITE_ANALYTICS%-->': analytics,
  };
  return {
    name: 'site-head',
    transformIndexHtml: (html) => Object.entries(values).reduce((out, [k, v]) => out.split(k).join(v), html),
  };
}

const rawPort = process.env.PORT;

if (!rawPort) {
  throw new Error(
    'PORT environment variable is required but was not provided.',
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH;

if (!basePath) {
  throw new Error(
    'BASE_PATH environment variable is required but was not provided.',
  );
}

export default defineConfig({
  base: basePath,
  plugins: [
    siteHead(),
    react(),
    tailwindcss({ optimize: false }),
    runtimeErrorOverlay(),
    ...(process.env.NODE_ENV !== 'production' &&
    process.env.REPL_ID !== undefined
      ? [
          await import('@replit/vite-plugin-cartographer').then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, '..'),
            }),
          ),
          await import('@replit/vite-plugin-dev-banner').then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@assets': path.resolve(
        import.meta.dirname,
        '..',
        '..',
        'attached_assets',
      ),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      strict: true,
    },
    // Outside Replit (scripts/dev.mjs) the API runs on its own port; Replit's router does this routing itself.
    ...(process.env.API_PROXY_TARGET
      ? { proxy: { '/api': { target: process.env.API_PROXY_TARGET, changeOrigin: false } } }
      : {}),
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
