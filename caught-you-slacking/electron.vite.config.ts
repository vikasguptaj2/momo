import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['MAIN_VITE_SUPABASE_']);
  const key = env.MAIN_VITE_SUPABASE_PUBLISHABLE_KEY ?? '';
  if (key && !/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key)) {
    throw new Error('Only Supabase publishable keys are allowed in desktop builds.');
  }
  return {
  main: {
    define: {
      __CYS_SUPABASE_URL__: JSON.stringify(env.MAIN_VITE_SUPABASE_URL ?? ''),
      __CYS_SUPABASE_KEY__: JSON.stringify(key)
    },
    envPrefix: ['MAIN_VITE_'],
    build: {
      // Avoid opening hundreds of small modules during Windows startup.
      // better-sqlite3 stays external so Electron loads its native binding.
      externalizeDeps: { exclude: ['zod', 'drizzle-orm'] },
      rollupOptions: { input: { index: resolve('src/main/index.ts') } }
    }
  },
  preload: {
    // The sandboxed preload must remain a single CommonJS bundle.
    envPrefix: ['PRELOAD_VITE_'],
    build: { externalizeDeps: false, rollupOptions: { input: { index: resolve('src/preload/index.ts') } } }
  },
  renderer: {
    root: resolve('src/renderer'),
    envPrefix: ['VITE_'],
    plugins: [react({})],
    resolve: { alias: { '@': resolve('src/renderer') } },
    build: { minify: 'esbuild', rollupOptions: { input: { index: resolve('src/renderer/index.html'), companion: resolve('src/renderer/companion.html') } } }
  }
  };
});
