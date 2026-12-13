import type { ServerResponse } from 'node:http';
import {
  COOKIE_OAUTH_SESSION,
  COOKIE_PKCE,
  COOKIE_SB_SESSION,
  COOKIE_SIGNUP,
  appendSetCookies,
  clearCookieHeader,
  getServerConfig,
  parseCookies,
  sendJson,
  unsealPayload,
  type OAuthProvider,
  type VercelRequestLike,
} from '../_lib/authHelpers.js';

interface OAuthSessionCookie {
  provider?: OAuthProvider;
  accessToken?: string;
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
    if (config.cookieSecret) {
      const cookies = parseCookies(req);
      const sessionCookie = unsealPayload<OAuthSessionCookie>(
        cookies[COOKIE_OAUTH_SESSION],
        config.cookieSecret
      );
      const signupCookie = unsealPayload<OAuthSessionCookie>(
        cookies[COOKIE_SIGNUP],
        config.cookieSecret
      );

      if (sessionCookie?.provider === 'google' && sessionCookie.accessToken) {
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: sessionCookie.accessToken }).toString(),
        }).catch(() => undefined);
      } else if (signupCookie?.provider === 'google' && signupCookie.accessToken) {
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: signupCookie.accessToken }).toString(),
        }).catch(() => undefined);
      }
    }
  } catch {
    // Best-effort revocation; always clear session cookies below
  }

  appendSetCookies(res, [
    clearCookieHeader(req, COOKIE_PKCE),
    clearCookieHeader(req, COOKIE_SIGNUP),
    clearCookieHeader(req, COOKIE_OAUTH_SESSION),
    clearCookieHeader(req, COOKIE_SB_SESSION),
  ]);

  sendJson(res, 200, { ok: true });
}
