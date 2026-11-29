import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// npm run dev        → http://localhost:5173
// npm run dev:https  → https://localhost:5173 (self-signed certificate; Facebook login needs HTTPS)
// The React app forwards /api calls to the Node API on :4000, so one address (or one tunnel) serves both.
export default defineConfig(async ({ mode }) => {
  const https = mode === 'https';
  const plugins = [react()];
  if (https) {
    const { default: basicSsl } = await import('@vitejs/plugin-basic-ssl');
    plugins.push(basicSsl());
  }
  return {
    plugins,
    server: {
      port: 5173,
      host: true, // also reachable from your phone on the same Wi-Fi: http(s)://<your-computer-ip>:5173
      // Open the app through an HTTPS tunnel (ngrok fixed domain or cloudflared quick tunnel).
      allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.trycloudflare.com'],
      proxy: { '/api': 'http://localhost:4000' },
    },
  };
});
