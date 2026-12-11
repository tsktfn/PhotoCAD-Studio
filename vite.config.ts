import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Front end on :5173 in dev; /api is proxied to the stdlib Python API on :8787.
// `npm run build` writes dist/, which the same Python service also serves (one-port mode).
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
        // API not running: answer 503 so the UI falls back to local replay, without a proxy stack trace per poll
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (res && 'writeHead' in res && !res.headersSent) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'api_offline', message: 'start backend/server.py on 127.0.0.1:8787' }));
            }
          });
        },
      },
    },
  },
  preview: { host: '127.0.0.1', port: 4173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          pdfjs: ['pdfjs-dist'],
          react: ['react', 'react-dom'],
        },
      },
    },
  },
});
