import type { ServerResponse } from 'node:http';
import {
  COOKIE_PKCE,
  COOKIE_SIGNUP,
  COOKIE_ZALO_SESSION,
  appendSetCookies,
  clearCookieHeader,
  findUserByZaloId,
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

interface ZaloTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: string | number;
  error?: number;
  error_name?: string;
  error_reason?: string;
  error_description?: string;
}

interface ZaloProfileResponse {
  id?: string;
  name?: string;
  picture?: {
    data?: {
      url?: string;
    };
  };
  error?: number;
  message?: string;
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
      sendJson(res, 400, { error: 'Thiếu mã xác thực (code) hoặc tham số state từ Zalo.' });
      return;
    }

    const cookies = parseCookies(req);
    const pkce = unsealPayload<PkceCookiePayload>(cookies[COOKIE_PKCE], config.cookieSecret);

    // Clear one-time PKCE cookie immediately after reading
    appendSetCookies(res, [clearCookieHeader(req, COOKIE_PKCE)]);

    if (!pkce || !timingSafeEqualStr(pkce.state, state)) {
      sendJson(res, 400, {
        error: 'Phiên xác thực Zalo không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.',
      });
      return;
    }

    // Exchange authorization code + PKCE code_verifier for Zalo User Access Token v4
    const tokenForm = new URLSearchParams({
      app_id: config.zaloAppId,
      code,
      grant_type: 'authorization_code',
      code_verifier: pkce.codeVerifier,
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
      sendJson(res, 400, { error: `Xác thực Zalo thất bại: ${detail}` });
      return;
    }

    // Retrieve basic Zalo user profile (id, name, picture), optionally via a Vietnam-hosted relay
    const profileRes = config.zaloProfileRelayUrl
      ? await fetch(config.zaloProfileRelayUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(config.zaloRelaySecret
              ? { 'x-relay-secret': config.zaloRelaySecret }
              : {}),
          },
          body: JSON.stringify({ access_token: tokenJson.access_token }),
        })
      : await fetch('https://graph.zalo.me/v2.0/me?fields=id,name,picture', {
          method: 'GET',
          headers: {
            access_token: tokenJson.access_token,
          },
        });

    const rawProfileText = await profileRes.text();
    let profileJson: ZaloProfileResponse;
    try {
      profileJson = JSON.parse(rawProfileText) as ZaloProfileResponse;
    } catch {
      sendJson(res, 502, {
        error: `Phản hồi không hợp lệ từ dịch vụ lấy thông tin Zalo (HTTP ${profileRes.status}).`,
      });
      return;
    }

    if (!profileRes.ok || !profileJson.id || (profileJson.error && profileJson.error !== 0)) {
      sendJson(res, 400, {
        error: `Không lấy được thông tin tài khoản Zalo: ${profileJson.message || 'Lỗi không xác định'}`,
      });
      return;
    }

    const zaloId = String(profileJson.id);
    const zaloName = profileJson.name || 'Người dùng Zalo';
    const zaloAvatar = profileJson.picture?.data?.url || '';

    const supabaseAdmin = getSupabaseAdmin(config);
    const existingUser = await findUserByZaloId(supabaseAdmin, zaloId);

    if (pkce.intent === 'signin') {
      if (!existingUser || !existingUser.email) {
        // Enforce requirement: Do not let people log in through Zalo if they do not have an account
        sendJson(res, 404, {
          status: 'no_account',
          error:
            'Tài khoản Zalo này chưa được đăng ký. Hệ thống không cho phép đăng nhập bằng Zalo khi chưa tạo tài khoản.',
        });
        return;
      }

      // Sync latest Zalo profile display details while preserving existing phone & password
      await supabaseAdmin.auth.admin.updateUserById(existingUser.id, {
        user_metadata: {
          ...(existingUser.user_metadata || {}),
          full_name: zaloName,
          avatar_url: zaloAvatar,
          zalo_id: zaloId,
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
        { zaloId, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 },
        config.cookieSecret
      );
      appendSetCookies(res, [
        serializeCookie(req, COOKIE_ZALO_SESSION, sessionMarker, 7 * 24 * 60 * 60),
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
          'Tài khoản Zalo này đã được đăng ký trước đó. Vui lòng chuyển sang mục Đăng nhập.',
      });
      return;
    }

    // Direct first-time sign-up users to create their phone username & password
    const pendingSignup = sealPayload(
      {
        zaloId,
        zaloName,
        zaloAvatar,
        exp: Date.now() + 15 * 60 * 1000,
      },
      config.cookieSecret
    );

    appendSetCookies(res, [serializeCookie(req, COOKIE_SIGNUP, pendingSignup, 15 * 60)]);

    sendJson(res, 200, {
      status: 'needs_password',
      profile: {
        zaloName,
        zaloAvatar,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi xử lý xác thực Zalo.';
    sendJson(res, 500, { error: message });
  }
}
