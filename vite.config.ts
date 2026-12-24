import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Served from https://aben-bel.github.io/bulls-and-cows-p2p/
  base: '/bulls-and-cows-p2p/',
  plugins: [react()],
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
