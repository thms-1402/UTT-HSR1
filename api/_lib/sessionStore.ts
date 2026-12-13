import type { IncomingMessage } from 'node:http';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  COOKIE_LINK_ID,
  COOKIE_PKCE_ID,
  COOKIE_SESSION_ID,
  COOKIE_SIGNUP_ID,
  LEGACY_COOKIES,
  clearCookieHeader,
  getSupabasePublic,
  isMissingSchemaError,
  parseCookies,
  resolveUserRoleFromAuthUser,
  resolveUsernameFromAuthUser,
  sealPayload,
  serializeCookie,
  syncPublicUserRow,
  timingSafeEqualStr,
  unsealPayload,
  type OAuthIntent,
  type OAuthProvider,
  type ServerAuthConfig,
  type UserRole,
} from './authHelpers.js';
import {
  computeTempSessionTtlSeconds,
  getTempAccountForUser,
  isUserDisabled,
  validateTempAccountAccess,
} from './tempAccountHelpers.js';

const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const PKCE_TTL_SECONDS = 10 * 60;
const SIGNUP_TTL_SECONDS = 15 * 60;
const LINK_TTL_SECONDS = 15 * 60;

interface SessionCookieEnvelope {
  sid?: string;
  accessToken?: string;
  refreshToken?: string;
  oauthProvider?: OAuthProvider;
  oauthAccessToken?: string;
  exp: number;
}

interface PkceCookieEnvelope {
  fid?: string;
  provider?: OAuthProvider;
  state?: string;
  codeVerifier?: string;
  intent?: OAuthIntent;
  userId?: string;
  phone?: string;
  returnTo?: string;
  exp: number;
}

interface SignupCookieEnvelope {
  fid?: string;
  provider?: OAuthProvider;
  providerId?: string;
  email?: string;
  name?: string;
  avatar?: string;
  oauthAccessToken?: string;
  exp: number;
}

interface LinkCookieEnvelope {
  fid?: string;
  userId?: string;
  registeredProvider?: OAuthProvider;
  targetProvider?: OAuthProvider;
  username?: string;
  exp: number;
}

export interface StoredPkceFlow {
  provider: OAuthProvider;
  state: string;
  codeVerifier: string;
  intent: OAuthIntent;
  userId?: string;
  phone?: string;
  returnTo?: string;
}

export interface StoredSignupFlow {
  fid?: string;
  provider: OAuthProvider;
  providerId: string;
  email: string;
  name: string;
  avatar: string;
  oauthAccessToken: string;
}

export interface StoredLinkFlow {
  fid?: string;
  userId: string;
  registeredProvider: OAuthProvider;
  targetProvider: OAuthProvider;
  username: string;
}

export interface AuthenticatedSession {
  sessionId: string | null;
  user: User;
  role: UserRole;
  username: string;
  fullName: string;
  avatarUrl: string;
  phone: string;
  email: string;
  googleId: string;
  zaloId: string;
  isTemporary: boolean;
  accessToken: string;
  refreshedCookieHeader?: string;
}

export function buildClearAllAuthCookies(req: IncomingMessage): string[] {
  return [
    clearCookieHeader(req, COOKIE_SESSION_ID),
    clearCookieHeader(req, COOKIE_PKCE_ID),
    clearCookieHeader(req, COOKIE_SIGNUP_ID),
    clearCookieHeader(req, COOKIE_LINK_ID),
    ...LEGACY_COOKIES.map((name) => clearCookieHeader(req, name)),
  ];
}

export async function createAppSession(
  req: IncomingMessage,
  adminClient: SupabaseClient,
  config: ServerAuthConfig,
  params: {
    userId: string;
    accessToken: string;
    refreshToken: string;
    oauthProvider?: OAuthProvider;
    oauthAccessToken?: string;
    ttlSeconds?: number;
  }
): Promise<string> {
  const ttlSec = Math.max(30, Math.floor(params.ttlSeconds ?? SESSION_TTL_SECONDS));
  const expiresAtIso = new Date(Date.now() + ttlSec * 1000).toISOString();

  const { data, error } = await adminClient
    .from('app_sessions')
    .insert({
      user_id: params.userId,
      access_token: params.accessToken,
      refresh_token: params.refreshToken,
      oauth_provider: params.oauthProvider || '',
      oauth_access_token: params.oauthAccessToken || '',
      expires_at: expiresAtIso,
    })
    .select('id')
    .single();

  if (!error && data?.id) {
    const sealed = sealPayload(
      { sid: String(data.id), exp: Date.now() + ttlSec * 1000 },
      config.cookieSecret
    );
    return serializeCookie(req, COOKIE_SESSION_ID, sealed, ttlSec);
  }

  if (error && !isMissingSchemaError(error)) {
    throw new Error(`Không thể tạo phiên đăng nhập trong cơ sở dữ liệu: ${error.message}`);
  }

  // Fallback ONLY if app_sessions table is not yet created by schema.sql
  const sealedFallback = sealPayload(
    {
      accessToken: params.accessToken,
      refreshToken: params.refreshToken,
      oauthProvider: params.oauthProvider,
      oauthAccessToken: params.oauthAccessToken,
      exp: Date.now() + ttlSec * 1000,
    },
    config.cookieSecret
  );
  return serializeCookie(req, COOKIE_SESSION_ID, sealedFallback, ttlSec);
}

export async function resolveAppSession(
  req: IncomingMessage,
  adminClient: SupabaseClient,
  config: ServerAuthConfig
): Promise<AuthenticatedSession | null> {
  const authHeader = String(req.headers.authorization || '');
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  let bearerToken = bearerMatch?.[1]?.trim() || '';

  const cookies = parseCookies(req);
  const envelope = unsealPayload<SessionCookieEnvelope>(
    cookies[COOKIE_SESSION_ID],
    config.cookieSecret
  );

  let sessionId: string | null = envelope?.sid || null;
  let accessToken = bearerToken || envelope?.accessToken || '';
  let refreshToken = envelope?.refreshToken || '';

  if (sessionId) {
    const { data: dbSess, error: dbErr } = await adminClient
      .from('app_sessions')
      .select('id, user_id, access_token, refresh_token, expires_at, revoked_at')
      .eq('id', sessionId)
      .maybeSingle();

    if (dbErr && !isMissingSchemaError(dbErr)) {
      return null;
    }

    if (!dbErr) {
      if (!dbSess || dbSess.revoked_at) {
        return null;
      }
      if (new Date(dbSess.expires_at).getTime() <= Date.now()) {
        await adminClient
          .from('app_sessions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('id', sessionId);
        return null;
      }
      accessToken = String(dbSess.access_token || '');
      refreshToken = String(dbSess.refresh_token || '');
    }
  }

  if (!accessToken && !refreshToken) {
    return null;
  }

  let user: User | null = null;
  if (accessToken) {
    const { data, error } = await adminClient.auth.getUser(accessToken);
    if (!error && data?.user) {
      user = data.user;
    }
  }

  let refreshedCookieHeader: string | undefined;
  if (!user && refreshToken) {
    const supabasePublic = getSupabasePublic(config);
    const { data: refreshData, error: refreshErr } =
      await supabasePublic.auth.refreshSession({ refresh_token: refreshToken });

    if (refreshErr || !refreshData?.session || !refreshData?.user) {
      if (sessionId) {
        await adminClient
          .from('app_sessions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('id', sessionId);
      }
      return null;
    }

    user = refreshData.user;
    accessToken = refreshData.session.access_token;
    refreshToken = refreshData.session.refresh_token;

    if (sessionId) {
      const nextExpiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
      await adminClient
        .from('app_sessions')
        .update({
          access_token: accessToken,
          refresh_token: refreshToken,
          expires_at: nextExpiresAt,
        })
        .eq('id', sessionId);
    } else {
      refreshedCookieHeader = serializeCookie(
        req,
        COOKIE_SESSION_ID,
        sealPayload(
          {
            accessToken,
            refreshToken,
            oauthProvider: envelope?.oauthProvider,
            oauthAccessToken: envelope?.oauthAccessToken,
            exp: Date.now() + SESSION_TTL_SECONDS * 1000,
          },
          config.cookieSecret
        ),
        SESSION_TTL_SECONDS
      );
    }
  }

  if (!user) {
    return null;
  }

  let role = resolveUserRoleFromAuthUser(user);
  let username = resolveUsernameFromAuthUser(user);
  const userMeta = (user.user_metadata || {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;

  let fullName = String(userMeta.full_name || username || 'Người dùng');
  let avatarUrl = String(userMeta.avatar_url || '');
  let phone = String(appMeta.phone || userMeta.phone || '');
  let email = String(appMeta.google_email || userMeta.google_email || '');

  const { data: dbUser, error: dbUserErr } = await adminClient
    .from('users')
    .select('role, username, full_name, avatar_url, phone, email')
    .eq('id', user.id)
    .maybeSingle();

  if (!dbUserErr) {
    if (dbUser) {
      if (dbUser.role === 'admin') role = 'admin';
      if (dbUser.username) username = String(dbUser.username);
      if (dbUser.full_name) fullName = String(dbUser.full_name);
      if (dbUser.avatar_url) avatarUrl = String(dbUser.avatar_url);
      if (dbUser.phone) phone = String(dbUser.phone);
      if (dbUser.email) email = String(dbUser.email);
    } else {
      const synced = await syncPublicUserRow(adminClient, user);
      role = synced.role;
      if (synced.avatarUrl) avatarUrl = synced.avatarUrl;
    }
  }

  // Enforce disabled status and temporary account validity windows on every session check
  if (isUserDisabled(user)) {
    if (sessionId) {
      await adminClient
        .from('app_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', sessionId);
    }
    return null;
  }

  const tempRecord = await getTempAccountForUser(adminClient, user);
  if (tempRecord) {
    const tempCheck = validateTempAccountAccess(tempRecord);
    if (!tempCheck.ok) {
      if (sessionId) {
        await adminClient
          .from('app_sessions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('id', sessionId);
      }
      return null;
    }
    if (sessionId && refreshedCookieHeader === undefined) {
      // Keep session bounded by temp account's expires_at if refreshed
      void computeTempSessionTtlSeconds(tempRecord);
    }
  }

  return {
    sessionId,
    user,
    role,
    username,
    fullName,
    avatarUrl,
    phone,
    email,
    googleId: String(appMeta.google_id || userMeta.google_id || ''),
    zaloId: String(appMeta.zalo_id || userMeta.zalo_id || ''),
    isTemporary: Boolean(tempRecord),
    accessToken,
    refreshedCookieHeader,
  };
}

export async function revokeAppSession(
  req: IncomingMessage,
  adminClient: SupabaseClient | null,
  config: ServerAuthConfig
): Promise<void> {
  if (!config.cookieSecret) return;
  const cookies = parseCookies(req);

  const sessEnv = unsealPayload<SessionCookieEnvelope>(
    cookies[COOKIE_SESSION_ID],
    config.cookieSecret
  );
  const signupEnv = unsealPayload<SignupCookieEnvelope>(
    cookies[COOKIE_SIGNUP_ID],
    config.cookieSecret
  );
  const pkceEnv = unsealPayload<PkceCookieEnvelope>(
    cookies[COOKIE_PKCE_ID],
    config.cookieSecret
  );
  const linkEnv = unsealPayload<LinkCookieEnvelope>(
    cookies[COOKIE_LINK_ID],
    config.cookieSecret
  );

  let googleTokenToRevoke =
    (sessEnv?.oauthProvider === 'google' ? sessEnv.oauthAccessToken : '') ||
    (signupEnv?.provider === 'google' ? signupEnv.oauthAccessToken : '') ||
    '';

  if (adminClient) {
    if (sessEnv?.sid) {
      const { data: dbSess } = await adminClient
        .from('app_sessions')
        .select('oauth_provider, oauth_access_token')
        .eq('id', sessEnv.sid)
        .maybeSingle();

      if (dbSess?.oauth_provider === 'google' && dbSess.oauth_access_token) {
        googleTokenToRevoke = String(dbSess.oauth_access_token);
      }

      await adminClient
        .from('app_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', sessEnv.sid);
    }

    if (signupEnv?.fid) {
      const { data: dbSignup } = await adminClient
        .from('oauth_flows')
        .select('provider, oauth_access_token')
        .eq('id', signupEnv.fid)
        .maybeSingle();

      if (dbSignup?.provider === 'google' && dbSignup.oauth_access_token) {
        googleTokenToRevoke = String(dbSignup.oauth_access_token);
      }

      await adminClient
        .from('oauth_flows')
        .update({ consumed_at: new Date().toISOString() })
        .eq('id', signupEnv.fid);
    }

    if (pkceEnv?.fid) {
      await adminClient
        .from('oauth_flows')
        .update({ consumed_at: new Date().toISOString() })
        .eq('id', pkceEnv.fid);
    }

    if (linkEnv?.fid) {
      await adminClient
        .from('oauth_flows')
        .update({ consumed_at: new Date().toISOString() })
        .eq('id', linkEnv.fid);
    }
  }

  if (googleTokenToRevoke) {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: googleTokenToRevoke }).toString(),
    }).catch(() => undefined);
  }
}

export async function createOAuthPkceFlow(
  req: IncomingMessage,
  adminClient: SupabaseClient,
  config: ServerAuthConfig,
  flow: StoredPkceFlow
): Promise<string> {
  const expiresAtIso = new Date(Date.now() + PKCE_TTL_SECONDS * 1000).toISOString();

  const { data, error } = await adminClient
    .from('oauth_flows')
    .insert({
      flow_type: 'pkce',
      provider: flow.provider,
      state: flow.state,
      code_verifier: flow.codeVerifier,
      intent: flow.intent,
      user_id: flow.userId || null,
      phone: flow.phone || '',
      name: flow.returnTo || '',
      expires_at: expiresAtIso,
    })
    .select('id')
    .single();

  if (!error && data?.id) {
    const sealed = sealPayload(
      { fid: String(data.id), exp: Date.now() + PKCE_TTL_SECONDS * 1000 },
      config.cookieSecret
    );
    return serializeCookie(req, COOKIE_PKCE_ID, sealed, PKCE_TTL_SECONDS);
  }

  if (error && !isMissingSchemaError(error)) {
    throw new Error(`Không thể lưu phiên OAuth: ${error.message}`);
  }

  const fallback = sealPayload(
    { ...flow, exp: Date.now() + PKCE_TTL_SECONDS * 1000 },
    config.cookieSecret
  );
  return serializeCookie(req, COOKIE_PKCE_ID, fallback, PKCE_TTL_SECONDS);
}

export async function consumeOAuthPkceFlow(
  req: IncomingMessage,
  adminClient: SupabaseClient,
  config: ServerAuthConfig,
  stateParam: string
): Promise<StoredPkceFlow | null> {
  const cookies = parseCookies(req);
  const env = unsealPayload<PkceCookieEnvelope>(cookies[COOKIE_PKCE_ID], config.cookieSecret);
  if (!env) return null;

  if (env.fid) {
    const { data, error } = await adminClient
      .from('oauth_flows')
      .select('id, provider, state, code_verifier, intent, user_id, phone, name, expires_at, consumed_at')
      .eq('id', env.fid)
      .eq('flow_type', 'pkce')
      .maybeSingle();

    if (error && !isMissingSchemaError(error)) return null;
    if (!error) {
      if (!data || data.consumed_at) return null;
      await adminClient
        .from('oauth_flows')
        .update({ consumed_at: new Date().toISOString() })
        .eq('id', data.id);

      if (new Date(data.expires_at).getTime() <= Date.now()) return null;
      if (!timingSafeEqualStr(String(data.state), stateParam)) return null;

      const parsedIntent: OAuthIntent =
        data.intent === 'signup' ? 'signup' : data.intent === 'link' ? 'link' : 'signin';

      return {
        provider: data.provider === 'zalo' ? 'zalo' : 'google',
        state: String(data.state),
        codeVerifier: String(data.code_verifier),
        intent: parsedIntent,
        userId: data.user_id ? String(data.user_id) : undefined,
        phone: data.phone ? String(data.phone) : undefined,
        returnTo: data.name ? String(data.name) : undefined,
      };
    }
  }

  if (!env.state || !env.codeVerifier || !timingSafeEqualStr(env.state, stateParam)) {
    return null;
  }

  const fallbackIntent: OAuthIntent =
    env.intent === 'signup' ? 'signup' : env.intent === 'link' ? 'link' : 'signin';

  return {
    provider: env.provider === 'zalo' ? 'zalo' : 'google',
    state: env.state,
    codeVerifier: env.codeVerifier,
    intent: fallbackIntent,
    userId: env.userId,
    phone: env.phone,
    returnTo: env.returnTo,
  };
}

export async function createOAuthSignupFlow(
  req: IncomingMessage,
  adminClient: SupabaseClient,
  config: ServerAuthConfig,
  flow: Omit<StoredSignupFlow, 'fid'>
): Promise<string> {
  const expiresAtIso = new Date(Date.now() + SIGNUP_TTL_SECONDS * 1000).toISOString();

  const { data, error } = await adminClient
    .from('oauth_flows')
    .insert({
      flow_type: 'signup',
      provider: flow.provider,
      provider_id: flow.providerId,
      email: flow.email,
      name: flow.name,
      avatar: flow.avatar,
      oauth_access_token: flow.oauthAccessToken,
      expires_at: expiresAtIso,
    })
    .select('id')
    .single();

  if (!error && data?.id) {
    const sealed = sealPayload(
      { fid: String(data.id), exp: Date.now() + SIGNUP_TTL_SECONDS * 1000 },
      config.cookieSecret
    );
    return serializeCookie(req, COOKIE_SIGNUP_ID, sealed, SIGNUP_TTL_SECONDS);
  }

  if (error && !isMissingSchemaError(error)) {
    throw new Error(`Không thể lưu thông tin đăng ký tạm thời: ${error.message}`);
  }

  const fallback = sealPayload(
    { ...flow, exp: Date.now() + SIGNUP_TTL_SECONDS * 1000 },
    config.cookieSecret
  );
  return serializeCookie(req, COOKIE_SIGNUP_ID, fallback, SIGNUP_TTL_SECONDS);
}

export async function readOAuthSignupFlow(
  req: IncomingMessage,
  adminClient: SupabaseClient,
  config: ServerAuthConfig
): Promise<StoredSignupFlow | null> {
  const cookies = parseCookies(req);
  const env = unsealPayload<SignupCookieEnvelope>(cookies[COOKIE_SIGNUP_ID], config.cookieSecret);
  if (!env) return null;

  if (env.fid) {
    const { data, error } = await adminClient
      .from('oauth_flows')
      .select('id, provider, provider_id, email, name, avatar, oauth_access_token, expires_at, consumed_at')
      .eq('id', env.fid)
      .eq('flow_type', 'signup')
      .maybeSingle();

    if (error && !isMissingSchemaError(error)) return null;
    if (!error) {
      if (!data || data.consumed_at) return null;
      if (new Date(data.expires_at).getTime() <= Date.now()) return null;

      return {
        fid: String(data.id),
        provider: data.provider === 'zalo' ? 'zalo' : 'google',
        providerId: String(data.provider_id),
        email: String(data.email || ''),
        name: String(data.name || ''),
        avatar: String(data.avatar || ''),
        oauthAccessToken: String(data.oauth_access_token || ''),
      };
    }
  }

  if (!env.providerId) return null;

  return {
    provider: env.provider === 'zalo' ? 'zalo' : 'google',
    providerId: env.providerId,
    email: env.email || '',
    name: env.name || '',
    avatar: env.avatar || '',
    oauthAccessToken: env.oauthAccessToken || '',
  };
}

export async function markOAuthSignupFlowConsumed(
  adminClient: SupabaseClient,
  fid?: string
): Promise<void> {
  if (!fid) return;
  await adminClient
    .from('oauth_flows')
    .update({ consumed_at: new Date().toISOString() })
    .eq('id', fid);
}

export async function createOAuthLinkFlow(
  req: IncomingMessage,
  adminClient: SupabaseClient,
  config: ServerAuthConfig,
  flow: Omit<StoredLinkFlow, 'fid'>
): Promise<string> {
  const expiresAtIso = new Date(Date.now() + LINK_TTL_SECONDS * 1000).toISOString();

  const { data, error } = await adminClient
    .from('oauth_flows')
    .insert({
      flow_type: 'link',
      provider: flow.targetProvider,
      registered_provider: flow.registeredProvider,
      user_id: flow.userId,
      intent: 'link',
      email: flow.username,
      expires_at: expiresAtIso,
    })
    .select('id')
    .single();

  if (!error && data?.id) {
    const sealed = sealPayload(
      { fid: String(data.id), exp: Date.now() + LINK_TTL_SECONDS * 1000 },
      config.cookieSecret
    );
    return serializeCookie(req, COOKIE_LINK_ID, sealed, LINK_TTL_SECONDS);
  }

  if (error && !isMissingSchemaError(error)) {
    throw new Error(`Không thể lưu trạng thái tích hợp tài khoản: ${error.message}`);
  }

  const fallback = sealPayload(
    { ...flow, exp: Date.now() + LINK_TTL_SECONDS * 1000 },
    config.cookieSecret
  );
  return serializeCookie(req, COOKIE_LINK_ID, fallback, LINK_TTL_SECONDS);
}

export async function readOAuthLinkFlow(
  req: IncomingMessage,
  adminClient: SupabaseClient,
  config: ServerAuthConfig
): Promise<StoredLinkFlow | null> {
  const cookies = parseCookies(req);
  const env = unsealPayload<LinkCookieEnvelope>(cookies[COOKIE_LINK_ID], config.cookieSecret);
  if (!env) return null;

  if (env.fid) {
    const { data, error } = await adminClient
      .from('oauth_flows')
      .select('id, provider, registered_provider, user_id, email, expires_at, consumed_at')
      .eq('id', env.fid)
      .eq('flow_type', 'link')
      .maybeSingle();

    if (error && !isMissingSchemaError(error)) return null;
    if (!error) {
      if (!data || data.consumed_at || !data.user_id) return null;
      if (new Date(data.expires_at).getTime() <= Date.now()) return null;

      const targetProvider: OAuthProvider = data.provider === 'zalo' ? 'zalo' : 'google';
      const registeredProvider: OAuthProvider =
        data.registered_provider === 'zalo'
          ? 'zalo'
          : targetProvider === 'zalo'
            ? 'google'
            : 'zalo';

      return {
        fid: String(data.id),
        userId: String(data.user_id),
        registeredProvider,
        targetProvider,
        username: String(data.email || ''),
      };
    }
  }

  if (!env.userId) return null;

  const targetProvider: OAuthProvider = env.targetProvider === 'zalo' ? 'zalo' : 'google';
  const registeredProvider: OAuthProvider =
    env.registeredProvider === 'zalo'
      ? 'zalo'
      : targetProvider === 'zalo'
        ? 'google'
        : 'zalo';

  return {
    userId: env.userId,
    registeredProvider,
    targetProvider,
    username: env.username || '',
  };
}

export async function markOAuthLinkFlowConsumed(
  adminClient: SupabaseClient,
  fid?: string
): Promise<void> {
  if (!fid) return;
  await adminClient
    .from('oauth_flows')
    .update({ consumed_at: new Date().toISOString() })
    .eq('id', fid);
}
