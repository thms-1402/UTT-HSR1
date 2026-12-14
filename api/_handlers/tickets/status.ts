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
import {
  loadFallbackLockedTicketIds,
  setFallbackTicketLocked,
} from '../../_lib/tempAccountHelpers.js';
import {
  STATUS_LABELS_VI,
  appendTicketActionLog,
} from '../../_lib/ticketLogHelpers.js';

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

    const body = await readJsonBody<{
      ticketId?: string;
      status?: string;
      statusLocked?: boolean;
    }>(req);
    const ticketId = typeof body.ticketId === 'string' ? body.ticketId.trim() : '';
    const hasStatus = typeof body.status === 'string' && body.status.trim().length > 0;
    const status = hasStatus ? String(body.status).trim() : '';
    const hasStatusLocked = typeof body.statusLocked === 'boolean';

    if (!ticketId || (!hasStatus && !hasStatusLocked)) {
      sendJson(res, 400, { error: 'Tham số cập nhật trạng thái không hợp lệ.' });
      return;
    }
    if (hasStatus && !VALID_STATUSES.has(status)) {
      sendJson(res, 400, { error: 'Tham số trạng thái không hợp lệ.' });
      return;
    }
    if (hasStatusLocked && ctx.role !== 'admin') {
      sendJson(res, 403, { error: 'Chỉ quản trị viên mới có quyền khóa hoặc mở khóa tình trạng.' });
      return;
    }

    const { data: ticket, error: ticketErr } = await supabaseAdmin
      .from('support_tickets')
      .select('*')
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

    const hasStatusLockedCol = Object.prototype.hasOwnProperty.call(ticket, 'status_locked');
    const currentlyLocked = hasStatusLockedCol
      ? Boolean((ticket as { status_locked?: unknown }).status_locked)
      : (await loadFallbackLockedTicketIds(supabaseAdmin)).has(ticket.id);

    if (ctx.role !== 'admin') {
      if (ticket.user_id !== ctx.user.id) {
        sendJson(res, 403, { error: 'Bạn không có quyền cập nhật yêu cầu này.' });
        return;
      }
      if (currentlyLocked) {
        sendJson(res, 403, {
          error:
            'Quản trị viên đã khóa tình trạng yêu cầu này nên bạn không thể thay đổi hoặc mở lại.',
        });
        return;
      }
      if (status !== 'closed' && status !== 'open') {
        sendJson(res, 403, { error: 'Chỉ quản trị viên mới có quyền đặt trạng thái này.' });
        return;
      }
    }

    const markAdmin = ctx.role === 'admin';
    const statusChanged = hasStatus && ticket.status !== status;
    const lockChanged = hasStatusLocked && Boolean(body.statusLocked) !== currentlyLocked;

    if (statusChanged || lockChanged || markAdmin) {
      const updateFields: Record<string, unknown> = {};
      if (statusChanged) updateFields.status = status;
      if (hasStatusLocked) updateFields.status_locked = Boolean(body.statusLocked);

      const { error: updateErr, statusLockedDropped } = await updateSupportTicketSafely(
        supabaseAdmin,
        ticket.id,
        updateFields,
        markAdmin,
        true
      );

      if (updateErr) {
        sendJson(res, 500, { error: `Không thể cập nhật trạng thái: ${updateErr.message}` });
        return;
      }

      if (hasStatusLocked && (statusLockedDropped || !hasStatusLockedCol)) {
        await setFallbackTicketLocked(supabaseAdmin, ticket.id, Boolean(body.statusLocked));
      }
    }

    if (statusChanged) {
      const fromLabel = STATUS_LABELS_VI[String(ticket.status)] || String(ticket.status);
      const toLabel = STATUS_LABELS_VI[status] || status;
      await appendTicketActionLog(supabaseAdmin, {
        ticketId: ticket.id,
        actorId: ctx.user.id,
        actorName: ctx.fullName || ctx.username,
        actorRole: ctx.role,
        action: 'status_changed',
        detail: `${fromLabel} -> ${toLabel}`,
        targetId: ticket.id,
      });
    }

    if (lockChanged) {
      const nextLocked = Boolean(body.statusLocked);
      await appendTicketActionLog(supabaseAdmin, {
        ticketId: ticket.id,
        actorId: ctx.user.id,
        actorName: ctx.fullName || ctx.username,
        actorRole: ctx.role,
        action: nextLocked ? 'status_locked' : 'status_unlocked',
        detail: nextLocked ? 'Đã khóa tình trạng yêu cầu' : 'Đã mở khóa tình trạng yêu cầu',
        targetId: ticket.id,
      });
    }

    sendJson(res, 200, {
      ok: true,
      ...(hasStatus ? { status } : {}),
      ...(hasStatusLocked ? { statusLocked: Boolean(body.statusLocked) } : {}),
      ...(markAdmin ? { adminTouched: true } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái yêu cầu.';
    sendJson(res, 500, { error: message });
  }
}
