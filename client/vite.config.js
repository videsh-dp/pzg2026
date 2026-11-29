import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development, the React app runs on :5173 and forwards /api calls to the Node API on :4000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true, // also reachable from your phone on the same Wi-Fi: http://<your-computer-ip>:5173
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app'], // open the app through an HTTPS tunnel (needed by Facebook login)
    proxy: { '/api': 'http://localhost:4000' },
  },
});
