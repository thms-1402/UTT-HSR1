import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  getServerConfig,
  getSupabaseAdmin,
  normalizePhoneNumber,
  readJsonBody,
  resolveUserRoleFromAuthUser,
  sendJson,
  syncPublicUserRow,
  type OAuthProvider,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import { resolveAppSession } from '../../_lib/sessionStore.js';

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
    const supabaseAdmin = getSupabaseAdmin(config);
    const ctx = await resolveAppSession(req, supabaseAdmin, config);

    if (!ctx) {
      sendJson(res, 401, { error: 'Vui lòng đăng nhập để thay đổi liên kết tài khoản.' });
      return;
    }
    if (ctx.refreshedCookieHeader) {
      appendSetCookies(res, [ctx.refreshedCookieHeader]);
    }

    const body = await readJsonBody<{ provider?: string }>(req);
    if (body.provider !== 'google' && body.provider !== 'zalo') {
      sendJson(res, 400, { error: 'Nhà cung cấp không hợp lệ.' });
      return;
    }
    const targetToUnlink: OAuthProvider = body.provider;

    const prevAppMeta = (ctx.user.app_metadata || {}) as Record<string, unknown>;
    const prevUserMeta = (ctx.user.user_metadata || {}) as Record<string, unknown>;

    const hasGoogle = Boolean(prevAppMeta.google_id || prevUserMeta.google_id);
    const hasZalo = Boolean(prevAppMeta.zalo_id || prevUserMeta.zalo_id);

    if (!(hasGoogle && hasZalo)) {
      sendJson(res, 400, {
        error: 'Chỉ được hủy liên kết khi tài khoản đang liên kết cả Google và Zalo.',
      });
      return;
    }

    let nextPrimaryEmail = ctx.user.email || '';
    let nextUsername = ctx.username;
    let nextPhone = ctx.phone;
    let nextGoogleEmail = ctx.email;
    let nextGoogleId = String(prevAppMeta.google_id || prevUserMeta.google_id || '');
    let nextZaloId = String(prevAppMeta.zalo_id || prevUserMeta.zalo_id || '');

    const nextAppMeta: Record<string, unknown> = { ...prevAppMeta };
    const nextUserMeta: Record<string, unknown> = { ...prevUserMeta };

    if (targetToUnlink === 'google') {
      const phoneStr = String(prevAppMeta.phone || prevUserMeta.phone || ctx.phone || '');
      const phoneInfo = normalizePhoneNumber(phoneStr);
      if (!phoneInfo.valid) {
        sendJson(res, 400, {
          error: 'Không tìm thấy số điện thoại hợp lệ cho tài khoản Zalo còn lại.',
        });
        return;
      }

      nextAppMeta.google_id = null;
      nextAppMeta.google_email = null;
      nextUserMeta.google_id = null;
      nextUserMeta.google_email = null;

      nextAppMeta.provider = 'zalo';
      nextAppMeta.registered_provider = 'zalo';
      nextAppMeta.providers = ['zalo', 'phone_password'];
      nextAppMeta.username = phoneInfo.displayPhone;
      nextAppMeta.phone = phoneInfo.displayPhone;
      nextAppMeta.phone_canonical = phoneInfo.canonicalDigits;
      nextUserMeta.username = phoneInfo.displayPhone;
      nextUserMeta.phone = phoneInfo.displayPhone;

      nextPrimaryEmail = phoneInfo.syntheticEmail;
      nextUsername = phoneInfo.displayPhone;
      nextPhone = phoneInfo.displayPhone;
      nextGoogleEmail = '';
      nextGoogleId = '';
    } else {
      const gEmail = String(
        prevAppMeta.google_email || prevUserMeta.google_email || ctx.email || ''
      )
        .trim()
        .toLowerCase();
      if (!gEmail || !gEmail.includes('@') || gEmail.endsWith('@utt-hsr1.vercel.app')) {
        sendJson(res, 400, {
          error: 'Không tìm thấy địa chỉ Gmail hợp lệ cho tài khoản Google còn lại.',
        });
        return;
      }

      nextAppMeta.zalo_id = null;
      nextAppMeta.phone = null;
      nextAppMeta.phone_canonical = null;
      nextUserMeta.zalo_id = null;
      nextUserMeta.phone = null;

      nextAppMeta.provider = 'google';
      nextAppMeta.registered_provider = 'google';
      nextAppMeta.providers = ['google', 'password'];
      nextAppMeta.username = gEmail;
      nextAppMeta.google_email = gEmail;
      nextUserMeta.username = gEmail;
      nextUserMeta.google_email = gEmail;

      nextPrimaryEmail = gEmail;
      nextUsername = gEmail;
      nextPhone = '';
      nextGoogleEmail = gEmail;
      nextZaloId = '';
    }

    const updatePayload: {
      email?: string;
      email_confirm?: boolean;
      app_metadata: Record<string, unknown>;
      user_metadata: Record<string, unknown>;
    } = {
      app_metadata: nextAppMeta,
      user_metadata: nextUserMeta,
    };

    if (nextPrimaryEmail && nextPrimaryEmail !== ctx.user.email) {
      updatePayload.email = nextPrimaryEmail;
      updatePayload.email_confirm = true;
    }

    const { data: updatedData, error: updateErr } =
      await supabaseAdmin.auth.admin.updateUserById(ctx.user.id, updatePayload);

    if (updateErr || !updatedData?.user) {
      sendJson(res, 500, {
        error: `Không thể hủy liên kết: ${updateErr?.message || 'Lỗi không xác định'}`,
      });
      return;
    }

    const synced = await syncPublicUserRow(supabaseAdmin, updatedData.user);
    const updatedUser = updatedData.user;

    sendJson(res, 200, {
      ok: true,
      user: {
        id: updatedUser.id,
        username: nextUsername,
        role: synced.role || resolveUserRoleFromAuthUser(updatedUser),
        phone: nextPhone,
        fullName: ctx.fullName,
        avatarUrl: synced.avatarUrl || ctx.avatarUrl,
        googleId: nextGoogleId,
        googleEmail: nextGoogleEmail,
        zaloId: nextZaloId,
        createdAt: updatedUser.created_at || '',
        lastActiveAt: updatedUser.last_sign_in_at || '',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi hủy liên kết tài khoản.';
    sendJson(res, 500, { error: message });
  }
}
