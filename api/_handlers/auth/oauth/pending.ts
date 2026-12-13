import type { ServerResponse } from 'node:http';
import {
  getServerConfig,
  getSupabaseAdmin,
  sendJson,
  type VercelRequestLike,
} from '../../../_lib/authHelpers.js';
import { readOAuthSignupFlow } from '../../../_lib/sessionStore.js';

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
    if (!config.cookieSecret || !config.supabaseSecretKey) {
      sendJson(res, 200, { pending: false });
      return;
    }

    const supabaseAdmin = getSupabaseAdmin(config);
    const pending = await readOAuthSignupFlow(req, supabaseAdmin, config);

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
