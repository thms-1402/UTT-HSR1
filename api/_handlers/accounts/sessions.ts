import type { ServerResponse } from 'node:http';
import {
  issueSupabaseSessionForEmail,
  readJsonBody,
  sendJson,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import {
  computeTempSessionTtlSeconds,
  countActiveUserSessions,
  createTempAccessToken,
  getTempAccountForUser,
  markTempAccountActivated,
  requireAdminSession,
  revokeAllUserSessions,
  validateTempAccountAccess,
} from '../../_lib/tempAccountHelpers.js';

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  try {
    const auth = await requireAdminSession(req, res);
    if (!auth) return;
    const { config, supabaseAdmin } = auth;

    if (req.method === 'GET') {
      const userId = typeof req.query?.userId === 'string' ? req.query.userId.trim() : '';
      let query = supabaseAdmin
        .from('app_sessions')
        .select('id, user_id, oauth_provider, expires_at, revoked_at, created_at, updated_at')
        .order('created_at', { ascending: false })
        .limit(100);

      if (userId) {
        query = query.eq('user_id', userId);
      }

      const { data: rows, error } = await query;
      if (error) {
        sendJson(res, 500, { error: `Không thể tải danh sách phiên: ${error.message}` });
        return;
      }

      const nowMs = Date.now();
      const sessions = (rows || []).map((row) => {
        const expMs = new Date(String(row.expires_at)).getTime();
        const status = row.revoked_at
          ? 'revoked'
          : !Number.isNaN(expMs) && expMs <= nowMs
            ? 'expired'
            : 'active';
        return {
          id: String(row.id),
          userId: String(row.user_id),
          provider: String(row.oauth_provider || 'password'),
          expiresAt: String(row.expires_at),
          revokedAt: row.revoked_at ? String(row.revoked_at) : null,
          createdAt: String(row.created_at),
          status,
        };
      });

      sendJson(res, 200, { sessions });
      return;
    }

    if (req.method === 'POST') {
      const body = await readJsonBody<{ userId?: string; createDbSession?: boolean }>(req);
      const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
      if (!userId) {
        sendJson(res, 400, { error: 'Thiếu mã tài khoản.' });
        return;
      }

      const { data: userRes, error: userErr } = await supabaseAdmin.auth.admin.getUserById(userId);
      const authUser = userRes?.user;
      if (userErr || !authUser) {
        sendJson(res, 404, { error: 'Không tìm thấy tài khoản.' });
        return;
      }

      const tempRecord = await getTempAccountForUser(supabaseAdmin, authUser);
      if (!tempRecord) {
        sendJson(res, 400, { error: 'Chỉ tài khoản tạm thời mới có thể tạo liên kết phiên truy cập.' });
        return;
      }

      let sessionId: string | null = null;
      if (body.createDbSession) {
        const valid = validateTempAccountAccess(tempRecord);
        if (!valid.ok) {
          sendJson(res, 400, { error: valid.reason });
          return;
        }
        if (tempRecord.advancedSecurity) {
          const activeCount = await countActiveUserSessions(supabaseAdmin, userId);
          if (activeCount >= tempRecord.maxSessions) {
            sendJson(res, 400, {
              error: `Tài khoản đã đạt giới hạn tối đa ${tempRecord.maxSessions} phiên đang hoạt động.`,
            });
            return;
          }
        }
        if (!authUser.email) {
          sendJson(res, 400, { error: 'Tài khoản thiếu định danh email nội bộ.' });
          return;
        }
        const sbSess = await issueSupabaseSessionForEmail(supabaseAdmin, config, authUser.email);
        const ttlSec = computeTempSessionTtlSeconds(tempRecord);
        const expIso = new Date(Date.now() + ttlSec * 1000).toISOString();
        const { data: inserted, error: insErr } = await supabaseAdmin
          .from('app_sessions')
          .insert({
            user_id: userId,
            access_token: sbSess.accessToken,
            refresh_token: sbSess.refreshToken,
            oauth_provider: 'temporary',
            oauth_access_token: '',
            expires_at: expIso,
          })
          .select('id')
          .single();

        if (insErr) {
          sendJson(res, 500, { error: `Không thể tạo phiên: ${insErr.message}` });
          return;
        }
        sessionId = String(inserted.id);
        await markTempAccountActivated(supabaseAdmin, authUser, tempRecord);
      }

      const accessTokenLinkPath = `/auth?temp_token=${encodeURIComponent(
        createTempAccessToken(tempRecord, config)
      )}`;

      sendJson(res, 201, {
        ok: true,
        sessionId,
        accessTokenLinkPath,
      });
      return;
    }

    if (req.method === 'DELETE') {
      const body = await readJsonBody<{
        sessionId?: string;
        userId?: string;
        revokeAll?: boolean;
      }>(req).catch(() => ({
        sessionId: undefined,
        userId: undefined,
        revokeAll: undefined,
      }));

      const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
      const userId = typeof body.userId === 'string' ? body.userId.trim() : '';

      if (body.revokeAll && userId) {
        await revokeAllUserSessions(supabaseAdmin, userId);
        sendJson(res, 200, { ok: true, revokedAllFor: userId });
        return;
      }

      if (!sessionId) {
        sendJson(res, 400, { error: 'Thiếu mã phiên cần thu hồi.' });
        return;
      }

      const { error: revErr } = await supabaseAdmin
        .from('app_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', sessionId);

      if (revErr) {
        sendJson(res, 500, { error: `Không thể thu hồi phiên: ${revErr.message}` });
        return;
      }

      sendJson(res, 200, { ok: true, revokedSessionId: sessionId });
      return;
    }

    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi quản lý phiên đăng nhập.';
    sendJson(res, 500, { error: message });
  }
}
