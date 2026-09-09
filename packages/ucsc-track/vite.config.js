import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  base: '/lorax/',
  plugins: [react()],
  resolve: {
    alias: { '@lorax/core': fileURLToPath(new URL('../core/src/index.js', import.meta.url)) },
    dedupe: ['react', 'react-dom', '@deck.gl/core', '@deck.gl/react', '@luma.gl/core', '@luma.gl/engine'],
  },
  test: { environment: 'jsdom', include: ['src/**/*.test.{js,jsx}'], restoreMocks: true },
});
