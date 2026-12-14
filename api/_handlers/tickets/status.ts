import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  getServerConfig,
  getSupabaseAdmin,
  isMissingSchemaError,
  readJsonBody,
  sendJson,
  updateSupportTicketSafely,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import { resolveAppSession } from '../../_lib/sessionStore.js';

const VALID_STATUSES = new Set(['open', 'in_progress', 'answered', 'closed']);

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
    const supabaseAdmin = getSupabaseAdmin(config);
    const ctx = await resolveAppSession(req, supabaseAdmin, config);

    if (!ctx) {
      sendJson(res, 401, { error: 'Vui lòng đăng nhập để cập nhật trạng thái.' });
      return;
    }
    if (ctx.refreshedCookieHeader) {
      appendSetCookies(res, [ctx.refreshedCookieHeader]);
    }

    const body = await readJsonBody<{ ticketId?: string; status?: string }>(req);
    const ticketId = typeof body.ticketId === 'string' ? body.ticketId.trim() : '';
    const status = typeof body.status === 'string' ? body.status.trim() : '';

    if (!ticketId || !VALID_STATUSES.has(status)) {
      sendJson(res, 400, { error: 'Tham số trạng thái không hợp lệ.' });
      return;
    }

    const { data: ticket, error: ticketErr } = await supabaseAdmin
      .from('support_tickets')
      .select('id, user_id, status, admin_touched')
      .eq('id', ticketId)
      .maybeSingle();

    if (ticketErr) {
      if (isMissingSchemaError(ticketErr)) {
        sendJson(res, 503, {
          code: 'SCHEMA_NOT_INITIALIZED',
          error: 'Dịch vụ hòm thư hỗ trợ hiện chưa sẵn sàng. Vui lòng thử lại sau.',
        });
        return;
      }
      sendJson(res, 500, { error: `Không tìm thấy yêu cầu: ${ticketErr.message}` });
      return;
    }

    if (!ticket) {
      sendJson(res, 404, { error: 'Yêu cầu hỗ trợ không tồn tại.' });
      return;
    }

    if (ctx.role !== 'admin') {
      if (ticket.user_id !== ctx.user.id) {
        sendJson(res, 403, { error: 'Bạn không có quyền cập nhật yêu cầu này.' });
        return;
      }
      if (status !== 'closed' && status !== 'open') {
        sendJson(res, 403, { error: 'Chỉ quản trị viên mới có quyền đặt trạng thái này.' });
        return;
      }
    }

    const markAdmin = ctx.role === 'admin';
    const statusChanged = ticket.status !== status;
    const needsAdminFlag = markAdmin && !ticket.admin_touched;

    if (statusChanged || needsAdminFlag) {
      const { error: updateErr } = await updateSupportTicketSafely(
        supabaseAdmin,
        ticket.id,
        statusChanged ? { status } : {},
        markAdmin,
        true
      );

      if (updateErr) {
        sendJson(res, 500, { error: `Không thể cập nhật trạng thái: ${updateErr.message}` });
        return;
      }
    }

    sendJson(res, 200, {
      ok: true,
      status,
      ...(markAdmin ? { adminTouched: true } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái yêu cầu.';
    sendJson(res, 500, { error: message });
  }
}
