import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingSchemaError, type UserRole } from './authHelpers.js';
import {
  getOrCreateGroupRegistryUser,
  getRegistryUserCached,
} from './tempAccountHelpers.js';

export type TicketActionType =
  | 'ticket_created'
  | 'ticket_edited'
  | 'status_changed'
  | 'status_locked'
  | 'status_unlocked'
  | 'reply_created'
  | 'reply_edited'
  | 'reply_deleted';

export interface TicketActionLogRecord {
  id: string;
  ticket_id: string;
  actor_id: string;
  actor_name: string;
  actor_role: UserRole;
  action: TicketActionType;
  detail: string;
  target_id?: string | null;
  created_at: string;
}

export const STATUS_LABELS_VI: Record<string, string> = {
  open: 'Đang chờ',
  in_progress: 'Đang xử lý',
  answered: 'Đã trả lời',
  closed: 'Đã đóng',
};

export const CATEGORY_LABELS_VI: Record<string, string> = {
  technical: 'Hỗ trợ kỹ thuật',
  simulation: 'Vấn đề mô phỏng',
  account: 'Góp ý sản phẩm',
  other: 'Khác',
};

const MAX_FALLBACK_LOGS_PER_TICKET = 120;

export function truncateLogText(text: string, maxLen = 120): string {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 3)}...`;
}

function parseFallbackLogsMap(raw: unknown): Record<string, TicketActionLogRecord[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, TicketActionLogRecord[]> = {};
  for (const [tid, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!tid || !Array.isArray(list)) continue;
    result[tid] = list
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: String(item.id || crypto.randomUUID()),
        ticket_id: String(item.ticket_id || tid),
        actor_id: String(item.actor_id || ''),
        actor_name: String(item.actor_name || ''),
        actor_role: item.actor_role === 'admin' ? 'admin' : 'normal',
        action: String(item.action || 'ticket_edited') as TicketActionType,
        detail: String(item.detail || ''),
        target_id: item.target_id ? String(item.target_id) : null,
        created_at: String(item.created_at || new Date().toISOString()),
      }));
  }
  return result;
}

export async function appendTicketActionLog(
  adminClient: SupabaseClient,
  entry: {
    ticketId: string;
    actorId: string;
    actorName: string;
    actorRole: UserRole;
    action: TicketActionType;
    detail: string;
    targetId?: string | null;
    createdAt?: string;
  }
): Promise<void> {
  const createdAt = entry.createdAt || new Date().toISOString();
  const payload = {
    ticket_id: entry.ticketId,
    actor_id: entry.actorId,
    actor_name: entry.actorName,
    actor_role: entry.actorRole,
    action: entry.action,
    detail: entry.detail,
    target_id: entry.targetId ?? null,
    created_at: createdAt,
  };

  try {
    const { error } = await adminClient.from('ticket_logs').insert(payload);
    if (!error) return;
    if (!isMissingSchemaError(error)) return;

    const reg = await getOrCreateGroupRegistryUser(adminClient);
    const prevMeta = (reg.app_metadata || {}) as Record<string, unknown>;
    const logsMap = parseFallbackLogsMap(prevMeta.ticket_action_logs);
    const existingList = logsMap[entry.ticketId] || [];
    const nextEntry: TicketActionLogRecord = {
      id: crypto.randomUUID(),
      ...payload,
    };
    logsMap[entry.ticketId] = [...existingList, nextEntry].slice(-MAX_FALLBACK_LOGS_PER_TICKET);

    await adminClient.auth.admin.updateUserById(reg.id, {
      app_metadata: {
        ...prevMeta,
        is_system_registry: true,
        ticket_action_logs: logsMap,
      },
    });
  } catch {
    // Non-blocking audit log write
  }
}

export async function deleteTicketActionLogs(
  adminClient: SupabaseClient,
  ticketId: string
): Promise<void> {
  try {
    const reg = await getRegistryUserCached(adminClient);
    if (!reg) return;
    const prevMeta = (reg.app_metadata || {}) as Record<string, unknown>;
    const logsMap = parseFallbackLogsMap(prevMeta.ticket_action_logs);
    if (!(ticketId in logsMap)) return;
    delete logsMap[ticketId];
    await adminClient.auth.admin.updateUserById(reg.id, {
      app_metadata: {
        ...prevMeta,
        is_system_registry: true,
        ticket_action_logs: logsMap,
      },
    });
  } catch {
    // Best-effort cleanup
  }
}

export async function getTicketActionLogs(
  adminClient: SupabaseClient,
  ticket: {
    id: string;
    user_id: string;
    username?: string;
    user_name?: string;
    subject?: string;
    category?: string;
    created_at?: string;
  },
  replies: Array<{
    id: string;
    author_id: string;
    author_name: string;
    author_role: string;
    message: string;
    created_at: string;
    updated_at?: string;
  }>
): Promise<TicketActionLogRecord[]> {
  let logs: TicketActionLogRecord[] = [];

  try {
    const { data, error } = await adminClient
      .from('ticket_logs')
      .select('*')
      .eq('ticket_id', ticket.id)
      .order('created_at', { ascending: true });

    if (!error && Array.isArray(data)) {
      logs = data.map((row) => ({
        id: String(row.id),
        ticket_id: String(row.ticket_id),
        actor_id: String(row.actor_id || ''),
        actor_name: String(row.actor_name || ''),
        actor_role: row.actor_role === 'admin' ? 'admin' : 'normal',
        action: String(row.action || 'ticket_edited') as TicketActionType,
        detail: String(row.detail || ''),
        target_id: row.target_id ? String(row.target_id) : null,
        created_at: String(row.created_at || ''),
      }));
    } else if (error && isMissingSchemaError(error)) {
      const reg = await getRegistryUserCached(adminClient);
      const logsMap = parseFallbackLogsMap(
        (reg?.app_metadata as Record<string, unknown> | undefined)?.ticket_action_logs
      );
      logs = logsMap[ticket.id] || [];
    }
  } catch {
    logs = [];
  }

  // Synthesize baseline events for legacy tickets/replies created before action logging
  const merged = [...logs];
  const hasCreatedLog = merged.some((l) => l.action === 'ticket_created');
  if (!hasCreatedLog && ticket.created_at) {
    const catLabel =
      CATEGORY_LABELS_VI[String(ticket.category || 'technical')] ||
      String(ticket.category || '');
    merged.push({
      id: `synth-create-${ticket.id}`,
      ticket_id: ticket.id,
      actor_id: ticket.user_id,
      actor_name: String(ticket.user_name || ticket.username || 'Người dùng'),
      actor_role: 'normal',
      action: 'ticket_created',
      detail: `Tạo yêu cầu "${truncateLogText(String(ticket.subject || ''), 90)}" (${catLabel})`,
      target_id: ticket.id,
      created_at: ticket.created_at,
    });
  }

  const loggedReplyCreatedIds = new Set(
    merged
      .filter((l) => l.action === 'reply_created' && l.target_id)
      .map((l) => String(l.target_id))
  );
  for (const r of replies) {
    if (loggedReplyCreatedIds.has(r.id)) continue;
    merged.push({
      id: `synth-reply-${r.id}`,
      ticket_id: ticket.id,
      actor_id: r.author_id,
      actor_name: r.author_name || (r.author_role === 'admin' ? 'Quản trị viên' : 'Người dùng'),
      actor_role: r.author_role === 'admin' ? 'admin' : 'normal',
      action: 'reply_created',
      detail: `Nội dung: "${truncateLogText(r.message, 120)}"`,
      target_id: r.id,
      created_at: r.created_at,
    });
  }

  merged.sort((a, b) => {
    const ta = new Date(a.created_at).getTime();
    const tb = new Date(b.created_at).getTime();
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });

  return merged;
}
