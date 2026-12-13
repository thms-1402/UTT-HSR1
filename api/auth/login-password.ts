import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  assertCookieSecret,
  buildSupabaseSessionCookie,
  getServerConfig,
  getSupabaseAdmin,
  getSupabasePublic,
  normalizePhoneNumber,
  readJsonBody,
  sendJson,
  syncPublicUserRow,
  type VercelRequestLike,
} from '../_lib/authHelpers.js';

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

    const body = await readJsonBody<{
      identifier?: string;
      phone?: string;
      password?: string;
    }>(req);

    const rawIdentifier =
      typeof body.identifier === 'string'
        ? body.identifier.trim()
        : typeof body.phone === 'string'
          ? body.phone.trim()
          : '';

    if (!rawIdentifier) {
      sendJson(res, 400, { error: 'Vui lòng nhập số điện thoại hoặc Gmail.' });
      return;
    }

    let loginEmail = '';
    if (rawIdentifier.includes('@')) {
      const normalizedEmail = rawIdentifier.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        sendJson(res, 400, { error: 'Địa chỉ email/Gmail không hợp lệ.' });
        return;
      }
      loginEmail = normalizedEmail;
    } else {
      const phoneInfo = normalizePhoneNumber(rawIdentifier);
      if (!phoneInfo.valid) {
        sendJson(res, 400, { error: phoneInfo.error || 'Số điện thoại không hợp lệ.' });
        return;
      }
      loginEmail = phoneInfo.syntheticEmail;
    }

    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) {
      sendJson(res, 400, { error: 'Vui lòng nhập mật khẩu.' });
      return;
    }

    const supabasePublic = getSupabasePublic(config);
    const { data, error } = await supabasePublic.auth.signInWithPassword({
      email: loginEmail,
      password,
    });

    if (error || !data?.session || !data?.user) {
      sendJson(res, 401, {
        error: 'Thông tin đăng nhập hoặc mật khẩu không chính xác.',
      });
      return;
    }

    const supabaseAdmin = getSupabaseAdmin(config);
    await syncPublicUserRow(supabaseAdmin, data.user);

    appendSetCookies(res, [
      buildSupabaseSessionCookie(
        req,
        data.session.access_token,
        data.session.refresh_token,
        config.cookieSecret
      ),
    ]);

    sendJson(res, 200, {
      status: 'authenticated',
      accessToken: data.session.access_token,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi đăng nhập hệ thống.';
    sendJson(res, 500, { error: message });
  }
}
