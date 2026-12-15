import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The browser talks to Vite (5173); Vite forwards /api calls to Express (5000).
// Same origin means the login cookie works without extra CORS settings.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:5000' } },
});
