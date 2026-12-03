import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import barcodeHandler from './api/barcode.js';

export default defineConfig({
  server: {
    host: true,
    port: 5173,
  },
  plugins: [
    react(),
    {
      name: 'local-supermarket-barcode-api',
      configureServer(server) {
        server.middlewares.use('/api/barcode', (req, res) => {
          barcodeHandler(req, res);
        });
      },
    },
  ],
});
