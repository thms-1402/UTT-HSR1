import type { ServerResponse } from 'node:http';
import {
  COOKIE_SB_SESSION,
  appendSetCookies,
  authenticateRequestUser,
  clearCookieHeader,
  getServerConfig,
  getSupabaseAdmin,
  sendJson,
  type VercelRequestLike,
} from '../_lib/authHelpers.js';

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
    const supabaseAdmin = getSupabaseAdmin(config);
    const ctx = await authenticateRequestUser(req, supabaseAdmin, config);

    if (!ctx) {
      appendSetCookies(res, [clearCookieHeader(req, COOKIE_SB_SESSION)]);
      sendJson(res, 200, { signedIn: false, user: null });
      return;
    }

    if (ctx.refreshedCookieHeader) {
      appendSetCookies(res, [ctx.refreshedCookieHeader]);
    }

    const userMeta = (ctx.user.user_metadata || {}) as Record<string, unknown>;
    const appMeta = (ctx.user.app_metadata || {}) as Record<string, unknown>;

    sendJson(res, 200, {
      signedIn: true,
      accessToken: ctx.accessToken,
      user: {
        id: ctx.user.id,
        username: ctx.username,
        role: ctx.role,
        phone: String(appMeta.phone || userMeta.phone || ''),
        fullName: ctx.fullName,
        avatarUrl: String(userMeta.avatar_url || ''),
        googleId: String(appMeta.google_id || userMeta.google_id || ''),
        googleEmail: String(appMeta.google_email || userMeta.google_email || ''),
        zaloId: String(appMeta.zalo_id || userMeta.zalo_id || ''),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi kiểm tra phiên đăng nhập.';
    sendJson(res, 500, { signedIn: false, error: message });
  }
}
