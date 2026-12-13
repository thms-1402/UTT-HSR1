import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  assertCookieSecret,
  assertProviderConfig,
  findConflictingUserByContact,
  generatePkcePair,
  getServerConfig,
  getSupabaseAdmin,
  normalizePhoneNumber,
  readJsonBody,
  sendJson,
  type OAuthIntent,
  type OAuthProvider,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import { createOAuthPkceFlow, readOAuthLinkFlow } from '../../_lib/sessionStore.js';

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

    const body = await readJsonBody<{
      provider?: string;
      intent?: string;
      phone?: string;
    }>(req);
    const provider: OAuthProvider = body.provider === 'zalo' ? 'zalo' : 'google';
    const intent: OAuthIntent =
      body.intent === 'signup' ? 'signup' : body.intent === 'link' ? 'link' : 'signin';

    assertProviderConfig(config, provider);

    const supabaseAdmin = getSupabaseAdmin(config);
    let linkUserId: string | undefined;
    let linkPhone = '';

    if (intent === 'link') {
      const pendingLink = await readOAuthLinkFlow(req, supabaseAdmin, config);
      if (!pendingLink) {
        sendJson(res, 401, {
          error: 'Phiên tích hợp tài khoản đã hết hạn. Vui lòng đăng nhập bằng tài khoản vừa tạo.',
        });
        return;
      }
      if (pendingLink.targetProvider !== provider) {
        sendJson(res, 400, {
          error: 'Nhà cung cấp tích hợp không khớp với tài khoản đã đăng ký.',
        });
        return;
      }
      linkUserId = pendingLink.userId;

      if (provider === 'zalo') {
        const phoneInfo = normalizePhoneNumber(typeof body.phone === 'string' ? body.phone : '');
        if (!phoneInfo.valid) {
          sendJson(res, 400, { error: phoneInfo.error || 'Số điện thoại không hợp lệ.' });
          return;
        }
        const conflict = await findConflictingUserByContact(supabaseAdmin, {
          excludeUserId: pendingLink.userId,
          displayPhone: phoneInfo.displayPhone,
          canonicalDigits: phoneInfo.canonicalDigits,
        });
        if (conflict) {
          sendJson(res, 409, {
            error: 'Số điện thoại này đã được sử dụng bởi một tài khoản khác. Vui lòng nhập số khác.',
          });
          return;
        }
        linkPhone = phoneInfo.displayPhone;
      }
    }

    const { codeVerifier, codeChallenge, state } = generatePkcePair();
    const pkceCookie = await createOAuthPkceFlow(req, supabaseAdmin, config, {
      provider,
      state,
      codeVerifier,
      intent,
      userId: linkUserId,
      phone: linkPhone,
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
