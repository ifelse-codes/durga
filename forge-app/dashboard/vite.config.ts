/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

// The repo root holds `contracts/`, which the app imports read-only.
const repoRoot = resolve(here, '../..');

export default defineConfig(({ mode }) => ({
  base: './',
  root: here,
  plugins: [react()],
  build: {
    outDir: 'build',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(here, 'index.html'),
      },
    },
  },
  server: {
    port: 5199,
    fs: { allow: ['.', repoRoot] },
  },
  resolve: {
    alias: mode === 'fake' ? { '@forge/bridge': resolve(here, 'dev/bridge.ts') } : undefined,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
