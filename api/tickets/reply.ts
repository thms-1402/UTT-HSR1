import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  getServerConfig,
  getSupabaseAdmin,
  isMissingSchemaError,
  readJsonBody,
  sendJson,
  type VercelRequestLike,
} from '../_lib/authHelpers.js';
import { resolveAppSession } from '../_lib/sessionStore.js';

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
      sendJson(res, 401, { error: 'Vui lòng đăng nhập để gửi phản hồi.' });
      return;
    }
    if (ctx.refreshedCookieHeader) {
      appendSetCookies(res, [ctx.refreshedCookieHeader]);
    }

    const body = await readJsonBody<{ ticketId?: string; message?: string }>(req);
    const ticketId = typeof body.ticketId === 'string' ? body.ticketId.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!ticketId) {
      sendJson(res, 400, { error: 'Thiếu mã yêu cầu hỗ trợ.' });
      return;
    }
    if (!message || message.length > 4000) {
      sendJson(res, 400, { error: 'Nội dung phản hồi phải từ 1 đến 4000 ký tự.' });
      return;
    }

    const { data: ticket, error: ticketErr } = await supabaseAdmin
      .from('support_tickets')
      .select('id, user_id, status')
      .eq('id', ticketId)
      .maybeSingle();

    if (ticketErr) {
      if (isMissingSchemaError(ticketErr)) {
        sendJson(res, 503, {
          code: 'SCHEMA_NOT_INITIALIZED',
          error: 'Bảng dữ liệu ticket chưa được tạo trên Supabase (supabase/schema.sql).',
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

    if (ctx.role !== 'admin' && ticket.user_id !== ctx.user.id) {
      sendJson(res, 403, { error: 'Bạn không có quyền phản hồi yêu cầu này.' });
      return;
    }

    if (ticket.status === 'closed' && ctx.role !== 'admin') {
      sendJson(res, 400, {
        error: 'Yêu cầu đã được đóng. Hãy mở lại yêu cầu hoặc tạo yêu cầu mới.',
      });
      return;
    }

    const { data: reply, error: replyErr } = await supabaseAdmin
      .from('ticket_replies')
      .insert({
        ticket_id: ticket.id,
        author_id: ctx.user.id,
        author_name: ctx.fullName,
        author_role: ctx.role,
        message,
      })
      .select('*')
      .single();

    if (replyErr) {
      sendJson(res, 500, { error: `Không thể lưu phản hồi: ${replyErr.message}` });
      return;
    }

    const nextStatus =
      ctx.role === 'admin' && ticket.status !== 'closed'
        ? 'answered'
        : ctx.role === 'normal' && ticket.status === 'answered'
          ? 'open'
          : ticket.status;

    await supabaseAdmin
      .from('support_tickets')
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', ticket.id);

    sendJson(res, 201, { reply, status: nextStatus });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi gửi phản hồi.';
    sendJson(res, 500, { error: message });
  }
}
