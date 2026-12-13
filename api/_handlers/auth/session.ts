import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  getServerConfig,
  getSupabaseAdmin,
  sendJson,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import {
  buildClearAllAuthCookies,
  resolveAppSession,
} from '../../_lib/sessionStore.js';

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
    const ctx = await resolveAppSession(req, supabaseAdmin, config);

    if (!ctx) {
      appendSetCookies(res, buildClearAllAuthCookies(req));
      sendJson(res, 200, { signedIn: false, user: null });
      return;
    }

    if (ctx.refreshedCookieHeader) {
      appendSetCookies(res, [ctx.refreshedCookieHeader]);
    }

    sendJson(res, 200, {
      signedIn: true,
      accessToken: ctx.accessToken,
      user: {
        id: ctx.user.id,
        username: ctx.username,
        role: ctx.role,
        phone: ctx.phone,
        fullName: ctx.fullName,
        avatarUrl: ctx.avatarUrl,
        googleId: ctx.googleId,
        googleEmail: ctx.email,
        zaloId: ctx.zaloId,
        isTemporary: ctx.isTemporary,
        createdAt: ctx.user.created_at || '',
        lastActiveAt: ctx.user.last_sign_in_at || '',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi kiểm tra phiên đăng nhập.';
    sendJson(res, 500, { signedIn: false, error: message });
  }
}
