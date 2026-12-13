import type { ServerResponse } from 'node:http';
import {
  COOKIE_PKCE_ID,
  COOKIE_SIGNUP_ID,
  LEGACY_COOKIES,
  appendSetCookies,
  assertCookieSecret,
  clearCookieHeader,
  getServerConfig,
  getSupabaseAdmin,
  issueSupabaseSessionForEmail,
  readJsonBody,
  sendJson,
  syncPublicUserRow,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import { createAppSession } from '../../_lib/sessionStore.js';
import {
  computeTempSessionTtlSeconds,
  countActiveUserSessions,
  getTempAccountForUser,
  isUserDisabled,
  markTempAccountActivated,
  validateTempAccountAccess,
  verifyTempAccessToken,
} from '../../_lib/tempAccountHelpers.js';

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

    const body = await readJsonBody<{ token?: string }>(req);
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (!token) {
      sendJson(res, 400, { error: 'Thiếu mã truy cập phiên tạm thời.' });
      return;
    }

    const verified = verifyTempAccessToken(token, config);
    if (!verified) {
      sendJson(res, 401, { error: 'Liên kết phiên tạm thời không hợp lệ hoặc đã hết hạn.' });
      return;
    }

    const supabaseAdmin = getSupabaseAdmin(config);
    const { data: userRes, error: userErr } = await supabaseAdmin.auth.admin.getUserById(
      verified.userId
    );
    const authUser = userRes?.user;
    if (userErr || !authUser || !authUser.email) {
      sendJson(res, 404, { error: 'Tài khoản tạm thời không tồn tại hoặc đã bị xóa.' });
      return;
    }

    if (isUserDisabled(authUser)) {
      sendJson(res, 403, { error: 'Tài khoản này đã bị quản trị viên vô hiệu hóa.' });
      return;
    }

    const tempRecord = await getTempAccountForUser(supabaseAdmin, authUser);
    if (!tempRecord) {
      sendJson(res, 404, { error: 'Không tìm thấy cấu hình tài khoản tạm thời.' });
      return;
    }

    const validity = validateTempAccountAccess(tempRecord);
    if (!validity.ok) {
      sendJson(res, 403, { error: validity.reason });
      return;
    }

    if (tempRecord.advancedSecurity) {
      const activeCount = await countActiveUserSessions(supabaseAdmin, authUser.id);
      if (activeCount >= tempRecord.maxSessions) {
        sendJson(res, 403, {
          error: `Tài khoản tạm thời đã đạt giới hạn tối đa ${tempRecord.maxSessions} phiên đang hoạt động.`,
        });
        return;
      }
    }

    const activatedRecord = await markTempAccountActivated(supabaseAdmin, authUser, tempRecord);
    const ttlSeconds = computeTempSessionTtlSeconds(activatedRecord);

    const sbSession = await issueSupabaseSessionForEmail(supabaseAdmin, config, authUser.email);
    await syncPublicUserRow(supabaseAdmin, authUser);

    const sessionCookie = await createAppSession(req, supabaseAdmin, config, {
      userId: authUser.id,
      accessToken: sbSession.accessToken,
      refreshToken: sbSession.refreshToken,
      ttlSeconds,
    });

    appendSetCookies(res, [
      clearCookieHeader(req, COOKIE_PKCE_ID),
      clearCookieHeader(req, COOKIE_SIGNUP_ID),
      ...LEGACY_COOKIES.map((name) => clearCookieHeader(req, name)),
      sessionCookie,
    ]);

    sendJson(res, 200, {
      status: 'authenticated',
      username: activatedRecord.username,
      expiresAt: activatedRecord.expiresAt,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Không thể kích hoạt phiên tạm thời.';
    sendJson(res, 500, { error: message });
  }
}
