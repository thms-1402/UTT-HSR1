import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';

const API_ROUTE_MAP: Record<string, string> = {
  '/google/start': '/api/auth/google/start.ts',
  '/google/callback': '/api/auth/google/callback.ts',
  '/google/pending': '/api/auth/google/pending.ts',
  '/signup-complete': '/api/auth/signup-complete.ts',
  '/login-password': '/api/auth/login-password.ts',
  '/logout': '/api/auth/logout.ts',
};

function devAuthApiPlugin(): Plugin {
  return {
    name: 'dev-auth-api-middleware',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '');
      for (const [key, value] of Object.entries(env)) {
        if (!process.env[key]) {
          process.env[key] = value;
        }
      }

      server.middlewares.use(
        '/api/auth',
        async (req: IncomingMessage, res: ServerResponse, next) => {
          const urlPath = (req.url || '/').split('?')[0];
          const modulePath = API_ROUTE_MAP[urlPath];
          if (!modulePath) {
            next();
            return;
          }

          try {
            const mod = (await server.ssrLoadModule(modulePath)) as {
              default?: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
            };
            if (typeof mod.default !== 'function') {
              res.statusCode = 500;
              res.end(JSON.stringify({ error: 'API handler not found.' }));
              return;
            }
            await mod.default(req, res);
          } catch (err) {
            console.error('Dev API error:', err);
            if (!res.headersSent) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  error: err instanceof Error ? err.message : 'Internal Server Error',
                })
              );
            }
          }
        }
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), devAuthApiPlugin()],
});
