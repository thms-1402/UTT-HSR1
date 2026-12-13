import type { ServerResponse } from 'node:http';
import {
  getServerConfig,
  getSupabasePublic,
  normalizePhoneNumber,
  readJsonBody,
  sendJson,
  type VercelRequestLike,
} from '../_lib/authHelpers.js';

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
    const body = await readJsonBody<{ phone?: string; password?: string }>(req);

    const phoneInfo = normalizePhoneNumber(typeof body.phone === 'string' ? body.phone : '');
    if (!phoneInfo.valid) {
      sendJson(res, 400, { error: phoneInfo.error || 'Số điện thoại không hợp lệ.' });
      return;
    }

    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) {
      sendJson(res, 400, { error: 'Vui lòng nhập mật khẩu.' });
      return;
    }

    const supabasePublic = getSupabasePublic(config);
    const { data, error } = await supabasePublic.auth.signInWithPassword({
      email: phoneInfo.syntheticEmail,
      password,
    });

    if (error || !data?.session) {
      sendJson(res, 401, {
        error: 'Số điện thoại hoặc mật khẩu không chính xác.',
      });
      return;
    }

    sendJson(res, 200, {
      status: 'authenticated',
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi đăng nhập hệ thống.';
    sendJson(res, 500, { error: message });
  }
}
