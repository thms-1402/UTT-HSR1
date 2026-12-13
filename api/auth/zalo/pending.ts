import type { ServerResponse } from 'node:http';
import {
  COOKIE_SIGNUP,
  getServerConfig,
  parseCookies,
  sendJson,
  unsealPayload,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';

interface PendingSignupPayload {
  zaloId: string;
  zaloName: string;
  zaloAvatar: string;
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
        zaloName: pending.zaloName,
        zaloAvatar: pending.zaloAvatar,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi kiểm tra trạng thái đăng ký.';
    sendJson(res, 500, { error: message });
  }
}
