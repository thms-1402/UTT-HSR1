import type { ServerResponse } from 'node:http';
import {
  COOKIE_GOOGLE_SESSION,
  COOKIE_SIGNUP,
  appendSetCookies,
  clearCookieHeader,
  findUserByGoogleId,
  getServerConfig,
  getSupabaseAdmin,
  normalizePhoneNumber,
  parseCookies,
  readJsonBody,
  sealPayload,
  sendJson,
  serializeCookie,
  unsealPayload,
  type VercelRequestLike,
} from '../_lib/authHelpers.js';

interface PendingSignupPayload {
  googleId: string;
  googleEmail: string;
  googleName: string;
  googleAvatar: string;
  googleAccessToken?: string;
  exp: number;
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
    const cookies = parseCookies(req);
    const pending = unsealPayload<PendingSignupPayload>(
      cookies[COOKIE_SIGNUP],
      config.cookieSecret
    );

    if (!pending) {
      sendJson(res, 401, {
        error: 'Phiên xác thực Google đã hết hạn hoặc chưa thực hiện. Vui lòng đăng ký lại bằng Google.',
      });
      return;
    }

    const body = await readJsonBody<{
      phone?: string;
      password?: string;
      confirmPassword?: string;
    }>(req);

    const phoneInfo = normalizePhoneNumber(typeof body.phone === 'string' ? body.phone : '');
    if (!phoneInfo.valid) {
      sendJson(res, 400, { error: phoneInfo.error || 'Số điện thoại không hợp lệ.' });
      return;
    }

    const password = typeof body.password === 'string' ? body.password : '';
    const confirmPassword =
      typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

    if (password.length < 6) {
      sendJson(res, 400, { error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
      return;
    }
    if (password.length > 128) {
      sendJson(res, 400, { error: 'Mật khẩu không được vượt quá 128 ký tự.' });
      return;
    }
    if (password !== confirmPassword) {
      sendJson(res, 400, { error: 'Mật khẩu nhập lại không khớp.' });
      return;
    }

    const supabaseAdmin = getSupabaseAdmin(config);

    // Ensure Google ID is not already linked to another account
    const existingByGoogle = await findUserByGoogleId(supabaseAdmin, pending.googleId);
    if (existingByGoogle) {
      appendSetCookies(res, [clearCookieHeader(req, COOKIE_SIGNUP)]);
      sendJson(res, 409, {
        error: 'Tài khoản Google này đã được đăng ký trước đó. Vui lòng chuyển sang Đăng nhập.',
      });
      return;
    }

    const { error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: phoneInfo.syntheticEmail,
      password,
      email_confirm: true,
      app_metadata: {
        provider: 'google',
        providers: ['google', 'phone_password'],
        google_id: pending.googleId,
        google_email: pending.googleEmail,
        phone: phoneInfo.displayPhone,
        phone_canonical: phoneInfo.canonicalDigits,
      },
      user_metadata: {
        phone: phoneInfo.displayPhone,
        google_id: pending.googleId,
        google_email: pending.googleEmail,
        full_name: pending.googleName,
        avatar_url: pending.googleAvatar,
      },
    });

    if (createErr) {
      const msg = createErr.message.toLowerCase();
      if (msg.includes('already') || msg.includes('exists') || msg.includes('duplicate')) {
        sendJson(res, 409, {
          error: 'Số điện thoại này đã được sử dụng. Vui lòng nhập số điện thoại khác hoặc đăng nhập.',
        });
        return;
      }
      sendJson(res, 400, { error: `Không thể tạo tài khoản: ${createErr.message}` });
      return;
    }

    const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: phoneInfo.syntheticEmail,
    });

    const sessionMarker = sealPayload(
      {
        googleId: pending.googleId,
        accessToken: pending.googleAccessToken,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
      },
      config.cookieSecret
    );

    appendSetCookies(res, [
      clearCookieHeader(req, COOKIE_SIGNUP),
      serializeCookie(req, COOKIE_GOOGLE_SESSION, sessionMarker, 7 * 24 * 60 * 60),
    ]);

    if (linkErr || !linkData?.properties?.hashed_token) {
      sendJson(res, 200, {
        status: 'created_login_required',
        phone: phoneInfo.displayPhone,
      });
      return;
    }

    sendJson(res, 200, {
      status: 'created',
      phone: phoneInfo.displayPhone,
      tokenHash: linkData.properties.hashed_token,
      email: phoneInfo.syntheticEmail,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi hoàn tất đăng ký tài khoản.';
    sendJson(res, 500, { error: message });
  }
}
