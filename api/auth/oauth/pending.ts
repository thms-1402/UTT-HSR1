import type { ServerResponse } from 'node:http';
import {
  COOKIE_SIGNUP,
  getServerConfig,
  parseCookies,
  sendJson,
  unsealPayload,
  type OAuthProvider,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';

interface PendingSignupPayload {
  provider: OAuthProvider;
  providerId: string;
  email: string;
  name: string;
  avatar: string;
  exp: number;
}

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
    return;
  }

  try {
    const config = getServerConfig();
    if (!config.cookieSecret) {
      sendJson(res, 200, { pending: false });
      return;
    }

    const cookies = parseCookies(req);
    const pending = unsealPayload<PendingSignupPayload>(
      cookies[COOKIE_SIGNUP],
      config.cookieSecret
    );

    if (!pending) {
      sendJson(res, 200, { pending: false });
      return;
    }

    sendJson(res, 200, {
      pending: true,
      profile: {
        provider: pending.provider === 'zalo' ? 'zalo' : 'google',
        name: pending.name,
        email: pending.email,
        avatar: pending.avatar,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi kiểm tra trạng thái đăng ký.';
    sendJson(res, 500, { error: message });
  }
}
