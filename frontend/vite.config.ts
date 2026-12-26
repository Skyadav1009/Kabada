import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [react(), {
      name: 'agent-auth-popup',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const auth = req.url?.split('?')[0] === '/agent-auth.html';
          res.setHeader('Cross-Origin-Opener-Policy', auth ? 'same-origin-allow-popups' : 'same-origin');
          if (!auth) res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
          next();
        });
      }
    }],
    build: {
      rollupOptions: {
        input: { main: path.resolve(__dirname, 'index.html'), auth: path.resolve(__dirname, 'agent-auth.html') }
      }
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    }
});
