import fs from 'node:fs';
import { defineConfig } from 'vitest/config';
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
  optimizeDeps: { exclude: ['manifold-3d'] },
  server: { proxy: { '/api': 'http://localhost:8340' } },
  test: { setupFiles: ['test/setup.ts'], include: ['test/*.test.ts'], environment: 'node' },
});
