import type { ServerResponse } from 'node:http';
import {
  COOKIE_GOOGLE_SESSION,
  COOKIE_PKCE,
  COOKIE_SIGNUP,
  appendSetCookies,
  clearCookieHeader,
  findUserByGoogleId,
  getServerConfig,
  getSupabaseAdmin,
  parseCookies,
  readJsonBody,
  sealPayload,
  sendJson,
  serializeCookie,
  timingSafeEqualStr,
  unsealPayload,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';

interface PkceCookiePayload {
  state: string;
  codeVerifier: string;
  intent: 'signin' | 'signup';
  exp: number;
}

interface GoogleTokenResponse {
  access_token?: string;
  id_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfoResponse {
  sub?: string;
  name?: string;
  email?: string;
  email_verified?: boolean;
  picture?: string;
  error?: string;
  error_description?: string;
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
    const body = await readJsonBody<{ code?: string; state?: string }>(req);
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const state = typeof body.state === 'string' ? body.state.trim() : '';

    if (!code || !state) {
      sendJson(res, 400, { error: 'Thiếu mã xác thực (code) hoặc tham số state từ Google.' });
      return;
    }

    const cookies = parseCookies(req);
    const pkce = unsealPayload<PkceCookiePayload>(cookies[COOKIE_PKCE], config.cookieSecret);

    // Clear one-time PKCE cookie immediately after reading
    appendSetCookies(res, [clearCookieHeader(req, COOKIE_PKCE)]);

    if (!pkce || !timingSafeEqualStr(pkce.state, state)) {
      sendJson(res, 400, {
        error: 'Phiên xác thực Google không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.',
      });
      return;
    }

    // Exchange authorization code + PKCE code_verifier for Google OAuth 2.0 access token
    const tokenForm = new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: config.googleRedirectUri,
      grant_type: 'authorization_code',
      code_verifier: pkce.codeVerifier,
    });

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: tokenForm.toString(),
    });

    const tokenJson = (await tokenRes.json()) as GoogleTokenResponse;
    if (!tokenRes.ok || !tokenJson.access_token) {
      const detail =
        tokenJson.error_description || tokenJson.error || 'Google từ chối cấp access token.';
      sendJson(res, 400, { error: `Xác thực Google thất bại: ${detail}` });
      return;
    }

    // Retrieve verified Google user profile via OpenID Connect UserInfo endpoint
    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
      },
    });

    const profileJson = (await profileRes.json()) as GoogleUserInfoResponse;
    if (!profileRes.ok || !profileJson.sub) {
      const detail =
        profileJson.error_description || profileJson.error || 'Lỗi không xác định';
      sendJson(res, 400, {
        error: `Không lấy được thông tin tài khoản Google: ${detail}`,
      });
      return;
    }

    const googleId = String(profileJson.sub);
    const googleEmail = profileJson.email || '';
    const googleName = profileJson.name || googleEmail || 'Người dùng Google';
    const googleAvatar = profileJson.picture || '';

    const supabaseAdmin = getSupabaseAdmin(config);
    const existingUser = await findUserByGoogleId(supabaseAdmin, googleId);

    if (pkce.intent === 'signin') {
      if (!existingUser || !existingUser.email) {
        // Enforce requirement: Do not let people log in through Google if they do not have an account
        sendJson(res, 404, {
          status: 'no_account',
          error:
            'Tài khoản Google này chưa được đăng ký. Hệ thống không cho phép đăng nhập bằng Google khi chưa tạo tài khoản.',
        });
        return;
      }

      // Sync latest Google profile display details while preserving existing phone & password
      await supabaseAdmin.auth.admin.updateUserById(existingUser.id, {
        user_metadata: {
          ...(existingUser.user_metadata || {}),
          full_name: googleName,
          avatar_url: googleAvatar,
          google_id: googleId,
          google_email: googleEmail,
        },
      });

      const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email: existingUser.email,
      });

      if (linkErr || !linkData?.properties?.hashed_token) {
        sendJson(res, 500, {
          error: `Không thể tạo phiên đăng nhập Supabase: ${linkErr?.message || 'Thiếu token xác thực.'}`,
        });
        return;
      }

      const sessionMarker = sealPayload(
        {
          googleId,
          accessToken: tokenJson.access_token,
          exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
        },
        config.cookieSecret
      );
      appendSetCookies(res, [
        serializeCookie(req, COOKIE_GOOGLE_SESSION, sessionMarker, 7 * 24 * 60 * 60),
      ]);

      sendJson(res, 200, {
        status: 'authenticated',
        tokenHash: linkData.properties.hashed_token,
        email: existingUser.email,
      });
      return;
    }

    // intent === 'signup'
    if (existingUser) {
      sendJson(res, 409, {
        status: 'already_registered',
        error:
          'Tài khoản Google này đã được đăng ký trước đó. Vui lòng chuyển sang mục Đăng nhập.',
      });
      return;
    }

    // Direct first-time sign-up users to create their phone username & password
    const pendingSignup = sealPayload(
      {
        googleId,
        googleEmail,
        googleName,
        googleAvatar,
        googleAccessToken: tokenJson.access_token,
        exp: Date.now() + 15 * 60 * 1000,
      },
      config.cookieSecret
    );

    appendSetCookies(res, [serializeCookie(req, COOKIE_SIGNUP, pendingSignup, 15 * 60)]);

    sendJson(res, 200, {
      status: 'needs_password',
      profile: {
        googleName,
        googleEmail,
        googleAvatar,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi xử lý xác thực Google.';
    sendJson(res, 500, { error: message });
  }
}
