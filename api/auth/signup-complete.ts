import type { ServerResponse } from 'node:http';
import {
  COOKIE_OAUTH_SESSION,
  COOKIE_SIGNUP,
  appendSetCookies,
  assertCookieSecret,
  buildSupabaseSessionCookie,
  clearCookieHeader,
  findUserByProviderId,
  getServerConfig,
  getSupabaseAdmin,
  getSupabasePublic,
  normalizePhoneNumber,
  parseCookies,
  readJsonBody,
  sealPayload,
  sendJson,
  serializeCookie,
  syncPublicUserRow,
  unsealPayload,
  type OAuthProvider,
  type VercelRequestLike,
} from '../_lib/authHelpers.js';

interface PendingSignupPayload {
  provider: OAuthProvider;
  providerId: string;
  email: string;
  name: string;
  avatar: string;
  accessToken?: string;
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
    assertCookieSecret(config);

    const cookies = parseCookies(req);
    const pending = unsealPayload<PendingSignupPayload>(
      cookies[COOKIE_SIGNUP],
      config.cookieSecret
    );

    if (!pending) {
      sendJson(res, 401, {
        error: 'Phiên xác thực OAuth đã hết hạn hoặc chưa thực hiện. Vui lòng đăng ký lại.',
      });
      return;
    }

    const provider: OAuthProvider = pending.provider === 'zalo' ? 'zalo' : 'google';
    const providerLabel = provider === 'google' ? 'Google' : 'Zalo';
    const metaField = provider === 'google' ? 'google_id' : 'zalo_id';

    const body = await readJsonBody<{
      phone?: string;
      password?: string;
      confirmPassword?: string;
    }>(req);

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

    let authEmail = '';
    let username = '';
    let displayPhone = '';
    let canonicalDigits = '';
    let googleEmail = '';

    if (provider === 'google') {
      googleEmail = (pending.email || '').trim().toLowerCase();
      if (!googleEmail || !googleEmail.includes('@')) {
        sendJson(res, 400, {
          error: 'Không lấy được địa chỉ Gmail từ tài khoản Google. Vui lòng thử lại.',
        });
        return;
      }
      authEmail = googleEmail;
      username = googleEmail;
    } else {
      const phoneInfo = normalizePhoneNumber(typeof body.phone === 'string' ? body.phone : '');
      if (!phoneInfo.valid) {
        sendJson(res, 400, { error: phoneInfo.error || 'Số điện thoại không hợp lệ.' });
        return;
      }
      authEmail = phoneInfo.syntheticEmail;
      username = phoneInfo.displayPhone;
      displayPhone = phoneInfo.displayPhone;
      canonicalDigits = phoneInfo.canonicalDigits;
    }

    const supabaseAdmin = getSupabaseAdmin(config);

    const existingByProvider = await findUserByProviderId(
      supabaseAdmin,
      provider,
      pending.providerId
    );
    if (existingByProvider) {
      appendSetCookies(res, [clearCookieHeader(req, COOKIE_SIGNUP)]);
      sendJson(res, 409, {
        error: `Tài khoản ${providerLabel} này đã được đăng ký trước đó. Vui lòng chuyển sang Đăng nhập.`,
      });
      return;
    }

    const { data: createdData, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: authEmail,
      password,
      email_confirm: true,
      app_metadata: {
        provider,
        providers: [provider, provider === 'google' ? 'password' : 'phone_password'],
        role: 'normal',
        username,
        [metaField]: pending.providerId,
        ...(googleEmail ? { google_email: googleEmail } : {}),
        ...(displayPhone ? { phone: displayPhone, phone_canonical: canonicalDigits } : {}),
      },
      user_metadata: {
        role: 'normal',
        username,
        [metaField]: pending.providerId,
        ...(googleEmail ? { google_email: googleEmail } : {}),
        ...(displayPhone ? { phone: displayPhone } : {}),
        full_name: pending.name,
        avatar_url: pending.avatar,
      },
    });

    if (createErr) {
      const msg = createErr.message.toLowerCase();
      if (msg.includes('already') || msg.includes('exists') || msg.includes('duplicate')) {
        sendJson(res, 409, {
          error:
            provider === 'google'
              ? 'Địa chỉ Gmail này đã được đăng ký trước đó. Vui lòng chuyển sang Đăng nhập.'
              : 'Số điện thoại này đã được sử dụng. Vui lòng nhập số điện thoại khác hoặc đăng nhập.',
        });
        return;
      }
      sendJson(res, 400, { error: `Không thể tạo tài khoản: ${createErr.message}` });
      return;
    }

    if (createdData?.user) {
      await syncPublicUserRow(supabaseAdmin, createdData.user);
    }

    const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: authEmail,
    });

    const sessionMarker = sealPayload(
      {
        provider,
        providerId: pending.providerId,
        accessToken: pending.accessToken,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
      },
      config.cookieSecret
    );

    if (!linkErr && linkData?.properties?.hashed_token) {
      const supabasePublic = getSupabasePublic(config);
      const { data: otpData, error: otpErr } = await supabasePublic.auth.verifyOtp({
        token_hash: linkData.properties.hashed_token,
        type: 'email',
      });

      if (!otpErr && otpData?.session) {
        appendSetCookies(res, [
          clearCookieHeader(req, COOKIE_SIGNUP),
          serializeCookie(req, COOKIE_OAUTH_SESSION, sessionMarker, 7 * 24 * 60 * 60),
          buildSupabaseSessionCookie(
            req,
            otpData.session.access_token,
            otpData.session.refresh_token,
            config.cookieSecret
          ),
        ]);

        sendJson(res, 200, {
          status: 'created',
          username,
          accessToken: otpData.session.access_token,
          email: authEmail,
        });
        return;
      }
    }

    appendSetCookies(res, [
      clearCookieHeader(req, COOKIE_SIGNUP),
      serializeCookie(req, COOKIE_OAUTH_SESSION, sessionMarker, 7 * 24 * 60 * 60),
    ]);

    sendJson(res, 200, {
      status: 'created_login_required',
      username,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi hoàn tất đăng ký tài khoản.';
    sendJson(res, 500, { error: message });
  }
}
