import type { ServerResponse } from 'node:http';
import {
  COOKIE_SIGNUP_ID,
  appendSetCookies,
  assertCookieSecret,
  clearCookieHeader,
  findConflictingUserByContact,
  findUserByProviderId,
  getServerConfig,
  getSupabaseAdmin,
  normalizePhoneNumber,
  readJsonBody,
  sendJson,
  syncPublicUserRow,
  type OAuthProvider,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import {
  createOAuthLinkFlow,
  markOAuthSignupFlowConsumed,
  readOAuthSignupFlow,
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
    const pending = await readOAuthSignupFlow(req, supabaseAdmin, config);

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

    const existingByProvider = await findUserByProviderId(
      supabaseAdmin,
      provider,
      pending.providerId
    );
    if (existingByProvider) {
      await markOAuthSignupFlowConsumed(supabaseAdmin, pending.fid);
      appendSetCookies(res, [clearCookieHeader(req, COOKIE_SIGNUP_ID)]);
      sendJson(res, 409, {
        error: `Tài khoản ${providerLabel} này đã được đăng ký trước đó. Vui lòng chuyển sang Đăng nhập.`,
      });
      return;
    }

    const contactConflict = await findConflictingUserByContact(supabaseAdmin, {
      excludeUserId: '',
      email: googleEmail || undefined,
      displayPhone: displayPhone || undefined,
      canonicalDigits: canonicalDigits || undefined,
    });
    if (contactConflict) {
      sendJson(res, 409, {
        error:
          provider === 'google'
            ? 'Địa chỉ Gmail này đã được sử dụng trước đó. Vui lòng chuyển sang Đăng nhập.'
            : 'Số điện thoại này đã được sử dụng. Vui lòng nhập số điện thoại khác hoặc đăng nhập.',
      });
      return;
    }

    const { data: createdData, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: authEmail,
      password,
      email_confirm: true,
      app_metadata: {
        provider,
        registered_provider: provider,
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

    if (createErr || !createdData?.user) {
      const msg = (createErr?.message || '').toLowerCase();
      if (msg.includes('already') || msg.includes('exists') || msg.includes('duplicate')) {
        sendJson(res, 409, {
          error:
            provider === 'google'
              ? 'Địa chỉ Gmail này đã được đăng ký trước đó. Vui lòng chuyển sang Đăng nhập.'
              : 'Số điện thoại này đã được sử dụng. Vui lòng nhập số điện thoại khác hoặc đăng nhập.',
        });
        return;
      }
      sendJson(res, 400, {
        error: `Không thể tạo tài khoản: ${createErr?.message || 'Lỗi không xác định'}`,
      });
      return;
    }

    await syncPublicUserRow(supabaseAdmin, createdData.user);
    await markOAuthSignupFlowConsumed(supabaseAdmin, pending.fid);

    const targetProvider: OAuthProvider = provider === 'zalo' ? 'google' : 'zalo';
    const linkCookie = await createOAuthLinkFlow(req, supabaseAdmin, config, {
      userId: createdData.user.id,
      registeredProvider: provider,
      targetProvider,
      username,
    });

    appendSetCookies(res, [clearCookieHeader(req, COOKIE_SIGNUP_ID), linkCookie]);

    sendJson(res, 200, {
      status: 'needs_link_offer',
      registeredProvider: provider,
      targetProvider,
      username,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi hoàn tất đăng ký tài khoản.';
    sendJson(res, 500, { error: message });
  }
}
