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
  isTemporary?: boolean;
  createdAt?: string;
  lastActiveAt?: string;
}

const LEGACY_SUPABASE_LOCALSTORAGE_KEY = 'sb-dgxkiqgaevpkscconyvc-auth-token';

function clearLegacySupabaseLocalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_SUPABASE_LOCALSTORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

let inMemoryAccessToken: string | null = null;

export function setInMemoryAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

/** Returns the active in-memory access token (never stored in localStorage). */
export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

/** Verifies the active session against Supabase DB via the server and returns the user profile if signed in. */
export async function verifySupabaseSession(): Promise<AuthenticatedUserProfile | null> {
  try {
    const res = await fetch('/api/auth/session', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) {
      inMemoryAccessToken = null;
      clearLegacySupabaseLocalStorage();
      return null;
    }
    const data = (await res.json()) as {
      signedIn?: boolean;
      accessToken?: string;
      user?: AuthenticatedUserProfile | null;
    };
    if (!data.signedIn || !data.user) {
      inMemoryAccessToken = null;
      clearLegacySupabaseLocalStorage();
      return null;
    }
    inMemoryAccessToken = data.accessToken || null;
    return data.user;
  } catch {
    inMemoryAccessToken = null;
    return null;
  }
}

/** Revokes the Supabase database session, clears cookies and in-memory state. */
export async function signOutAll(): Promise<void> {
  inMemoryAccessToken = null;
  clearLegacySupabaseLocalStorage();
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
  }).catch(() => undefined);
}
