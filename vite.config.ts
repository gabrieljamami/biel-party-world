import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [preact()],
  // online play refuses guests running another build (src/net/protocol.ts)
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  // generated reports must not trigger dev-server page reloads
  server: { watch: { ignored: ['**/coverage/**', '**/sim-report.json', '**/.playwright-mcp/**'] } },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        assets: resolve(import.meta.dirname, 'debug/assets.html'),
        sandbox: resolve(import.meta.dirname, 'debug/sandbox.html'),
        board: resolve(import.meta.dirname, 'debug/board.html'),
        people: resolve(import.meta.dirname, 'debug/people.html'),
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/board/**', 'src/core/rng.ts'],
      thresholds: { lines: 90, branches: 85, functions: 90 },
    },
  },
});
