import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

export type OAuthProvider = 'google' | 'zalo';
export type UserRole = 'normal' | 'admin';

export const COOKIE_SESSION_ID = 'hsr_sid';
export const COOKIE_PKCE_ID = 'hsr_pkce';
export const COOKIE_SIGNUP_ID = 'hsr_signup';
export const COOKIE_LINK_ID = 'hsr_link';

export type OAuthIntent = 'signin' | 'signup' | 'link';

// Legacy cookie names cleared during logout for clean migration
export const LEGACY_COOKIES = [
  'hsr_oauth_pkce',
  'hsr_oauth_signup',
  'hsr_oauth_session',
  'hsr_sb_session',
];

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
    throw new Error('Máy chủ xác thực chưa được cấu hình đầy đủ.');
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
    throw new Error('Máy chủ dữ liệu chưa được cấu hình đầy đủ.');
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

export function extractSubPath(req: VercelRequestLike, basePrefix: string): string {
  const url = new URL(req.url || '/', 'http://localhost');
  if (!req.query) {
    const q: Record<string, string | string[]> = {};
    url.searchParams.forEach((v, k) => {
      if (k !== '__path') q[k] = v;
    });
    req.query = q;
  }
  const rawParam = req.query?.__path ?? url.searchParams.get('__path');
  if (typeof rawParam === 'string' && rawParam.trim()) {
    return rawParam.replace(/^\/+|\/+$/g, '');
  }
  if (Array.isArray(rawParam) && rawParam.length > 0) {
    return rawParam.join('/').replace(/^\/+|\/+$/g, '');
  }
  const pathname = url.pathname.replace(/\/+$/, '');
  if (pathname === basePrefix) return '';
  if (pathname.startsWith(`${basePrefix}/`)) {
    return pathname.slice(basePrefix.length + 1);
  }
  return '';
}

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
      throw new Error(`Lỗi truy vấn tài khoản người dùng: ${error.message}`);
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

export function isMissingSchemaError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42501' ||
    code === '42703' ||
    code === '23514' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('permission denied') ||
    msg.includes('violates check constraint')
  );
}

/** Checks if another user (excluding excludeUserId) already owns the normalized phone number or email. */
export async function findConflictingUserByContact(
  adminClient: SupabaseClient,
  opts: {
    excludeUserId: string;
    displayPhone?: string;
    canonicalDigits?: string;
    email?: string;
  }
): Promise<User | null> {
  const normEmail = (opts.email || '').trim().toLowerCase();
  const displayPhone = (opts.displayPhone || '').trim();
  const canonicalDigits = (opts.canonicalDigits || '').trim();
  const syntheticEmail = canonicalDigits ? `p${canonicalDigits}@utt-hsr1.vercel.app` : '';

  let page = 1;
  const perPage = 1000;
  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`Lỗi truy vấn tài khoản người dùng: ${error.message}`);
    }
    const users = data?.users || [];
    const match = users.find((u) => {
      if (u.id === opts.excludeUserId) return false;
      const appMeta = (u.app_metadata || {}) as Record<string, unknown>;
      const userMeta = (u.user_metadata || {}) as Record<string, unknown>;
      if (normEmail) {
        if (
          String(u.email || '').toLowerCase() === normEmail ||
          String(appMeta.google_email || '').toLowerCase() === normEmail ||
          String(userMeta.google_email || '').toLowerCase() === normEmail ||
          String(appMeta.username || '').toLowerCase() === normEmail
        ) {
          return true;
        }
      }
      if (displayPhone || canonicalDigits) {
        if (
          (syntheticEmail && String(u.email || '').toLowerCase() === syntheticEmail) ||
          (canonicalDigits && String(appMeta.phone_canonical || '') === canonicalDigits) ||
          (displayPhone &&
            (String(appMeta.phone || '') === displayPhone ||
              String(userMeta.phone || '') === displayPhone ||
              String(appMeta.username || '') === displayPhone ||
              String(userMeta.username || '') === displayPhone))
        ) {
          return true;
        }
      }
      return false;
    });
    if (match) return match;
    if (users.length < perPage) return null;
    page += 1;
  }
}

export function resolveUserRoleFromAuthUser(user: User): UserRole {
  return String(user.app_metadata?.role || '') === 'admin' ? 'admin' : 'normal';
}

export function resolveUserProviderFromAuthUser(user: User): OAuthProvider {
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  if (appMeta.registered_provider === 'zalo') return 'zalo';
  if (appMeta.registered_provider === 'google') return 'google';
  if (appMeta.zalo_id && !appMeta.google_id) return 'zalo';
  if (appMeta.google_id) return 'google';
  return String(appMeta.provider || '') === 'zalo' ? 'zalo' : 'google';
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
  user: User,
  opts?: { avatarUrlOverride?: string; clearAvatar?: boolean; forceRole?: UserRole }
): Promise<{ role: UserRole; avatarUrl: string }> {
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  const userMeta = (user.user_metadata || {}) as Record<string, unknown>;
  const authRole = resolveUserRoleFromAuthUser(user);
  const provider = resolveUserProviderFromAuthUser(user);
  const username = resolveUsernameFromAuthUser(user);

  const metaAvatar = String(userMeta.avatar_url || '');

  try {
    const { data: existing, error: selErr } = await adminClient
      .from('users')
      .select('role, avatar_url')
      .eq('id', user.id)
      .maybeSingle();

    if (selErr && isMissingSchemaError(selErr)) {
      return {
        role: opts?.forceRole || authRole,
        avatarUrl: opts?.clearAvatar
          ? ''
          : opts?.avatarUrlOverride !== undefined
            ? opts.avatarUrlOverride
            : metaAvatar,
      };
    }

    const effectiveRole: UserRole =
      opts?.forceRole ||
      (existing?.role === 'admin' || authRole === 'admin' ? 'admin' : 'normal');

    const existingAvatar = String(existing?.avatar_url || '');
    const avatarUrlToSave = opts?.clearAvatar
      ? ''
      : opts?.avatarUrlOverride !== undefined
        ? opts.avatarUrlOverride
        : existingAvatar.startsWith('data:image/') || userMeta.custom_avatar
          ? existingAvatar || metaAvatar
          : metaAvatar || existingAvatar;

    const baseRow = {
      id: user.id,
      username,
      role: effectiveRole,
      auth_provider: provider,
      full_name: String(userMeta.full_name || ''),
      avatar_url: avatarUrlToSave,
      phone: String(appMeta.phone || userMeta.phone || ''),
      email: String(appMeta.google_email || userMeta.google_email || user.email || ''),
    };

    const { error: upErr } = await adminClient.from('users').upsert(
      {
        ...baseRow,
        is_temporary: Boolean(appMeta.is_temporary),
        disabled_at: appMeta.is_disabled ? new Date().toISOString() : null,
      },
      { onConflict: 'id' }
    );

    if (upErr && isMissingSchemaError(upErr)) {
      await adminClient.from('users').upsert(baseRow, { onConflict: 'id' });
    }

    return { role: effectiveRole, avatarUrl: avatarUrlToSave };
  } catch {
    return { role: opts?.forceRole || authRole, avatarUrl: metaAvatar };
  }
}

export async function issueSupabaseSessionForEmail(
  adminClient: SupabaseClient,
  config: ServerAuthConfig,
  email: string
): Promise<{ userId: string; accessToken: string; refreshToken: string }> {
  const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
    type: 'magiclink',
    email,
  });

  if (linkErr || !linkData?.properties?.hashed_token) {
    throw new Error(
      `Không thể tạo phiên đăng nhập: ${linkErr?.message || 'Thiếu token xác thực.'}`
    );
  }

  const supabasePublic = getSupabasePublic(config);
  const { data: otpData, error: otpErr } = await supabasePublic.auth.verifyOtp({
    token_hash: linkData.properties.hashed_token,
    type: 'email',
  });

  if (otpErr || !otpData?.session || !otpData?.user) {
    throw new Error(
      `Không thể kích hoạt phiên đăng nhập: ${otpErr?.message || 'Lỗi xác thực.'}`
    );
  }

  return {
    userId: otpData.user.id,
    accessToken: otpData.session.access_token,
    refreshToken: otpData.session.refresh_token,
  };
}

export async function isTicketAdminTouched(
  adminClient: SupabaseClient,
  ticketRow: { id: string; status?: unknown; admin_touched?: unknown }
): Promise<boolean> {
  if (
    Boolean(ticketRow.admin_touched) ||
    ticketRow.status === 'in_progress' ||
    ticketRow.status === 'answered'
  ) {
    return true;
  }
  const { data: adminReplies } = await adminClient
    .from('ticket_replies')
    .select('id')
    .eq('ticket_id', ticketRow.id)
    .eq('author_role', 'admin')
    .limit(1);
  return Boolean(adminReplies && adminReplies.length > 0);
}

export async function updatePublicUserFields(
  adminClient: SupabaseClient,
  userId: string,
  fields: Record<string, unknown>
): Promise<void> {
  const keys = Object.keys(fields);
  if (keys.length === 0) return;

  try {
    let { error } = await adminClient.from('users').update(fields).eq('id', userId);
    if (error && isMissingSchemaError(error)) {
      const safeFields = { ...fields };
      delete safeFields.disabled_at;
      delete safeFields.is_temporary;
      if (Object.keys(safeFields).length === 0) return;
      const retry = await adminClient.from('users').update(safeFields).eq('id', userId);
      error = retry.error;
    }
  } catch {
    // Graceful fallback if public.users has not been migrated yet
  }
}

export async function updateSupportTicketSafely(
  adminClient: SupabaseClient,
  ticketId: string,
  payload: Record<string, unknown>,
  markAdminTouched: boolean,
  skipSelect = false
) {
  const base: Record<string, unknown> = {
    ...payload,
    updated_at: new Date().toISOString(),
  };
  const updateBody: Record<string, unknown> = markAdminTouched
    ? { ...base, admin_touched: true }
    : base;
  const fallbackBody: Record<string, unknown> = { ...base };
  delete fallbackBody.admin_touched;
  delete fallbackBody.status_locked;

  if (skipSelect) {
    let res = await adminClient.from('support_tickets').update(updateBody).eq('id', ticketId);
    if (res.error && isMissingSchemaError(res.error)) {
      res = await adminClient.from('support_tickets').update(fallbackBody).eq('id', ticketId);
      return {
        data: null,
        error: res.error,
        statusLockedDropped: !res.error && 'status_locked' in payload,
      };
    }
    return { data: null, error: res.error, statusLockedDropped: false };
  }

  let result = await adminClient
    .from('support_tickets')
    .update(updateBody)
    .eq('id', ticketId)
    .select('*')
    .single();

  if (result.error && isMissingSchemaError(result.error)) {
    result = await adminClient
      .from('support_tickets')
      .update(fallbackBody)
      .eq('id', ticketId)
      .select('*')
      .single();
    return {
      ...result,
      statusLockedDropped: !result.error && 'status_locked' in payload,
    };
  }
  return { ...result, statusLockedDropped: false };
}
