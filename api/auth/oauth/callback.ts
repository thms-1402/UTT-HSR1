import type { ServerResponse } from 'node:http';
import {
  COOKIE_PKCE_ID,
  COOKIE_SIGNUP_ID,
  LEGACY_COOKIES,
  appendSetCookies,
  assertCookieSecret,
  assertProviderConfig,
  clearCookieHeader,
  findUserByProviderId,
  getServerConfig,
  getSupabaseAdmin,
  getSupabasePublic,
  readJsonBody,
  sendJson,
  syncPublicUserRow,
  type OAuthProvider,
  type ServerAuthConfig,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import {
  consumeOAuthPkceFlow,
  createAppSession,
  createOAuthSignupFlow,
} from '../../_lib/sessionStore.js';

interface VerifiedOAuthProfile {
  provider: OAuthProvider;
  providerId: string;
  email: string;
  name: string;
  avatar: string;
  accessToken: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfoResponse {
  sub?: string;
  name?: string;
  email?: string;
  picture?: string;
  error?: string;
  error_description?: string;
}

interface ZaloTokenResponse {
  access_token?: string;
  error_name?: string;
  error_reason?: string;
  error_description?: string;
}

interface ZaloProfileResponse {
  id?: string;
  name?: string;
  picture?: { data?: { url?: string } };
  error?: number;
  message?: string;
}

async function exchangeGoogleProfile(
  config: ServerAuthConfig,
  code: string,
  codeVerifier: string
): Promise<VerifiedOAuthProfile> {
  const tokenForm = new URLSearchParams({
    code,
    client_id: config.googleClientId,
    client_secret: config.googleClientSecret,
    redirect_uri: config.googleRedirectUri,
    grant_type: 'authorization_code',
    code_verifier: codeVerifier,
  });

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenForm.toString(),
  });
  const tokenJson = (await tokenRes.json()) as GoogleTokenResponse;
  if (!tokenRes.ok || !tokenJson.access_token) {
    const detail =
      tokenJson.error_description || tokenJson.error || 'Google từ chối cấp access token.';
    throw new Error(`Xác thực Google thất bại: ${detail}`);
  }

  const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    method: 'GET',
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const profileJson = (await profileRes.json()) as GoogleUserInfoResponse;
  if (!profileRes.ok || !profileJson.sub) {
    const detail = profileJson.error_description || profileJson.error || 'Lỗi không xác định';
    throw new Error(`Không lấy được thông tin tài khoản Google: ${detail}`);
  }

  const email = profileJson.email || '';
  return {
    provider: 'google',
    providerId: String(profileJson.sub),
    email,
    name: profileJson.name || email || 'Người dùng Google',
    avatar: profileJson.picture || '',
    accessToken: tokenJson.access_token,
  };
}

async function exchangeZaloProfile(
  config: ServerAuthConfig,
  code: string,
  codeVerifier: string
): Promise<VerifiedOAuthProfile> {
  const tokenForm = new URLSearchParams({
    app_id: config.zaloAppId,
    code,
    grant_type: 'authorization_code',
    code_verifier: codeVerifier,
  });

  const tokenRes = await fetch('https://oauth.zaloapp.com/v4/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      secret_key: config.zaloAppSecret,
    },
    body: tokenForm.toString(),
  });
  const tokenJson = (await tokenRes.json()) as ZaloTokenResponse;
  if (!tokenRes.ok || !tokenJson.access_token) {
    const detail =
      tokenJson.error_description ||
      tokenJson.error_reason ||
      tokenJson.error_name ||
      'Zalo từ chối cấp access token.';
    throw new Error(`Xác thực Zalo thất bại: ${detail}`);
  }

  const profileRes = config.zaloProfileRelayUrl
    ? await fetch(config.zaloProfileRelayUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.zaloRelaySecret ? { 'x-relay-secret': config.zaloRelaySecret } : {}),
        },
        body: JSON.stringify({ access_token: tokenJson.access_token }),
      })
    : await fetch('https://graph.zalo.me/v2.0/me?fields=id,name,picture', {
        method: 'GET',
        headers: { access_token: tokenJson.access_token },
      });

  const rawText = await profileRes.text();
  let profileJson: ZaloProfileResponse;
  try {
    profileJson = JSON.parse(rawText) as ZaloProfileResponse;
  } catch {
    throw new Error(
      `Phản hồi không hợp lệ từ dịch vụ lấy thông tin Zalo (HTTP ${profileRes.status}).`
    );
  }

  if (!profileRes.ok || !profileJson.id || (profileJson.error && profileJson.error !== 0)) {
    throw new Error(
      `Không lấy được thông tin tài khoản Zalo: ${profileJson.message || 'Lỗi không xác định'}`
    );
  }

  return {
    provider: 'zalo',
    providerId: String(profileJson.id),
    email: '',
    name: profileJson.name || 'Người dùng Zalo',
    avatar: profileJson.picture?.data?.url || '',
    accessToken: tokenJson.access_token,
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
    assertCookieSecret(config);

    const body = await readJsonBody<{ code?: string; state?: string }>(req);
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const state = typeof body.state === 'string' ? body.state.trim() : '';

    if (!code || !state) {
      sendJson(res, 400, { error: 'Thiếu mã xác thực (code) hoặc tham số state.' });
      return;
    }

    const supabaseAdmin = getSupabaseAdmin(config);
    const pkce = await consumeOAuthPkceFlow(req, supabaseAdmin, config, state);

    appendSetCookies(res, [clearCookieHeader(req, COOKIE_PKCE_ID)]);

    if (!pkce) {
      sendJson(res, 400, {
        error: 'Phiên xác thực OAuth không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.',
      });
      return;
    }

    const provider: OAuthProvider = pkce.provider === 'zalo' ? 'zalo' : 'google';
    const providerLabel = provider === 'google' ? 'Google' : 'Zalo';
    assertProviderConfig(config, provider);

    let profile: VerifiedOAuthProfile;
    try {
      profile =
        provider === 'google'
          ? await exchangeGoogleProfile(config, code, pkce.codeVerifier)
          : await exchangeZaloProfile(config, code, pkce.codeVerifier);
    } catch (exchangeErr) {
      sendJson(res, 400, {
        error: exchangeErr instanceof Error ? exchangeErr.message : 'Xác thực OAuth thất bại.',
      });
      return;
    }

    const existingUser = await findUserByProviderId(
      supabaseAdmin,
      provider,
      profile.providerId
    );

    if (pkce.intent === 'signin') {
      if (!existingUser || !existingUser.email) {
        // Enforce requirement: Do not let people log in through OAuth if they do not have an account
        sendJson(res, 404, {
          status: 'no_account',
          provider,
          error: `Tài khoản ${providerLabel} này chưa được đăng ký. Hệ thống không cho phép đăng nhập bằng ${providerLabel} khi chưa tạo tài khoản.`,
        });
        return;
      }

      const metaField = provider === 'google' ? 'google_id' : 'zalo_id';
      const { data: updatedUser } = await supabaseAdmin.auth.admin.updateUserById(
        existingUser.id,
        {
          app_metadata: {
            ...(existingUser.app_metadata || {}),
            [metaField]: profile.providerId,
            ...(profile.email ? { google_email: profile.email } : {}),
          },
          user_metadata: {
            ...(existingUser.user_metadata || {}),
            full_name: profile.name,
            avatar_url: profile.avatar,
            [metaField]: profile.providerId,
            ...(profile.email ? { google_email: profile.email } : {}),
          },
        }
      );
      await syncPublicUserRow(supabaseAdmin, updatedUser?.user || existingUser);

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

      const supabasePublic = getSupabasePublic(config);
      const { data: otpData, error: otpErr } = await supabasePublic.auth.verifyOtp({
        token_hash: linkData.properties.hashed_token,
        type: 'email',
      });

      if (otpErr || !otpData?.session) {
        sendJson(res, 500, {
          error: `Không thể kích hoạt phiên Supabase: ${otpErr?.message || 'Lỗi xác thực.'}`,
        });
        return;
      }

      const sessionCookie = await createAppSession(req, supabaseAdmin, config, {
        userId: existingUser.id,
        accessToken: otpData.session.access_token,
        refreshToken: otpData.session.refresh_token,
        oauthProvider: provider,
        oauthAccessToken: profile.accessToken,
      });

      appendSetCookies(res, [
        clearCookieHeader(req, COOKIE_SIGNUP_ID),
        ...LEGACY_COOKIES.map((name) => clearCookieHeader(req, name)),
        sessionCookie,
      ]);

      sendJson(res, 200, {
        status: 'authenticated',
        provider,
        accessToken: otpData.session.access_token,
        email: existingUser.email,
      });
      return;
    }

    // intent === 'signup'
    if (existingUser) {
      sendJson(res, 409, {
        status: 'already_registered',
        provider,
        error: `Tài khoản ${providerLabel} này đã được đăng ký trước đó. Vui lòng chuyển sang mục Đăng nhập.`,
      });
      return;
    }

    const signupCookie = await createOAuthSignupFlow(req, supabaseAdmin, config, {
      provider,
      providerId: profile.providerId,
      email: profile.email,
      name: profile.name,
      avatar: profile.avatar,
      oauthAccessToken: profile.accessToken,
    });

    appendSetCookies(res, [signupCookie]);

    sendJson(res, 200, {
      status: 'needs_password',
      provider,
      profile: {
        provider,
        name: profile.name,
        email: profile.email,
        avatar: profile.avatar,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi xử lý xác thực OAuth.';
    sendJson(res, 500, { error: message });
  }
}
