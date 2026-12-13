import type { ServerResponse } from 'node:http';
import {
  extractSubPath,
  sendJson,
  type VercelRequestLike,
} from './_lib/authHelpers.js';
import linkPendingHandler from './_handlers/auth/link-pending.js';
import linkSkipHandler from './_handlers/auth/link-skip.js';
import loginPasswordHandler from './_handlers/auth/login-password.js';
import logoutHandler from './_handlers/auth/logout.js';
import oauthCallbackHandler from './_handlers/auth/oauth/callback.js';
import oauthPendingHandler from './_handlers/auth/oauth/pending.js';
import oauthStartHandler from './_handlers/auth/oauth/start.js';
import profileHandler from './_handlers/auth/profile.js';
import sessionHandler from './_handlers/auth/session.js';
import signupCompleteHandler from './_handlers/auth/signup-complete.js';
import tempSessionHandler from './_handlers/auth/temp-session.js';
import unlinkProviderHandler from './_handlers/auth/unlink-provider.js';

const ROUTES: Record<
  string,
  (req: VercelRequestLike, res: ServerResponse) => Promise<void>
> = {
  session: sessionHandler,
  'oauth/start': oauthStartHandler,
  'oauth/callback': oauthCallbackHandler,
  'oauth/pending': oauthPendingHandler,
  'signup-complete': signupCompleteHandler,
  'link-pending': linkPendingHandler,
  'link-skip': linkSkipHandler,
  profile: profileHandler,
  'unlink-provider': unlinkProviderHandler,
  'login-password': loginPasswordHandler,
  logout: logoutHandler,
  'temp-session': tempSessionHandler,
};

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  const subPath = extractSubPath(req, '/api/auth');
  const routeHandler = ROUTES[subPath];
  if (!routeHandler) {
    sendJson(res, 404, { error: `Không tìm thấy API: /api/auth/${subPath}` });
    return;
  }
  await routeHandler(req, res);
}
