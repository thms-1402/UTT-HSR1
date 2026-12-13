import type { ServerResponse } from 'node:http';
import {
  COOKIE_PKCE,
  COOKIE_SIGNUP,
  COOKIE_ZALO_SESSION,
  appendSetCookies,
  clearCookieHeader,
  sendJson,
  type VercelRequestLike,
} from '../_lib/authHelpers.js';

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
    return;
  }

  appendSetCookies(res, [
    clearCookieHeader(req, COOKIE_PKCE),
    clearCookieHeader(req, COOKIE_SIGNUP),
    clearCookieHeader(req, COOKIE_ZALO_SESSION),
  ]);

  sendJson(res, 200, { ok: true });
}
