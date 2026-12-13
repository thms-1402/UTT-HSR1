import type { ServerResponse } from 'node:http';
import {
  extractSubPath,
  sendJson,
  type VercelRequestLike,
} from './_lib/authHelpers.js';
import accountsIndexHandler from './_handlers/accounts/index.js';
import sessionsHandler from './_handlers/accounts/sessions.js';
import tempGroupsHandler from './_handlers/accounts/temp-groups.js';
import tempAccountsHandler from './_handlers/accounts/temp.js';

const ROUTES: Record<
  string,
  (req: VercelRequestLike, res: ServerResponse) => Promise<void>
> = {
  '': accountsIndexHandler,
  temp: tempAccountsHandler,
  'temp-groups': tempGroupsHandler,
  sessions: sessionsHandler,
};

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  const subPath = extractSubPath(req, '/api/accounts');
  const routeHandler = ROUTES[subPath];
  if (!routeHandler) {
    sendJson(res, 404, { error: `Không tìm thấy API: /api/accounts/${subPath}` });
    return;
  }
  await routeHandler(req, res);
}
