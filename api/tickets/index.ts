import crypto from 'node:crypto';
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

const VALID_CATEGORIES = new Set(['technical', 'account', 'simulation', 'other']);

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  try {
    const config = getServerConfig();
    const supabaseAdmin = getSupabaseAdmin(config);
    const ctx = await resolveAppSession(req, supabaseAdmin, config);

    if (!ctx) {
      sendJson(res, 401, { error: 'Vui lòng đăng nhập để sử dụng Hòm thư hỗ trợ.' });
      return;
    }
    if (ctx.refreshedCookieHeader) {
      appendSetCookies(res, [ctx.refreshedCookieHeader]);
    }

    if (req.method === 'GET') {
      let query = supabaseAdmin
        .from('support_tickets')
        .select('*')
        .order('updated_at', { ascending: false });

      if (ctx.role !== 'admin') {
        query = query.eq('user_id', ctx.user.id);
      }

      const { data: tickets, error: ticketsErr } = await query;
      if (ticketsErr) {
        if (isMissingSchemaError(ticketsErr)) {
          sendJson(res, 503, {
            code: 'SCHEMA_NOT_INITIALIZED',
            error:
              'Bảng dữ liệu support_tickets chưa được tạo trên Supabase. Hãy chạy tệp supabase/schema.sql trong Supabase SQL Editor.',
          });
          return;
        }
        sendJson(res, 500, { error: `Không thể tải danh sách yêu cầu: ${ticketsErr.message}` });
        return;
      }

      const ticketRows = tickets || [];
      const ticketIds = ticketRows.map((t) => String(t.id));

      let repliesByTicket = new Map<string, unknown[]>();
      if (ticketIds.length > 0) {
        const { data: replies, error: repliesErr } = await supabaseAdmin
          .from('ticket_replies')
          .select('*')
          .in('ticket_id', ticketIds)
          .order('created_at', { ascending: true });

        if (repliesErr) {
          sendJson(res, 500, { error: `Không thể tải phản hồi: ${repliesErr.message}` });
          return;
        }

        repliesByTicket = new Map();
        for (const r of replies || []) {
          const tid = String(r.ticket_id);
          const list = repliesByTicket.get(tid) || [];
          list.push(r);
          repliesByTicket.set(tid, list);
        }
      }

      const enriched = ticketRows.map((t) => ({
        ...t,
        replies: repliesByTicket.get(String(t.id)) || [],
      }));

      sendJson(res, 200, {
        role: ctx.role,
        username: ctx.username,
        fullName: ctx.fullName,
        tickets: enriched,
      });
      return;
    }

    if (req.method === 'POST') {
      const body = await readJsonBody<{
        subject?: string;
        category?: string;
        description?: string;
      }>(req);

      const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
      const category =
        typeof body.category === 'string' && VALID_CATEGORIES.has(body.category)
          ? body.category
          : 'technical';
      const description =
        typeof body.description === 'string' ? body.description.trim() : '';

      if (subject.length < 3 || subject.length > 140) {
        sendJson(res, 400, { error: 'Tiêu đề yêu cầu phải từ 3 đến 140 ký tự.' });
        return;
      }
      if (description.length < 5 || description.length > 4000) {
        sendJson(res, 400, { error: 'Nội dung yêu cầu phải từ 5 đến 4000 ký tự.' });
        return;
      }

      const ticketCode = `TKT-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;

      const { data: inserted, error: insertErr } = await supabaseAdmin
        .from('support_tickets')
        .insert({
          ticket_code: ticketCode,
          user_id: ctx.user.id,
          username: ctx.username,
          user_name: ctx.fullName,
          subject,
          category,
          description,
          status: 'open',
        })
        .select('*')
        .single();

      if (insertErr) {
        if (isMissingSchemaError(insertErr)) {
          sendJson(res, 503, {
            code: 'SCHEMA_NOT_INITIALIZED',
            error:
              'Bảng dữ liệu support_tickets chưa được tạo trên Supabase. Hãy chạy tệp supabase/schema.sql trong Supabase SQL Editor.',
          });
          return;
        }
        sendJson(res, 500, { error: `Không thể tạo yêu cầu hỗ trợ: ${insertErr.message}` });
        return;
      }

      sendJson(res, 201, {
        ticket: {
          ...inserted,
          replies: [],
        },
      });
      return;
    }

    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi xử lý hòm thư hỗ trợ.';
    sendJson(res, 500, { error: message });
  }
}
