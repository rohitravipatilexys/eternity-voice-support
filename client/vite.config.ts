import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * In development Vite serves the UI on 5173 and proxies anything the server
 * owns back to 8090, so the browser sees one origin and the session cookie
 * works exactly as it will in production.
 *
 * `npm run build` emits client/dist, which server/index.ts then serves itself
 * — one port, no proxy, no CORS.
 */
const API_TARGET = process.env.VITE_API_TARGET || 'http://localhost:8090';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: false },
      '/plivo': { target: API_TARGET, changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
});
