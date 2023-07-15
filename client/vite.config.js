import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server proxies the API and tenant-file routes to the Express backend so
// the SPA and API share an origin (cookies just work). Build output goes to
// client/dist, which the Express server serves in production.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:5050',
      '/clinic_logo': 'http://127.0.0.1:5050',
      '/clinic_signature': 'http://127.0.0.1:5050',
      '/healthz': 'http://127.0.0.1:5050',
    },
  },
  build: { outDir: 'dist', sourcemap: false },
});
