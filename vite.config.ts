import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';

const API_ROUTE_MAP: Record<string, string> = {
  '/api/auth/session': '/api/auth/session.ts',
  '/api/auth/oauth/start': '/api/auth/oauth/start.ts',
  '/api/auth/oauth/callback': '/api/auth/oauth/callback.ts',
  '/api/auth/oauth/pending': '/api/auth/oauth/pending.ts',
  '/api/auth/signup-complete': '/api/auth/signup-complete.ts',
  '/api/auth/link-pending': '/api/auth/link-pending.ts',
  '/api/auth/link-skip': '/api/auth/link-skip.ts',
  '/api/auth/profile': '/api/auth/profile.ts',
  '/api/auth/unlink-provider': '/api/auth/unlink-provider.ts',
  '/api/auth/login-password': '/api/auth/login-password.ts',
  '/api/auth/logout': '/api/auth/logout.ts',
  '/api/auth/temp-session': '/api/auth/temp-session.ts',
  '/api/accounts': '/api/accounts/index.ts',
  '/api/accounts/temp': '/api/accounts/temp.ts',
  '/api/accounts/temp-groups': '/api/accounts/temp-groups.ts',
  '/api/accounts/sessions': '/api/accounts/sessions.ts',
  '/api/tickets': '/api/tickets/index.ts',
  '/api/tickets/reply': '/api/tickets/reply.ts',
  '/api/tickets/status': '/api/tickets/status.ts',
};

function devApiPlugin(): Plugin {
  return {
    name: 'dev-api-middleware',
    configureServer(server: ViteDevServer) {
      const env = loadEnv(server.config.mode, process.cwd(), '');
      for (const [key, value] of Object.entries(env)) {
        if (!process.env[key]) {
          process.env[key] = value;
        }
      }

      server.middlewares.use(
        async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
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
  plugins: [react(), devApiPlugin()],
});
