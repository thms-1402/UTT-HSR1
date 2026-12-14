import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  getServerConfig,
  getSupabaseAdmin,
  isMissingSchemaError,
  sendJson,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import { resolveAppSession } from '../../_lib/sessionStore.js';
import { getTicketActionLogs } from '../../_lib/ticketLogHelpers.js';

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
    return;
  }

  try {
    const config = getServerConfig();
    const supabaseAdmin = getSupabaseAdmin(config);
    const ctx = await resolveAppSession(req, supabaseAdmin, config);

    if (!ctx) {
      sendJson(res, 401, { error: 'Vui lòng đăng nhập để xem lịch sử yêu cầu.' });
      return;
    }
    if (ctx.refreshedCookieHeader) {
      appendSetCookies(res, [ctx.refreshedCookieHeader]);
    }
    if (ctx.role !== 'admin') {
      sendJson(res, 403, { error: 'Chỉ quản trị viên mới có quyền xem lịch sử thao tác.' });
      return;
    }

    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const ticketId = String(
      (typeof req.query?.ticketId === 'string' ? req.query.ticketId : '') ||
        reqUrl.searchParams.get('ticketId') ||
        ''
    ).trim();

    if (!ticketId) {
      sendJson(res, 400, { error: 'Thiếu mã yêu cầu hỗ trợ.' });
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

    const { data: repliesData } = await supabaseAdmin
      .from('ticket_replies')
      .select('id, author_id, author_name, author_role, message, created_at, updated_at')
      .eq('ticket_id', ticket.id)
      .order('created_at', { ascending: true });

    const replies = Array.isArray(repliesData)
      ? repliesData.map((r) => ({
          id: String(r.id),
          author_id: String(r.author_id || ''),
          author_name: String(r.author_name || ''),
          author_role: String(r.author_role || 'normal'),
          message: String(r.message || ''),
          created_at: String(r.created_at || ''),
          updated_at: r.updated_at ? String(r.updated_at) : undefined,
        }))
      : [];

    const logs = await getTicketActionLogs(supabaseAdmin, ticket, replies);

    sendJson(res, 200, {
      ticketId: ticket.id,
      ticketCode: ticket.ticket_code,
      logs,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi tải lịch sử thao tác.';
    sendJson(res, 500, { error: message });
  }
}
