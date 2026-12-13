import {
  COOKIE_PKCE,
  appendSetCookies,
  generatePkcePair,
  getServerConfig,
  readJsonBody,
  sealPayload,
  sendJson,
  serializeCookie,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import type { ServerResponse } from 'node:http';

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
    const body = await readJsonBody<{ intent?: string }>(req);
    const intent = body.intent === 'signup' ? 'signup' : 'signin';

    const { codeVerifier, codeChallenge, state } = generatePkcePair();
    const sealed = sealPayload(
      {
        state,
        codeVerifier,
        intent,
        exp: Date.now() + 10 * 60 * 1000,
      },
      config.cookieSecret
    );

    appendSetCookies(res, [serializeCookie(req, COOKIE_PKCE, sealed, 600)]);

    const params = new URLSearchParams({
      app_id: config.zaloAppId,
      redirect_uri: config.zaloRedirectUri,
      code_challenge: codeChallenge,
      state,
    });

    const url = `https://oauth.zaloapp.com/v4/permission?${params.toString()}`;
    sendJson(res, 200, { url, intent });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Không thể khởi tạo đăng nhập Zalo.';
    sendJson(res, 500, { error: message });
  }
}
