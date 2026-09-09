import { defineConfig } from 'vite';

// UCSC loads a plain external script, independent of its existing JavaScript bundle.
export default defineConfig({
  // Some UCSC pages inherit a legacy document encoding for classic scripts.
  esbuild: { charset: 'ascii' },
  build: {
    emptyOutDir: false,
    lib: { entry: 'src/bridge-entry.js', name: 'LoraxUcscBootstrap', formats: ['iife'], fileName: () => 'ucsc-bridge.js' },
  },
});
