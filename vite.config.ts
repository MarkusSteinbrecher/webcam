import { defineConfig } from 'vite';

// Relative base so the same build works at a domain root and under a
// sub-path such as https://<user>.github.io/webcam/. Override with
// VITE_BASE (e.g. VITE_BASE=/webcam/) if an absolute base is ever needed.
// cams.json is fetched from import.meta.env.BASE_URL, so it follows the base.
export default defineConfig({
  base: process.env.VITE_BASE ?? './',
  build: {
    target: 'es2022',
    sourcemap: true,
    // hls.js (~580 kB) is its own chunk, loaded only when an HLS camera opens.
    chunkSizeWarningLimit: 700,
  },
});
