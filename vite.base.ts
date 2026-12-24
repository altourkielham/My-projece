import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const server = process.env.BURAQ_SERVER || 'http://localhost:4000';

/** Writes .br/.gz next to the built scripts, so the server sends ~70% less data on slow links. */
const precompress = () => { let out = ''; return { name: 'precompress', apply: 'build' as const, configResolved(c: { root: string; build: { outDir: string } }) { out = join(c.root, c.build.outDir, 'assets'); }, closeBundle() { for (const f of readdirSync(out)) if (/\.(js|css)$/.test(f)) { const b = readFileSync(join(out, f)); writeFileSync(join(out, `${f}.br`), brotliCompressSync(b)); writeFileSync(join(out, `${f}.gz`), gzipSync(b, { level: 9 })); } } }; };

/** One place for the four apps. In production the server hosts them at /, /partner/, /driver/ and /admin/. */
export const appConfig = (port: number, base: string): UserConfig => defineConfig({
  base, publicDir: at('./packages/shared/public'), plugins: [react(), precompress()], resolve: { alias: { '@shared': at('./packages/shared/src') } },
  server: { port, host: true, proxy: { '/api': server, '/uploads': server, '/ws': { target: server.replace('http', 'ws'), ws: true } } },
  build: { target: 'es2020', cssTarget: 'chrome87', rollupOptions: { output: { manualChunks: (id) => (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler|@remix-run)\//.test(id) ? 'react' : undefined) } } },
});
