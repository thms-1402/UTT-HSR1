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

let inMemoryAccessToken: string | null = null;

export function setInMemoryAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

/** Returns the active in-memory access token (never stored in localStorage). */
export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

/** Verifies the active session against Supabase via the server and returns the user profile if signed in. */
export async function verifySupabaseSession(): Promise<AuthenticatedUserProfile | null> {
  try {
    const res = await fetch('/api/auth/session', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) {
      inMemoryAccessToken = null;
      return null;
    }
    const data = (await res.json()) as {
      signedIn?: boolean;
      accessToken?: string;
      user?: AuthenticatedUserProfile | null;
    };
    if (!data.signedIn || !data.user) {
      inMemoryAccessToken = null;
      return null;
    }
    inMemoryAccessToken = data.accessToken || null;
    return data.user;
  } catch {
    inMemoryAccessToken = null;
    return null;
  }
}

/** Signs out of the active Supabase/OAuth session cookies and clears in-memory token. */
export async function signOutAll(): Promise<void> {
  inMemoryAccessToken = null;
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
  }).catch(() => undefined);
}
