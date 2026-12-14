import type { ServerResponse } from 'node:http';
import {
  extractSubPath,
  sendJson,
  type VercelRequestLike,
} from './_lib/authHelpers.js';
import ticketsIndexHandler from './_handlers/tickets/index.js';
import ticketsLogsHandler from './_handlers/tickets/logs.js';
import ticketsReplyHandler from './_handlers/tickets/reply.js';
import ticketsStatusHandler from './_handlers/tickets/status.js';

const ROUTES: Record<
  string,
  (req: VercelRequestLike, res: ServerResponse) => Promise<void>
> = {
  '': ticketsIndexHandler,
  logs: ticketsLogsHandler,
  reply: ticketsReplyHandler,
  status: ticketsStatusHandler,
};

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  const subPath = extractSubPath(req, '/api/tickets');
  const routeHandler = ROUTES[subPath];
  if (!routeHandler) {
    sendJson(res, 404, { error: `Không tìm thấy API: /api/tickets/${subPath}` });
    return;
  }
  await routeHandler(req, res);
}
