import type { ServerResponse } from 'node:http';
import {
  COOKIE_LINK_ID,
  COOKIE_PKCE_ID,
  COOKIE_SIGNUP_ID,
  LEGACY_COOKIES,
  appendSetCookies,
  assertCookieSecret,
  clearCookieHeader,
  getServerConfig,
  getSupabaseAdmin,
  issueSupabaseSessionForEmail,
  sendJson,
  syncPublicUserRow,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import {
  createAppSession,
  markOAuthLinkFlowConsumed,
  readOAuthLinkFlow,
} from '../../_lib/sessionStore.js';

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

    const supabaseAdmin = getSupabaseAdmin(config);
    const pendingLink = await readOAuthLinkFlow(req, supabaseAdmin, config);

    if (!pendingLink) {
      sendJson(res, 401, {
        error: 'Phiên đăng ký vừa tạo đã hết hạn. Vui lòng đăng nhập bằng tài khoản bạn đã tạo.',
      });
      return;
    }

    const { data: userData, error: userErr } = await supabaseAdmin.auth.admin.getUserById(
      pendingLink.userId
    );
    const targetUser = userData?.user;
    if (userErr || !targetUser?.email) {
      sendJson(res, 404, {
        error: 'Không tìm thấy tài khoản vừa tạo. Vui lòng đăng nhập lại.',
      });
      return;
    }

    await syncPublicUserRow(supabaseAdmin, targetUser);
    const sessionTokens = await issueSupabaseSessionForEmail(
      supabaseAdmin,
      config,
      targetUser.email
    );

    await markOAuthLinkFlowConsumed(supabaseAdmin, pendingLink.fid);

    const sessionCookie = await createAppSession(req, supabaseAdmin, config, {
      userId: sessionTokens.userId,
      accessToken: sessionTokens.accessToken,
      refreshToken: sessionTokens.refreshToken,
      oauthProvider: pendingLink.registeredProvider,
    });

    appendSetCookies(res, [
      clearCookieHeader(req, COOKIE_LINK_ID),
      clearCookieHeader(req, COOKIE_PKCE_ID),
      clearCookieHeader(req, COOKIE_SIGNUP_ID),
      ...LEGACY_COOKIES.map((name) => clearCookieHeader(req, name)),
      sessionCookie,
    ]);

    sendJson(res, 200, {
      status: 'authenticated',
      accessToken: sessionTokens.accessToken,
      email: targetUser.email,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Không thể hoàn tất đăng nhập.';
    sendJson(res, 500, { error: message });
  }
}
