import fs from 'node:fs';
import { defineConfig } from 'vitest/config';
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
export default defineConfig({
  // The server reads version.txt to tell open tabs that a newer page is ready.
  plugins: [{ name: 'version', apply: 'build', generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.txt', source: version }); } }],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['manifold-3d'] },
  server: { proxy: { '/api': 'http://localhost:8340' } },
  test: { setupFiles: ['test/setup.ts'], include: ['test/*.test.ts'], environment: 'node' },
});
