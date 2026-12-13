import { createClient, type User } from '@supabase/supabase-js';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://dgxkiqgaevpkscconyvc.supabase.co';

export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_hPbo1vvA70pkMO2EnAupRw_52olD1aU';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

export type UserRole = 'normal' | 'admin';

export interface AuthenticatedUserProfile {
  id: string;
  username: string;
  role: UserRole;
  phone: string;
  fullName: string;
  avatarUrl: string;
  googleId: string;
  googleEmail: string;
  zaloId: string;
}

export function extractUserProfile(user: User, dbRole?: UserRole | null): AuthenticatedUserProfile {
  const userMeta = (user.user_metadata || {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;

  const phone = String(userMeta.phone || appMeta.phone || '');
  const googleEmail = String(userMeta.google_email || appMeta.google_email || '');
  const username = String(
    appMeta.username || userMeta.username || phone || googleEmail || user.email || ''
  );
  const fullName = String(userMeta.full_name || googleEmail || phone || 'Tài khoản');
  const avatarUrl = String(userMeta.avatar_url || '');
  const googleId = String(userMeta.google_id || appMeta.google_id || '');
  const zaloId = String(userMeta.zalo_id || appMeta.zalo_id || '');
  const appRole: UserRole = String(appMeta.role || '') === 'admin' ? 'admin' : 'normal';
  const role: UserRole = dbRole === 'admin' || appRole === 'admin' ? 'admin' : 'normal';

  return {
    id: user.id,
    username,
    role,
    phone,
    fullName,
    avatarUrl,
    googleId,
    googleEmail,
    zaloId,
  };
}

/** Verifies there is a valid, active Supabase session and returns the user profile if signed in. */
export async function verifySupabaseSession(): Promise<AuthenticatedUserProfile | null> {
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  if (sessionErr || !sessionData.session) {
    return null;
  }

  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData.user) {
    await supabase.auth.signOut().catch(() => undefined);
    return null;
  }

  let dbRole: UserRole | null = null;
  try {
    const { data: row } = await supabase
      .from('users')
      .select('role')
      .eq('id', userData.user.id)
      .maybeSingle();
    if (row?.role === 'admin' || row?.role === 'normal') {
      dbRole = row.role;
    }
  } catch {
    // Table may not exist yet before supabase/schema.sql is applied
  }

  return extractUserProfile(userData.user, dbRole);
}

/** Returns the active Supabase access token for authenticated backend API calls. */
export async function getAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
}

/** Establishes a Supabase client session from a backend-generated magiclink token hash. */
export async function completeSupabaseOtpSession(tokenHash: string): Promise<void> {
  const { error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: 'email',
  });
  if (error) {
    throw new Error(`Không thể khởi tạo phiên Supabase: ${error.message}`);
  }
}

/** Establishes a Supabase client session from password login tokens. */
export async function setSupabaseSessionTokens(
  accessToken: string,
  refreshToken: string
): Promise<void> {
  const { error } = await supabase.auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });
  if (error) {
    throw new Error(`Không thể lưu phiên đăng nhập: ${error.message}`);
  }
}

/** Signs out of both Supabase session and server-side OAuth session cookies. */
export async function signOutAll(): Promise<void> {
  await Promise.allSettled([
    fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    }),
    supabase.auth.signOut(),
  ]);
}
