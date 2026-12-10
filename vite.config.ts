import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// BASE_PATH is set by the GitHub Pages workflow (e.g. "/chartdesk/"); the desktop app uses "/".
export default defineConfig({
  plugins: [react()],
  base: process.env.BASE_PATH || '/',
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
});
