import type { ServerResponse } from 'node:http';
import {
  COOKIE_GOOGLE_SESSION,
  COOKIE_PKCE,
  COOKIE_SIGNUP,
  appendSetCookies,
  clearCookieHeader,
  getServerConfig,
  parseCookies,
  sendJson,
  unsealPayload,
  type VercelRequestLike,
} from '../_lib/authHelpers.js';

interface GoogleSessionCookie {
  accessToken?: string;
  googleAccessToken?: string;
  exp?: number;
}

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
    return;
  }

  try {
    const config = getServerConfig();
    const cookies = parseCookies(req);
    const sessionCookie = unsealPayload<GoogleSessionCookie>(
      cookies[COOKIE_GOOGLE_SESSION],
      config.cookieSecret
    );
    const signupCookie = unsealPayload<GoogleSessionCookie>(
      cookies[COOKIE_SIGNUP],
      config.cookieSecret
    );

    const tokenToRevoke = sessionCookie?.accessToken || signupCookie?.googleAccessToken;
    if (tokenToRevoke) {
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: tokenToRevoke }).toString(),
      }).catch(() => undefined);
    }
  } catch {
    // Best-effort revocation; always clear session cookies below
  }

  appendSetCookies(res, [
    clearCookieHeader(req, COOKIE_PKCE),
    clearCookieHeader(req, COOKIE_SIGNUP),
    clearCookieHeader(req, COOKIE_GOOGLE_SESSION),
  ]);

  sendJson(res, 200, { ok: true });
}
