import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  getServerConfig,
  getSupabaseAdmin,
  readJsonBody,
  resolveUserRoleFromAuthUser,
  resolveUsernameFromAuthUser,
  sendJson,
  syncPublicUserRow,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import { resolveAppSession } from '../../_lib/sessionStore.js';

const MAX_AVATAR_LEN = 300_000;

function validateAvatarInput(raw: unknown): {
  provided: boolean;
  valid: boolean;
  value: string;
  isDataUrl: boolean;
  error?: string;
} {
  if (raw === undefined) {
    return { provided: false, valid: true, value: '', isDataUrl: false };
  }
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!val) {
    return { provided: true, valid: true, value: '', isDataUrl: false };
  }
  if (val.length > MAX_AVATAR_LEN) {
    return {
      provided: true,
      valid: false,
      value: '',
      isDataUrl: false,
      error: 'Ảnh đại diện quá lớn. Vui lòng chọn ảnh nhỏ hơn.',
    };
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val)) {
    return { provided: true, valid: true, value: val, isDataUrl: true };
  }
  if (/^https?:\/\/[^\s]+$/i.test(val)) {
    return { provided: true, valid: true, value: val, isDataUrl: false };
  }
  return {
    provided: true,
    valid: false,
    value: '',
    isDataUrl: false,
    error: 'Định dạng ảnh đại diện không hợp lệ (hỗ trợ tải ảnh lên hoặc URL http/https).',
  };
}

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
      sendJson(res, 401, { error: 'Vui lòng đăng nhập để chỉnh sửa hồ sơ.' });
      return;
    }
    if (ctx.refreshedCookieHeader) {
      appendSetCookies(res, [ctx.refreshedCookieHeader]);
    }

    const body = await readJsonBody<{ fullName?: string; avatarUrl?: string }>(req);
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    if (!fullName || fullName.length > 80) {
      sendJson(res, 400, { error: 'Tên hiển thị phải từ 1 đến 80 ký tự.' });
      return;
    }

    const avatarCheck = validateAvatarInput(body.avatarUrl);
    if (!avatarCheck.valid) {
      sendJson(res, 400, { error: avatarCheck.error || 'Ảnh đại diện không hợp lệ.' });
      return;
    }

    const prevUserMeta = (ctx.user.user_metadata || {}) as Record<string, unknown>;
    const nextUserMeta: Record<string, unknown> = {
      ...prevUserMeta,
      full_name: fullName,
      custom_full_name: true,
    };

    if (avatarCheck.provided) {
      if (!avatarCheck.value) {
        nextUserMeta.avatar_url = '';
        nextUserMeta.custom_avatar = true;
      } else if (avatarCheck.isDataUrl) {
        // Keep data URL out of JWT user_metadata; persist in public.users.avatar_url
        nextUserMeta.avatar_url = '';
        nextUserMeta.custom_avatar = true;
      } else {
        nextUserMeta.avatar_url = avatarCheck.value;
        nextUserMeta.custom_avatar = true;
      }
    }

    const { data: updatedData, error: updateErr } =
      await supabaseAdmin.auth.admin.updateUserById(ctx.user.id, {
        user_metadata: nextUserMeta,
      });

    if (updateErr || !updatedData?.user) {
      sendJson(res, 500, {
        error: `Không thể cập nhật hồ sơ: ${updateErr?.message || 'Lỗi không xác định'}`,
      });
      return;
    }

    const synced = await syncPublicUserRow(
      supabaseAdmin,
      updatedData.user,
      avatarCheck.provided
        ? avatarCheck.value
          ? { avatarUrlOverride: avatarCheck.value }
          : { clearAvatar: true }
        : undefined
    );

    const updatedUser = updatedData.user;
    const finalAvatarUrl = avatarCheck.provided
      ? avatarCheck.value
      : synced.avatarUrl || ctx.avatarUrl;

    sendJson(res, 200, {
      ok: true,
      user: {
        id: updatedUser.id,
        username: resolveUsernameFromAuthUser(updatedUser),
        role: synced.role || resolveUserRoleFromAuthUser(updatedUser),
        phone: ctx.phone,
        fullName,
        avatarUrl: finalAvatarUrl,
        googleId: ctx.googleId,
        googleEmail: ctx.email,
        zaloId: ctx.zaloId,
        createdAt: updatedUser.created_at || '',
        lastActiveAt: updatedUser.last_sign_in_at || '',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi cập nhật hồ sơ.';
    sendJson(res, 500, { error: message });
  }
}
