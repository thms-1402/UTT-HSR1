import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  assertCookieSecret,
  assertProviderConfig,
  generatePkcePair,
  getServerConfig,
  getSupabaseAdmin,
  readJsonBody,
  sendJson,
  type OAuthProvider,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import { createOAuthPkceFlow } from '../../_lib/sessionStore.js';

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
    assertCookieSecret(config);

    const body = await readJsonBody<{ provider?: string; intent?: string }>(req);
    const provider: OAuthProvider = body.provider === 'zalo' ? 'zalo' : 'google';
    const intent = body.intent === 'signup' ? 'signup' : 'signin';

    assertProviderConfig(config, provider);

    const { codeVerifier, codeChallenge, state } = generatePkcePair();
    const supabaseAdmin = getSupabaseAdmin(config);
    const pkceCookie = await createOAuthPkceFlow(req, supabaseAdmin, config, {
      provider,
      state,
      codeVerifier,
      intent,
    });

    appendSetCookies(res, [pkceCookie]);

    let url = '';
    if (provider === 'google') {
      const params = new URLSearchParams({
        client_id: config.googleClientId,
        redirect_uri: config.googleRedirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        state,
        prompt: 'select_account',
      });
      url = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    } else {
      const params = new URLSearchParams({
        app_id: config.zaloAppId,
        redirect_uri: config.zaloRedirectUri,
        code_challenge: codeChallenge,
        state,
      });
      url = `https://oauth.zaloapp.com/v4/permission?${params.toString()}`;
    }

    sendJson(res, 200, { url, provider, intent });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Không thể khởi tạo xác thực OAuth.';
    sendJson(res, 500, { error: message });
  }
}
