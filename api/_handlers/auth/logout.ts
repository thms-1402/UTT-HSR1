import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  getServerConfig,
  getSupabaseAdmin,
  sendJson,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import {
  buildClearAllAuthCookies,
  revokeAppSession,
} from '../../_lib/sessionStore.js';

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
    const supabaseAdmin = config.supabaseSecretKey
      ? getSupabaseAdmin(config)
      : null;
    await revokeAppSession(req, supabaseAdmin, config);
  } catch {
    // Best-effort revocation; always clear session cookies below
  }

  appendSetCookies(res, buildClearAllAuthCookies(req));
  sendJson(res, 200, { ok: true });
}
