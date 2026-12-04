import { defineConfig } from 'vite';

// 模块 Worker：new Worker(new URL('./workers/...', import.meta.url), { type: 'module' })
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
});
