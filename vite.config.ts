import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the build works from any folder: GitHub Pages serves it under /chuffed/.
  base: './',
  server: { port: 5173, strictPort: true },
  // Three.js alone is ~800 kB minified; split chunks later if load time matters.
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1500 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
