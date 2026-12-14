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
  STATUS_LABELS_VI,
  appendTicketActionLog,
  truncateLogText,
} from '../../_lib/ticketLogHelpers.js';

async function resolveAuthorizedReply(
  adminClient: ReturnType<typeof getSupabaseAdmin>,
  replyId: string,
  ctx: { role: string; user: { id: string } },
  actionLabel: 'chỉnh sửa' | 'xóa'
): Promise<
    | {
      reply: {
        id: string;
        ticket_id: string;
        author_id: string;
        author_name?: string;
        message: string;
      };
      ticket: { id: string; user_id: string; status: string };
    }
  | { statusCode: number; error: string }
> {
  const { data: existingReply, error: replyErr } = await adminClient
    .from('ticket_replies')
    .select('id, ticket_id, author_id, author_name, message')
    .eq('id', replyId)
    .maybeSingle();

  if (replyErr) {
    return { statusCode: 500, error: `Không tìm thấy phản hồi: ${replyErr.message}` };
  }
  if (!existingReply) {
    return { statusCode: 404, error: 'Phản hồi không tồn tại.' };
  }

  const { data: ticket, error: ticketErr } = await adminClient
    .from('support_tickets')
    .select('id, user_id, status')
    .eq('id', existingReply.ticket_id)
    .maybeSingle();

  if (ticketErr || !ticket) {
    return { statusCode: 404, error: 'Không tìm thấy yêu cầu chứa phản hồi này.' };
  }

  if (ctx.role !== 'admin') {
    if (ticket.user_id !== ctx.user.id || existingReply.author_id !== ctx.user.id) {
      return { statusCode: 403, error: `Bạn chỉ có thể ${actionLabel} phản hồi của chính mình.` };
    }
    if (ticket.status === 'closed') {
      return {
        statusCode: 403,
        error: `Yêu cầu đã được đóng nên không thể ${actionLabel} phản hồi.`,
      };
    }
  }

  return { reply: existingReply, ticket };
}

async function updateTicketReplySafely(
  adminClient: ReturnType<typeof getSupabaseAdmin>,
  replyId: string,
  message: string
): Promise<{ updatedAt: string; error: { message: string } | null }> {
  const nowIso = new Date().toISOString();
  let { error } = await adminClient
    .from('ticket_replies')
    .update({ message, updated_at: nowIso })
    .eq('id', replyId);

  if (error && isMissingSchemaError(error)) {
    const retry = await adminClient
      .from('ticket_replies')
      .update({ message })
      .eq('id', replyId);
    error = retry.error;
  }
  return { updatedAt: nowIso, error };
}

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'POST' && req.method !== 'PATCH' && req.method !== 'DELETE') {
    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
    return;
  }

  try {
    const config = getServerConfig();
    const supabaseAdmin = getSupabaseAdmin(config);
    const ctx = await resolveAppSession(req, supabaseAdmin, config);

    if (!ctx) {
      sendJson(res, 401, { error: 'Vui lòng đăng nhập để thao tác phản hồi.' });
      return;
    }
    if (ctx.refreshedCookieHeader) {
      appendSetCookies(res, [ctx.refreshedCookieHeader]);
    }

    if (req.method === 'POST') {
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

      const markAdmin = ctx.role === 'admin';
      await updateSupportTicketSafely(
        supabaseAdmin,
        ticket.id,
        { status: nextStatus },
        markAdmin,
        true
      );

      await appendTicketActionLog(supabaseAdmin, {
        ticketId: ticket.id,
        actorId: ctx.user.id,
        actorName: ctx.fullName || ctx.username,
        actorRole: ctx.role,
        action: 'reply_created',
        detail: `Nội dung: "${truncateLogText(message, 120)}"`,
        targetId: String(reply.id),
        createdAt: String(reply.created_at || new Date().toISOString()),
      });

      if (nextStatus !== ticket.status) {
        const fromLabel = STATUS_LABELS_VI[ticket.status] || ticket.status;
        const toLabel = STATUS_LABELS_VI[nextStatus] || nextStatus;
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

      sendJson(res, 201, {
        reply,
        status: nextStatus,
        ...(markAdmin ? { adminTouched: true } : {}),
      });
      return;
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody<{ replyId?: string; message?: string }>(req);
      const replyId = typeof body.replyId === 'string' ? body.replyId.trim() : '';
      const message = typeof body.message === 'string' ? body.message.trim() : '';

      if (!replyId) {
        sendJson(res, 400, { error: 'Thiếu mã phản hồi.' });
        return;
      }
      if (!message || message.length > 4000) {
        sendJson(res, 400, { error: 'Nội dung phản hồi phải từ 1 đến 4000 ký tự.' });
        return;
      }

      const authRes = await resolveAuthorizedReply(supabaseAdmin, replyId, ctx, 'chỉnh sửa');
      if ('error' in authRes) {
        sendJson(res, authRes.statusCode, { error: authRes.error });
        return;
      }

      if (message === authRes.reply.message) {
        sendJson(res, 200, {
          ok: true,
          id: authRes.reply.id,
          message,
          updated_at: new Date().toISOString(),
          ...(ctx.role === 'admin' ? { adminTouched: true } : {}),
        });
        return;
      }

      const { updatedAt, error: updateErr } = await updateTicketReplySafely(
        supabaseAdmin,
        authRes.reply.id,
        message
      );

      if (updateErr) {
        sendJson(res, 500, {
          error: `Không thể cập nhật phản hồi: ${updateErr.message}`,
        });
        return;
      }

      const markAdmin = ctx.role === 'admin';
      await updateSupportTicketSafely(supabaseAdmin, authRes.ticket.id, {}, markAdmin, true);

      await appendTicketActionLog(supabaseAdmin, {
        ticketId: authRes.ticket.id,
        actorId: ctx.user.id,
        actorName: ctx.fullName || ctx.username,
        actorRole: ctx.role,
        action: 'reply_edited',
        detail: `"${truncateLogText(authRes.reply.message, 60)}" -> "${truncateLogText(message, 60)}"`,
        targetId: authRes.reply.id,
        createdAt: updatedAt,
      });

      sendJson(res, 200, {
        ok: true,
        id: authRes.reply.id,
        message,
        updated_at: updatedAt,
        ...(markAdmin ? { adminTouched: true } : {}),
      });
      return;
    }

    // DELETE reply
    const body = await readJsonBody<{ replyId?: string }>(req).catch(() => ({
      replyId: undefined,
    }));
    const queryReplyId =
      typeof req.query?.replyId === 'string' ? req.query.replyId.trim() : '';
    const replyId =
      typeof body.replyId === 'string' && body.replyId.trim()
        ? body.replyId.trim()
        : queryReplyId;

    if (!replyId) {
      sendJson(res, 400, { error: 'Thiếu mã phản hồi.' });
      return;
    }

    const authRes = await resolveAuthorizedReply(supabaseAdmin, replyId, ctx, 'xóa');
    if ('error' in authRes) {
      sendJson(res, authRes.statusCode, { error: authRes.error });
      return;
    }

    const { error: delErr } = await supabaseAdmin
      .from('ticket_replies')
      .delete()
      .eq('id', authRes.reply.id);

    if (delErr) {
      sendJson(res, 500, { error: `Không thể xóa phản hồi: ${delErr.message}` });
      return;
    }

    const markAdmin = ctx.role === 'admin';
    await updateSupportTicketSafely(supabaseAdmin, authRes.ticket.id, {}, markAdmin, true);

    const authorTag = authRes.reply.author_name ? ` của ${authRes.reply.author_name}` : '';
    await appendTicketActionLog(supabaseAdmin, {
      ticketId: authRes.ticket.id,
      actorId: ctx.user.id,
      actorName: ctx.fullName || ctx.username,
      actorRole: ctx.role,
      action: 'reply_deleted',
      detail: `Đã xóa phản hồi${authorTag}: "${truncateLogText(authRes.reply.message, 100)}"`,
      targetId: authRes.reply.id,
    });

    sendJson(res, 200, {
      ok: true,
      deletedId: authRes.reply.id,
      ticketId: authRes.ticket.id,
      ...(markAdmin ? { adminTouched: true } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi xử lý phản hồi.';
    sendJson(res, 500, { error: message });
  }
}
