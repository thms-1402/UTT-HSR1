import crypto from 'node:crypto';
import type { ServerResponse } from 'node:http';
import {
  appendSetCookies,
  getServerConfig,
  getSupabaseAdmin,
  isMissingSchemaError,
  isTicketAdminTouched,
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
  CATEGORY_LABELS_VI,
  appendTicketActionLog,
  deleteTicketActionLogs,
  truncateLogText,
} from '../../_lib/ticketLogHelpers.js';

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
      const isSync = req.query?.sync === '1';
      const clientVersion = typeof req.query?.v === 'string' ? req.query.v.trim() : '';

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
              'Dịch vụ hòm thư hỗ trợ hiện chưa sẵn sàng. Vui lòng thử lại sau.',
          });
          return;
        }
        sendJson(res, 500, { error: `Không thể tải danh sách yêu cầu: ${ticketsErr.message}` });
        return;
      }

      const ticketRows = tickets || [];
      const ticketIds = ticketRows.map((t) => String(t.id));
      const lastPostedByUser = new Map<string, string>();
      const trackPostTime = (uid: string, ts?: string | null) => {
        if (!uid || !ts) return;
        const prev = lastPostedByUser.get(uid);
        if (!prev || new Date(ts).getTime() > new Date(prev).getTime()) {
          lastPostedByUser.set(uid, ts);
        }
      };

      for (const t of ticketRows) {
        trackPostTime(String(t.user_id || ''), String(t.created_at || ''));
      }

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
          trackPostTime(String(r.author_id || ''), String(r.created_at || ''));
          const tid = String(r.ticket_id);
          const list = repliesByTicket.get(tid) || [];
          list.push(r);
          repliesByTicket.set(tid, list);
        }
      }

      const hasStatusLockedCol = ticketRows.some((t) =>
        Object.prototype.hasOwnProperty.call(t, 'status_locked')
      );
      const fallbackLockedSet =
        ticketRows.length > 0 && !hasStatusLockedCol
          ? await loadFallbackLockedTicketIds(supabaseAdmin)
          : new Set<string>();

      const versionHasher = crypto.createHash('sha1');
      versionHasher.update(ctx.role);
      for (const t of ticketRows) {
        const tReplies = (repliesByTicket.get(String(t.id)) || []) as Array<{
          id?: unknown;
          updated_at?: unknown;
          created_at?: unknown;
          message?: unknown;
        }>;
        const tLocked = hasStatusLockedCol
          ? Boolean((t as { status_locked?: unknown }).status_locked)
          : fallbackLockedSet.has(String(t.id));
        versionHasher.update(
          `|${t.id}:${t.status}:${tLocked}:${t.updated_at}:${t.subject}:${t.category}:${t.description}:${Boolean(
            (t as { admin_touched?: unknown }).admin_touched
          )}`
        );
        for (const r of tReplies) {
          versionHasher.update(
            `,${r.id}:${r.updated_at || r.created_at}:${String(r.message || '').length}`
          );
        }
      }
      const versionHash = versionHasher.digest('hex').slice(0, 20);

      if (isSync && clientVersion && clientVersion === versionHash) {
        sendJson(res, 200, { unchanged: true, v: versionHash });
        return;
      }

      const userIds = Array.from(
        new Set(ticketRows.map((t) => String(t.user_id || '')).filter(Boolean))
      );

      interface CreatorRow {
        id: string;
        username?: string;
        role?: string;
        auth_provider?: string;
        full_name?: string;
        avatar_url?: string;
        phone?: string;
        email?: string;
        created_at?: string;
        updated_at?: string;
      }

      const creatorsById = new Map<string, CreatorRow>();
      const authInfoById = new Map<
        string,
        {
          createdAt: string;
          lastSignInAt: string;
          hasGoogle: boolean;
          hasZalo: boolean;
        }
      >();

      if (userIds.length > 0) {
        const [{ data: userRows }, authResults] = await Promise.all([
          supabaseAdmin
            .from('users')
            .select('id, username, role, auth_provider, full_name, avatar_url, phone, email, created_at, updated_at')
            .in('id', userIds),
          isSync
            ? Promise.resolve([])
            : Promise.all(
                userIds.map(async (uid) => {
                  try {
                    const { data } = await supabaseAdmin.auth.admin.getUserById(uid);
                    return data?.user || null;
                  } catch {
                    return null;
                  }
                })
              ),
        ]);

        for (const u of (userRows || []) as CreatorRow[]) {
          creatorsById.set(String(u.id), u);
        }

        for (const au of authResults) {
          if (!au) continue;
          const appMeta = (au.app_metadata || {}) as Record<string, unknown>;
          const userMeta = (au.user_metadata || {}) as Record<string, unknown>;
          authInfoById.set(au.id, {
            createdAt: String(au.created_at || ''),
            lastSignInAt: String(au.last_sign_in_at || ''),
            hasGoogle: Boolean(appMeta.google_id || userMeta.google_id),
            hasZalo: Boolean(appMeta.zalo_id || userMeta.zalo_id),
          });
        }
      }

      const sanitizePublicEmail = (rawEmail?: string): string => {
        const em = String(rawEmail || '').trim();
        if (!em || em.toLowerCase().endsWith('@utt-hsr1.vercel.app')) return '';
        return em;
      };

      const enriched = ticketRows.map((t) => {
        const uid = String(t.user_id || '');
        const uRow = creatorsById.get(uid);
        const au = authInfoById.get(uid);
        const fallbackCreator = uid === ctx.user.id ? ctx : null;
        const username = String(uRow?.username || fallbackCreator?.username || t.username || '');
        const fullName = String(
          uRow?.full_name || fallbackCreator?.fullName || t.user_name || username || 'Người dùng'
        );
        const phone = String(uRow?.phone || fallbackCreator?.phone || '');
        const email = sanitizePublicEmail(uRow?.email || fallbackCreator?.email || '');
        const avatarUrl = String(uRow?.avatar_url || fallbackCreator?.avatarUrl || '');
        const creatorRole = uRow?.role === 'admin' || fallbackCreator?.role === 'admin' ? 'admin' : 'normal';
        const authProvider = uRow?.auth_provider === 'zalo' ? 'zalo' : 'google';

        const linkedProviders: Array<'google' | 'zalo'> = [];
        if (au?.hasGoogle || authProvider === 'google') linkedProviders.push('google');
        if (au?.hasZalo || authProvider === 'zalo') {
          if (!linkedProviders.includes('zalo')) linkedProviders.push('zalo');
        }

        const createdAt = String(au?.createdAt || uRow?.created_at || t.created_at || '');
        const lastActiveAt = String(au?.lastSignInAt || uRow?.updated_at || t.updated_at || '');
        const lastPostedAt = String(lastPostedByUser.get(uid) || t.created_at || '');

        const repliesList = (repliesByTicket.get(String(t.id)) || []) as Array<{
          author_role?: unknown;
        }>;
        const adminTouched =
          Boolean((t as { admin_touched?: unknown }).admin_touched) ||
          t.status === 'in_progress' ||
          t.status === 'answered' ||
          repliesList.some((r) => r.author_role === 'admin');

        const statusLocked = hasStatusLockedCol
          ? Boolean((t as { status_locked?: unknown }).status_locked)
          : fallbackLockedSet.has(String(t.id));

        return {
          ...t,
          adminTouched,
          statusLocked,
          replies: repliesList,
          creator: {
            id: uid,
            username,
            fullName,
            avatarUrl,
            phone,
            email,
            role: creatorRole,
            authProvider,
            linkedProviders,
            createdAt,
            lastActiveAt,
            lastPostedAt,
          },
        };
      });

      sendJson(res, 200, {
        unchanged: false,
        v: versionHash,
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
              'Dịch vụ hòm thư hỗ trợ hiện chưa sẵn sàng. Vui lòng thử lại sau.',
          });
          return;
        }
        sendJson(res, 500, { error: `Không thể tạo yêu cầu hỗ trợ: ${insertErr.message}` });
        return;
      }

      const publicCreatorEmail =
        ctx.email && !ctx.email.toLowerCase().endsWith('@utt-hsr1.vercel.app')
          ? ctx.email
          : '';

      const linkedProviders: Array<'google' | 'zalo'> = [];
      if (ctx.googleId) linkedProviders.push('google');
      if (ctx.zaloId) linkedProviders.push('zalo');
      if (linkedProviders.length === 0) linkedProviders.push('google');

      const catLabel = CATEGORY_LABELS_VI[category] || category;
      await appendTicketActionLog(supabaseAdmin, {
        ticketId: inserted.id,
        actorId: ctx.user.id,
        actorName: ctx.fullName || ctx.username,
        actorRole: ctx.role,
        action: 'ticket_created',
        detail: `Tạo yêu cầu "${truncateLogText(subject, 90)}" (${catLabel})`,
        targetId: inserted.id,
        createdAt: String(inserted.created_at || new Date().toISOString()),
      });

      sendJson(res, 201, {
        ticket: {
          ...inserted,
          adminTouched: false,
          statusLocked: false,
          replies: [],
          creator: {
            id: ctx.user.id,
            username: ctx.username,
            fullName: ctx.fullName,
            avatarUrl: ctx.avatarUrl,
            phone: ctx.phone,
            email: publicCreatorEmail,
            role: ctx.role,
            authProvider: ctx.zaloId && !ctx.googleId ? 'zalo' : 'google',
            linkedProviders,
            createdAt: String(ctx.user.created_at || inserted.created_at || ''),
            lastActiveAt: String(ctx.user.last_sign_in_at || inserted.created_at || ''),
            lastPostedAt: String(inserted.created_at || ''),
          },
        },
      });
      return;
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody<{
        ticketId?: string;
        subject?: string;
        category?: string;
        description?: string;
      }>(req);

      const ticketId = typeof body.ticketId === 'string' ? body.ticketId.trim() : '';
      if (!ticketId) {
        sendJson(res, 400, { error: 'Thiếu mã yêu cầu hỗ trợ.' });
        return;
      }

      const hasSubject = 'subject' in body;
      const hasCategory = 'category' in body;
      const hasDescription = 'description' in body;

      const nextSubject = typeof body.subject === 'string' ? body.subject.trim() : '';
      const nextCategory =
        typeof body.category === 'string' && VALID_CATEGORIES.has(body.category)
          ? body.category
          : '';
      const nextDescription =
        typeof body.description === 'string' ? body.description.trim() : '';

      if (hasSubject && (nextSubject.length < 3 || nextSubject.length > 140)) {
        sendJson(res, 400, { error: 'Tiêu đề yêu cầu phải từ 3 đến 140 ký tự.' });
        return;
      }
      if (hasCategory && !nextCategory) {
        sendJson(res, 400, { error: 'Phân loại yêu cầu không hợp lệ.' });
        return;
      }
      if (hasDescription && (nextDescription.length < 5 || nextDescription.length > 4000)) {
        sendJson(res, 400, { error: 'Nội dung yêu cầu phải từ 5 đến 4000 ký tự.' });
        return;
      }

      const { data: ticket, error: ticketErr } = await supabaseAdmin
        .from('support_tickets')
        .select('id, user_id, status, subject, category, description')
        .eq('id', ticketId)
        .maybeSingle();

      if (ticketErr) {
        sendJson(res, 500, { error: `Không tìm thấy yêu cầu: ${ticketErr.message}` });
        return;
      }
      if (!ticket) {
        sendJson(res, 404, { error: 'Yêu cầu hỗ trợ không tồn tại.' });
        return;
      }

      const adminTouched = await isTicketAdminTouched(supabaseAdmin, ticket);
      if (ctx.role !== 'admin') {
        if (ticket.user_id !== ctx.user.id) {
          sendJson(res, 403, { error: 'Bạn không có quyền chỉnh sửa yêu cầu này.' });
          return;
        }
        if (adminTouched) {
          sendJson(res, 403, {
            error: 'Yêu cầu đã có quản trị viên thao tác nên không thể chỉnh sửa.',
          });
          return;
        }
      }

      const patch: Record<string, string> = {};
      if (hasSubject && nextSubject !== ticket.subject) patch.subject = nextSubject;
      if (hasCategory && nextCategory !== ticket.category) patch.category = nextCategory;
      if (hasDescription && nextDescription !== ticket.description) {
        patch.description = nextDescription;
      }

      const markAdmin = ctx.role === 'admin' && !adminTouched;
      if (Object.keys(patch).length > 0 || markAdmin) {
        const { error: updateErr } = await updateSupportTicketSafely(
          supabaseAdmin,
          ticket.id,
          patch,
          ctx.role === 'admin',
          true
        );

        if (updateErr) {
          sendJson(res, 500, {
            error: `Không thể cập nhật yêu cầu: ${updateErr.message}`,
          });
          return;
        }
      }

      const editChanges: string[] = [];
      if (patch.subject) {
        editChanges.push(
          `tiêu đề "${truncateLogText(String(ticket.subject || ''), 45)}" -> "${truncateLogText(patch.subject, 45)}"`
        );
      }
      if (patch.category) {
        editChanges.push(
          `phân loại "${CATEGORY_LABELS_VI[String(ticket.category)] || ticket.category}" -> "${CATEGORY_LABELS_VI[patch.category] || patch.category}"`
        );
      }
      if (patch.description) {
        editChanges.push(`nội dung ("${truncateLogText(patch.description, 80)}")`);
      }
      if (editChanges.length > 0) {
        await appendTicketActionLog(supabaseAdmin, {
          ticketId: ticket.id,
          actorId: ctx.user.id,
          actorName: ctx.fullName || ctx.username,
          actorRole: ctx.role,
          action: 'ticket_edited',
          detail: `Cập nhật ${editChanges.join('; ')}`,
          targetId: ticket.id,
        });
      }

      sendJson(res, 200, {
        ok: true,
        id: ticket.id,
        updated_at: new Date().toISOString(),
        ...patch,
        adminTouched: ctx.role === 'admin' ? true : adminTouched,
      });
      return;
    }

    if (req.method === 'DELETE') {
      const body = await readJsonBody<{ ticketId?: string }>(req).catch(() => ({
        ticketId: undefined,
      }));
      const queryTicketId =
        typeof req.query?.ticketId === 'string' ? req.query.ticketId.trim() : '';
      const ticketId =
        typeof body.ticketId === 'string' && body.ticketId.trim()
          ? body.ticketId.trim()
          : queryTicketId;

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
        sendJson(res, 500, { error: `Không tìm thấy yêu cầu: ${ticketErr.message}` });
        return;
      }
      if (!ticket) {
        sendJson(res, 404, { error: 'Yêu cầu hỗ trợ không tồn tại.' });
        return;
      }

      const adminTouched = await isTicketAdminTouched(supabaseAdmin, ticket);
      if (ctx.role !== 'admin') {
        if (ticket.user_id !== ctx.user.id) {
          sendJson(res, 403, { error: 'Bạn không có quyền xóa yêu cầu này.' });
          return;
        }
        if (adminTouched) {
          sendJson(res, 403, {
            error: 'Yêu cầu đã có quản trị viên thao tác nên không thể xóa.',
          });
          return;
        }
      }

      await supabaseAdmin.from('ticket_replies').delete().eq('ticket_id', ticket.id);
      const { error: delErr } = await supabaseAdmin
        .from('support_tickets')
        .delete()
        .eq('id', ticket.id);

      if (delErr) {
        sendJson(res, 500, { error: `Không thể xóa yêu cầu: ${delErr.message}` });
        return;
      }

      if (!Object.prototype.hasOwnProperty.call(ticket, 'status_locked')) {
        await setFallbackTicketLocked(supabaseAdmin, ticket.id, false).catch(() => undefined);
      }
      await deleteTicketActionLogs(supabaseAdmin, ticket.id);

      sendJson(res, 200, { ok: true, deletedId: ticket.id });
      return;
    }

    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi xử lý hòm thư hỗ trợ.';
    sendJson(res, 500, { error: message });
  }
}
