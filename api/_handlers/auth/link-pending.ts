import type { ServerResponse } from 'node:http';
import {
  getServerConfig,
  getSupabaseAdmin,
  sendJson,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import { readOAuthLinkFlow } from '../../_lib/sessionStore.js';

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
    const pendingLink = await readOAuthLinkFlow(req, supabaseAdmin, config);

    if (!pendingLink) {
      sendJson(res, 200, { pending: false });
      return;
    }

    sendJson(res, 200, {
      pending: true,
      registeredProvider: pendingLink.registeredProvider,
      targetProvider: pendingLink.targetProvider,
      username: pendingLink.username,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi kiểm tra trạng thái tích hợp tài khoản.';
    sendJson(res, 500, { error: message });
  }
}
