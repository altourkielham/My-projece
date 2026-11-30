import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const shared = fileURLToPath(new URL('./packages/shared/src', import.meta.url));
const sharedPublic = fileURLToPath(new URL('./packages/shared/public', import.meta.url));

/** Shared Vite settings. Each app passes its dev port. Fixed asset names keep preview publishing simple. */
export const appConfig = (port: number): UserConfig => defineConfig({
  base: process.env.VITE_ROUTER === 'memory' ? './' : '/', // relative base only for sandboxed previews
  publicDir: sharedPublic,
  plugins: [react()],
  resolve: { alias: { '@shared': shared } },
  server: { port, host: true },
  preview: { port },
  build: { rollupOptions: { output: { entryFileNames: 'assets/app.js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]', inlineDynamicImports: true } } },
});
