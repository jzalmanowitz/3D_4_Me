import { defineConfig } from 'vitest/config';
export default defineConfig({
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
  optimizeDeps: { exclude: ['manifold-3d'] },
  server: { proxy: { '/api': 'http://localhost:8340' } },
  test: { setupFiles: ['test/setup.ts'], include: ['test/*.test.ts'], environment: 'node' },
});
