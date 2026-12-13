import type { ServerResponse } from 'node:http';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  COOKIE_PKCE_ID,
  COOKIE_SIGNUP_ID,
  LEGACY_COOKIES,
  appendSetCookies,
  assertCookieSecret,
  clearCookieHeader,
  getServerConfig,
  getSupabaseAdmin,
  getSupabasePublic,
  isMissingSchemaError,
  normalizePhoneNumber,
  readJsonBody,
  sendJson,
  syncPublicUserRow,
  type VercelRequestLike,
} from '../_lib/authHelpers.js';
import { createAppSession } from '../_lib/sessionStore.js';

async function resolveFallbackAuthEmail(
  adminClient: SupabaseClient,
  rawIdentifier: string,
  normalizedEmail: string,
  displayPhone: string,
  canonicalDigits: string
): Promise<string | null> {
  // 1. Check public.users table first
  try {
    const query = normalizedEmail
      ? adminClient
          .from('users')
          .select('id')
          .or(`email.ilike.${normalizedEmail},username.ilike.${normalizedEmail}`)
          .limit(1)
          .maybeSingle()
      : adminClient
          .from('users')
          .select('id')
          .or(
            `username.eq.${displayPhone},phone.eq.${displayPhone},username.eq.${rawIdentifier},phone.eq.${rawIdentifier}`
          )
          .limit(1)
          .maybeSingle();

    const { data: userRow, error: userErr } = await query;
    if (!userErr && userRow?.id) {
      const { data: authData } = await adminClient.auth.admin.getUserById(String(userRow.id));
      if (authData?.user?.email) {
        return authData.user.email;
      }
    }
  } catch {
    // Fall through to auth.users metadata lookup
  }

  // 2. Fallback scan auth.users metadata (handles legacy google_email/phone accounts)
  let page = 1;
  const perPage = 1000;
  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) {
      if (isMissingSchemaError(error)) return null;
      return null;
    }
    const users = data?.users || [];
    const match = users.find((u) => {
      const appMeta = (u.app_metadata || {}) as Record<string, unknown>;
      const userMeta = (u.user_metadata || {}) as Record<string, unknown>;
      if (normalizedEmail) {
        return (
          String(u.email || '').toLowerCase() === normalizedEmail ||
          String(appMeta.google_email || '').toLowerCase() === normalizedEmail ||
          String(userMeta.google_email || '').toLowerCase() === normalizedEmail ||
          String(appMeta.username || '').toLowerCase() === normalizedEmail
        );
      }
      return (
        String(appMeta.phone_canonical || '') === canonicalDigits ||
        String(appMeta.phone || '') === displayPhone ||
        String(userMeta.phone || '') === displayPhone ||
        String(appMeta.username || '') === displayPhone ||
        String(userMeta.username || '') === displayPhone
      );
    });
    if (match?.email) return match.email;
    if (users.length < perPage) return null;
    page += 1;
  }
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

    let normalizedEmail = '';
    let displayPhone = '';
    let canonicalDigits = '';
    let candidateEmail = '';

    if (rawIdentifier.includes('@')) {
      normalizedEmail = rawIdentifier.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        sendJson(res, 400, { error: 'Địa chỉ email/Gmail không hợp lệ.' });
        return;
      }
      candidateEmail = normalizedEmail;
    } else {
      const phoneInfo = normalizePhoneNumber(rawIdentifier);
      if (!phoneInfo.valid) {
        sendJson(res, 400, { error: phoneInfo.error || 'Số điện thoại không hợp lệ.' });
        return;
      }
      displayPhone = phoneInfo.displayPhone;
      canonicalDigits = phoneInfo.canonicalDigits;
      candidateEmail = phoneInfo.syntheticEmail;
    }

    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) {
      sendJson(res, 400, { error: 'Vui lòng nhập mật khẩu.' });
      return;
    }

    const supabasePublic = getSupabasePublic(config);
    const supabaseAdmin = getSupabaseAdmin(config);

    let signInResult = await supabasePublic.auth.signInWithPassword({
      email: candidateEmail,
      password,
    });

    if (signInResult.error || !signInResult.data?.session || !signInResult.data?.user) {
      const resolvedEmail = await resolveFallbackAuthEmail(
        supabaseAdmin,
        rawIdentifier,
        normalizedEmail,
        displayPhone,
        canonicalDigits
      );
      if (resolvedEmail && resolvedEmail.toLowerCase() !== candidateEmail.toLowerCase()) {
        signInResult = await supabasePublic.auth.signInWithPassword({
          email: resolvedEmail,
          password,
        });
      }
    }

    const { data, error } = signInResult;
    if (error || !data?.session || !data?.user) {
      sendJson(res, 401, {
        error: 'Thông tin đăng nhập hoặc mật khẩu không chính xác.',
      });
      return;
    }

    await syncPublicUserRow(supabaseAdmin, data.user);

    const sessionCookie = await createAppSession(req, supabaseAdmin, config, {
      userId: data.user.id,
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    });

    appendSetCookies(res, [
      clearCookieHeader(req, COOKIE_PKCE_ID),
      clearCookieHeader(req, COOKIE_SIGNUP_ID),
      ...LEGACY_COOKIES.map((name) => clearCookieHeader(req, name)),
      sessionCookie,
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
