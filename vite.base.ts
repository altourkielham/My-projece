import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const server = process.env.BURAQ_SERVER || 'http://localhost:4000';

/** One place for the four apps. In production the server hosts them at /, /partner/, /driver/ and /admin/. */
export const appConfig = (port: number, base: string): UserConfig => defineConfig({
  base, publicDir: at('./packages/shared/public'), plugins: [react()], resolve: { alias: { '@shared': at('./packages/shared/src') } },
  server: { port, host: true, proxy: { '/api': server, '/uploads': server, '/ws': { target: server.replace('http', 'ws'), ws: true } } },
  build: { target: 'es2020', cssTarget: 'chrome87', rollupOptions: { output: { manualChunks: (id) => (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler|@remix-run)\//.test(id) ? 'react' : undefined) } } },
});
