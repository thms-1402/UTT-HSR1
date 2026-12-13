import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

export type OAuthProvider = 'google' | 'zalo';
export type UserRole = 'normal' | 'admin';

export const COOKIE_PKCE = 'hsr_oauth_pkce';
export const COOKIE_SIGNUP = 'hsr_oauth_signup';
export const COOKIE_OAUTH_SESSION = 'hsr_oauth_session';
export const COOKIE_SB_SESSION = 'hsr_sb_session';

const PKCE_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export interface ServerAuthConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  supabaseSecretKey: string;
  googleClientId: string;
  googleClientSecret: string;
  googleRedirectUri: string;
  zaloAppId: string;
  zaloAppSecret: string;
  zaloRedirectUri: string;
  zaloProfileRelayUrl: string;
  zaloRelaySecret: string;
  cookieSecret: string;
}

export function getServerConfig(): ServerAuthConfig {
  const supabaseUrl =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://dgxkiqgaevpkscconyvc.supabase.co';
  const supabasePublishableKey =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    'sb_publishable_hPbo1vvA70pkMO2EnAupRw_52olD1aU';
  const supabaseSecretKey = (process.env.SUPABASE_SECRET_KEY || '').trim();

  const googleClientId =
    process.env.GOOGLE_CLIENT_ID ||
    '526329828477-5fm1vec7dqmp4jl431dn5la3mvged91j.apps.googleusercontent.com';
  const googleClientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const googleRedirectUri =
    process.env.GOOGLE_REDIRECT_URI || 'https://utt-hsr1.vercel.app/auth/callback';

  const zaloAppId = process.env.ZALO_APP_ID || '2981304568317939249';
  const zaloAppSecret = (process.env.ZALO_APP_SECRET || '').trim();
  const zaloRedirectUri =
    process.env.ZALO_REDIRECT_URI || 'https://utt-hsr1.vercel.app/auth/callback';
  const zaloProfileRelayUrl = (process.env.ZALO_PROFILE_RELAY_URL || '').trim();
  const zaloRelaySecret = (process.env.ZALO_RELAY_SECRET || '').trim();

  const cookieSecret =
    process.env.AUTH_COOKIE_SECRET ||
    `${supabaseSecretKey}:${googleClientSecret}:${zaloAppSecret}`;

  return {
    supabaseUrl,
    supabasePublishableKey,
    supabaseSecretKey,
    googleClientId,
    googleClientSecret,
    googleRedirectUri,
    zaloAppId,
    zaloAppSecret,
    zaloRedirectUri,
    zaloProfileRelayUrl,
    zaloRelaySecret,
    cookieSecret,
  };
}

export function assertCookieSecret(config: ServerAuthConfig): void {
  if (!config.supabaseSecretKey && !process.env.AUTH_COOKIE_SECRET) {
    throw new Error('Thiếu biến môi trường SUPABASE_SECRET_KEY trên máy chủ.');
  }
}

export function assertProviderConfig(
  config: ServerAuthConfig,
  provider: OAuthProvider
): void {
  if (provider === 'google' && !config.googleClientSecret) {
    throw new Error('Thiếu biến môi trường GOOGLE_CLIENT_SECRET trên máy chủ.');
  }
  if (provider === 'zalo' && !config.zaloAppSecret) {
    throw new Error('Thiếu biến môi trường ZALO_APP_SECRET trên máy chủ.');
  }
}

export function getSupabaseAdmin(config: ServerAuthConfig): SupabaseClient {
  if (!config.supabaseSecretKey) {
    throw new Error('Thiếu biến môi trường SUPABASE_SECRET_KEY trên máy chủ.');
  }
  return createClient(config.supabaseUrl, config.supabaseSecretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

export function getSupabasePublic(config: ServerAuthConfig): SupabaseClient {
  return createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

export interface NormalizedPhone {
  valid: boolean;
  displayPhone: string;
  canonicalDigits: string;
  syntheticEmail: string;
  error?: string;
}

/** Normalizes VN/international phone numbers so 09xx, +849xx, and 849xx map identically. */
export function normalizePhoneNumber(rawInput: string): NormalizedPhone {
  const cleaned = rawInput.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) {
    return {
      valid: false,
      displayPhone: '',
      canonicalDigits: '',
      syntheticEmail: '',
      error: 'Vui lòng nhập số điện thoại.',
    };
  }

  let displayPhone = '';
  let canonicalDigits = '';

  const vnLocalMatch = /^0(\d{8,10})$/.exec(cleaned);
  const vnIntlMatch = /^(?:\+?84)(\d{8,10})$/.exec(cleaned);

  if (vnLocalMatch) {
    displayPhone = `0${vnLocalMatch[1]}`;
    canonicalDigits = `84${vnLocalMatch[1]}`;
  } else if (vnIntlMatch) {
    displayPhone = `0${vnIntlMatch[1]}`;
    canonicalDigits = `84${vnIntlMatch[1]}`;
  } else if (/^\+?\d{9,15}$/.test(cleaned)) {
    canonicalDigits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
    displayPhone = cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
  } else {
    return {
      valid: false,
      displayPhone: '',
      canonicalDigits: '',
      syntheticEmail: '',
      error: 'Số điện thoại không hợp lệ (cần 9–15 chữ số, ví dụ: 0912345678).',
    };
  }

  return {
    valid: true,
    displayPhone,
    canonicalDigits,
    syntheticEmail: `p${canonicalDigits}@utt-hsr1.vercel.app`,
  };
}

/** Generates a 43-char [A-Za-z0-9] PKCE verifier, SHA-256 base64url challenge, and CSRF state. */
export function generatePkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
  state: string;
} {
  let codeVerifier = '';
  for (let i = 0; i < 43; i++) {
    codeVerifier += PKCE_CHARSET[crypto.randomInt(0, PKCE_CHARSET.length)];
  }
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier, 'ascii')
    .digest('base64url');
  const state = crypto.randomBytes(24).toString('base64url');
  return { codeVerifier, codeChallenge, state };
}

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

export function sealPayload(payload: object, secret: string): string {
  const key = deriveAesKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function unsealPayload<T extends { exp?: number }>(
  token: string | undefined,
  secret: string
): T | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const encrypted = Buffer.from(dataB64, 'base64url');
    const key = deriveAesKey(secret);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as T;
    if (typeof parsed.exp === 'number' && parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isSecureRequest(req: IncomingMessage): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (proto === 'https') return true;
  const host = String(req.headers.host || '').toLowerCase();
  if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) return false;
  return Boolean(process.env.VERCEL);
}

export function serializeCookie(
  req: IncomingMessage,
  name: string,
  value: string,
  maxAgeSeconds: number
): string {
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure');
  }
  return attrs.join('; ');
}

export function clearCookieHeader(req: IncomingMessage, name: string): string {
  return serializeCookie(req, name, '', 0);
}

export function appendSetCookies(res: ServerResponse, cookies: string[]): void {
  const existing = res.getHeader('Set-Cookie');
  const existingList = Array.isArray(existing)
    ? existing.map(String)
    : existing
      ? [String(existing)]
      : [];
  res.setHeader('Set-Cookie', [...existingList, ...cookies]);
}

export type VercelRequestLike = IncomingMessage & {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
};

export async function readJsonBody<T extends Record<string, unknown>>(
  req: VercelRequestLike
): Promise<T> {
  if (req.body && typeof req.body === 'object') {
    return req.body as T;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body) as T;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

export function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export async function findUserByProviderId(
  adminClient: SupabaseClient,
  provider: OAuthProvider,
  providerId: string
): Promise<User | null> {
  const metaField = provider === 'google' ? 'google_id' : 'zalo_id';
  let page = 1;
  const perPage = 1000;
  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`Lỗi truy vấn người dùng Supabase: ${error.message}`);
    }
    const users = data?.users || [];
    const match = users.find((u) => String(u.app_metadata?.[metaField] ?? '') === providerId);
    if (match) return match;
    if (users.length < perPage) return null;
    page += 1;
  }
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isMissingSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42501' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('permission denied')
  );
}

export function resolveUserRoleFromAuthUser(user: User): UserRole {
  return String(user.app_metadata?.role || '') === 'admin' ? 'admin' : 'normal';
}

export function resolveUsernameFromAuthUser(user: User): string {
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  const userMeta = (user.user_metadata || {}) as Record<string, unknown>;
  return String(
    appMeta.username ||
      userMeta.username ||
      appMeta.phone ||
      userMeta.phone ||
      appMeta.google_email ||
      userMeta.google_email ||
      user.email ||
      user.id
  );
}

export async function syncPublicUserRow(
  adminClient: SupabaseClient,
  user: User
): Promise<void> {
  try {
    const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
    const userMeta = (user.user_metadata || {}) as Record<string, unknown>;
    const role = resolveUserRoleFromAuthUser(user);
    const provider: OAuthProvider = String(appMeta.provider || '') === 'zalo' ? 'zalo' : 'google';
    const username = resolveUsernameFromAuthUser(user);

    // Preserve an existing admin promotion in public.users if present
    const { data: existing, error: selErr } = await adminClient
      .from('users')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();

    if (selErr && isMissingSchemaError(selErr)) {
      return;
    }

    const effectiveRole: UserRole =
      existing?.role === 'admin' || role === 'admin' ? 'admin' : 'normal';

    await adminClient.from('users').upsert(
      {
        id: user.id,
        username,
        role: effectiveRole,
        auth_provider: provider,
        full_name: String(userMeta.full_name || ''),
        avatar_url: String(userMeta.avatar_url || ''),
        phone: String(appMeta.phone || userMeta.phone || ''),
        email: String(appMeta.google_email || userMeta.google_email || (user.email || '')),
      },
      { onConflict: 'id' }
    );
  } catch {
    // Best-effort sync; do not block authentication if schema.sql is not yet applied
  }
}

export interface SupabaseSessionCookiePayload {
  accessToken: string;
  refreshToken: string;
  exp: number;
}

export function buildSupabaseSessionCookie(
  req: IncomingMessage,
  accessToken: string,
  refreshToken: string,
  secret: string
): string {
  const sealed = sealPayload(
    {
      accessToken,
      refreshToken,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    },
    secret
  );
  return serializeCookie(req, COOKIE_SB_SESSION, sealed, 7 * 24 * 60 * 60);
}

export interface AuthenticatedRequestContext {
  user: User;
  role: UserRole;
  username: string;
  fullName: string;
  accessToken: string;
  refreshedCookieHeader?: string;
}

export async function authenticateRequestUser(
  req: IncomingMessage,
  adminClient: SupabaseClient,
  config?: ServerAuthConfig
): Promise<AuthenticatedRequestContext | null> {
  const authHeader = String(req.headers.authorization || '');
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  let token = match?.[1]?.trim() || '';
  let refreshToken = '';
  let refreshedCookieHeader: string | undefined;

  if (config?.cookieSecret) {
    const cookies = parseCookies(req);
    const cookiePayload = unsealPayload<SupabaseSessionCookiePayload>(
      cookies[COOKIE_SB_SESSION],
      config.cookieSecret
    );
    if (cookiePayload) {
      if (!token) token = cookiePayload.accessToken;
      refreshToken = cookiePayload.refreshToken;
    }
  }

  if (!token && !refreshToken) return null;

  let user: User | null = null;
  if (token) {
    const { data, error } = await adminClient.auth.getUser(token);
    if (!error && data?.user) {
      user = data.user;
    }
  }

  // If access token expired, refresh using Supabase Auth and rotate the HttpOnly cookie
  if (!user && refreshToken && config) {
    const supabasePublic = getSupabasePublic(config);
    const { data: refreshData, error: refreshErr } =
      await supabasePublic.auth.refreshSession({ refresh_token: refreshToken });
    if (!refreshErr && refreshData?.session && refreshData?.user) {
      user = refreshData.user;
      token = refreshData.session.access_token;
      if (config.cookieSecret) {
        refreshedCookieHeader = buildSupabaseSessionCookie(
          req,
          refreshData.session.access_token,
          refreshData.session.refresh_token,
          config.cookieSecret
        );
      }
    }
  }

  if (!user) return null;

  let role = resolveUserRoleFromAuthUser(user);
  let username = resolveUsernameFromAuthUser(user);

  const { data: profileRow, error: profileErr } = await adminClient
    .from('users')
    .select('role, username')
    .eq('id', user.id)
    .maybeSingle();

  if (!profileErr && profileRow) {
    if (profileRow.role === 'admin') role = 'admin';
    if (profileRow.username) username = String(profileRow.username);
  } else if (profileErr && !isMissingSchemaError(profileErr)) {
    // Ignore transient profile read error and rely on app_metadata
  }

  const userMeta = (user.user_metadata || {}) as Record<string, unknown>;
  const fullName = String(userMeta.full_name || username || 'Người dùng');

  return { user, role, username, fullName, accessToken: token, refreshedCookieHeader };
}
