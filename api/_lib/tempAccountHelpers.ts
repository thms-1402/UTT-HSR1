import crypto from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  appendSetCookies,
  getServerConfig,
  getSupabaseAdmin,
  isMissingSchemaError,
  issueSupabaseSessionForEmail,
  sealPayload,
  sendJson,
  syncPublicUserRow,
  unsealPayload,
  type ServerAuthConfig,
  type UserRole,
  type VercelRequestLike,
} from './authHelpers.js';
import { resolveAppSession, type AuthenticatedSession } from './sessionStore.js';

export type TempAccountStatus =
  | 'pending_activation'
  | 'ready'
  | 'active'
  | 'expired'
  | 'revoked';

export interface TempAccountGroupRecord {
  id: string;
  name: string;
  activationAt: string | null;
  expiresAt: string;
  note: string;
  createdBy: string | null;
  createdAt: string;
}

export interface TempAccountRecord {
  userId: string;
  groupId: string | null;
  groupName: string;
  username: string;
  displayName: string;
  role: UserRole;
  activationAt: string | null;
  expiresAt: string;
  activatedAt: string | null;
  advancedSecurity: boolean;
  maxSessions: number;
  sessionTtlMinutes: number;
  isRevoked: boolean;
  note: string;
  createdBy: string | null;
  createdAt: string;
}

export const SITE_TIMEZONE = 'Asia/Ho_Chi_Minh';

export function formatDateTimeGmt7(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false,
    timeZone: SITE_TIMEZONE,
  });
}

export function parseOptionalIsoDate(raw: unknown): string | null | 'invalid' {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') return 'invalid';
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Interpret bare ISO-like datetimes without an explicit offset as GMT+7.
  const bareDateTimeMatch = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(
    trimmed
  );
  const normalized = bareDateTimeMatch ? `${trimmed.replace(' ', 'T')}+07:00` : trimmed;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return 'invalid';
  return d.toISOString();
}

interface TempAccessTokenEnvelope {
  typ: 'temp_access';
  userId: string;
  exp: number;
}

export function isUserDisabled(
  authUser: User,
  dbUserRow?: { disabled_at?: unknown } | null
): boolean {
  const appMeta = (authUser.app_metadata || {}) as Record<string, unknown>;
  if (appMeta.is_disabled === true) return true;
  if (dbUserRow?.disabled_at) return true;
  const bannedUntil = (authUser as unknown as { banned_until?: string | null }).banned_until;
  if (bannedUntil) {
    const t = new Date(bannedUntil).getTime();
    if (!Number.isNaN(t) && t > Date.now()) return true;
  }
  return false;
}

export function extractTempAccountFromAuthUser(user: User): TempAccountRecord | null {
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  const raw = appMeta.temp_account as Record<string, unknown> | undefined;
  if (!appMeta.is_temporary && !raw) return null;
  if (!raw || !raw.expiresAt) return null;

  return {
    userId: user.id,
    groupId: raw.groupId ? String(raw.groupId) : null,
    groupName: String(raw.groupName || ''),
    username: String(raw.username || appMeta.username || user.email || user.id),
    displayName: String(
      raw.displayName || (user.user_metadata as Record<string, unknown>)?.full_name || ''
    ),
    role: raw.role === 'admin' || appMeta.role === 'admin' ? 'admin' : 'normal',
    activationAt: raw.activationAt ? String(raw.activationAt) : null,
    expiresAt: String(raw.expiresAt),
    activatedAt: raw.activatedAt ? String(raw.activatedAt) : null,
    advancedSecurity: Boolean(raw.advancedSecurity),
    maxSessions: Math.max(1, Number(raw.maxSessions) || 1),
    sessionTtlMinutes: Math.max(1, Number(raw.sessionTtlMinutes) || 480),
    isRevoked: Boolean(raw.isRevoked),
    note: String(raw.note || ''),
    createdBy: raw.createdBy ? String(raw.createdBy) : null,
    createdAt: String(raw.createdAt || user.created_at || new Date().toISOString()),
  };
}

export function mapDbTempRowToRecord(row: Record<string, unknown>): TempAccountRecord {
  return {
    userId: String(row.user_id),
    groupId: row.group_id ? String(row.group_id) : null,
    groupName: String(row.group_name || ''),
    username: String(row.username || ''),
    displayName: String(row.display_name || ''),
    role: row.role === 'admin' ? 'admin' : 'normal',
    activationAt: row.activation_at ? String(row.activation_at) : null,
    expiresAt: String(row.expires_at),
    activatedAt: row.activated_at ? String(row.activated_at) : null,
    advancedSecurity: Boolean(row.advanced_security),
    maxSessions: Math.max(1, Number(row.max_sessions) || 1),
    sessionTtlMinutes: Math.max(1, Number(row.session_ttl_minutes) || 480),
    isRevoked: Boolean(row.is_revoked),
    note: String(row.note || ''),
    createdBy: row.created_by ? String(row.created_by) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export async function getTempAccountForUser(
  adminClient: SupabaseClient,
  user: User
): Promise<TempAccountRecord | null> {
  try {
    const { data, error } = await adminClient
      .from('temporary_accounts')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (!error && data) {
      return mapDbTempRowToRecord(data as Record<string, unknown>);
    }
    if (error && !isMissingSchemaError(error)) {
      // Fall through to app_metadata backup
    }
  } catch {
    // Fall through to app_metadata backup
  }
  return extractTempAccountFromAuthUser(user);
}

export async function saveTempAccountRecord(
  adminClient: SupabaseClient,
  authUser: User,
  record: TempAccountRecord,
  extraMeta?: Record<string, unknown>
): Promise<void> {
  const prevAppMeta = (authUser.app_metadata || {}) as Record<string, unknown>;
  const { error: authErr } = await adminClient.auth.admin.updateUserById(authUser.id, {
    app_metadata: {
      ...prevAppMeta,
      role: record.role,
      username: record.username,
      is_temporary: true,
      temp_account: {
        groupId: record.groupId,
        groupName: record.groupName,
        username: record.username,
        displayName: record.displayName,
        role: record.role,
        activationAt: record.activationAt,
        expiresAt: record.expiresAt,
        activatedAt: record.activatedAt,
        advancedSecurity: record.advancedSecurity,
        maxSessions: record.maxSessions,
        sessionTtlMinutes: record.sessionTtlMinutes,
        isRevoked: record.isRevoked,
        note: record.note,
        createdBy: record.createdBy,
        createdAt: record.createdAt,
      },
      ...(extraMeta || {}),
    },
    user_metadata: {
      ...((authUser.user_metadata || {}) as Record<string, unknown>),
      full_name: record.displayName || record.username,
      username: record.username,
    },
  });

  if (authErr) {
    throw new Error(`Không thể cập nhật dữ liệu tài khoản tạm thời: ${authErr.message}`);
  }

  try {
    const baseRow = {
      user_id: record.userId,
      username: record.username,
      display_name: record.displayName,
      role: record.role,
      activation_at: record.activationAt,
      expires_at: record.expiresAt,
      activated_at: record.activatedAt,
      max_sessions: record.maxSessions,
      session_ttl_minutes: record.sessionTtlMinutes,
      is_revoked: record.isRevoked,
      note: record.note,
      created_by: record.createdBy,
    };
    let { error: tblErr } = await adminClient
      .from('temporary_accounts')
      .upsert(
        {
          ...baseRow,
          advanced_security: record.advancedSecurity,
          group_id: record.groupId,
          group_name: record.groupName,
        },
        { onConflict: 'user_id' }
      );
    if (tblErr && isMissingSchemaError(tblErr)) {
      const retry = await adminClient
        .from('temporary_accounts')
        .upsert(baseRow, { onConflict: 'user_id' });
      tblErr = retry.error;
    }
    if (tblErr && !isMissingSchemaError(tblErr)) {
      console.warn('temporary_accounts upsert warning:', tblErr.message);
    }
  } catch {
    // Graceful fallback if table hasn't been migrated yet
  }
}

export async function patchTempAccountRecord(
  adminClient: SupabaseClient,
  authUser: User,
  updatedRecord: TempAccountRecord,
  prevRecord: TempAccountRecord,
  opts?: { newPassword?: string }
): Promise<void> {
  const dbPatch: Record<string, unknown> = {};
  if (updatedRecord.displayName !== prevRecord.displayName) {
    dbPatch.display_name = updatedRecord.displayName;
  }
  if (updatedRecord.role !== prevRecord.role) {
    dbPatch.role = updatedRecord.role;
  }
  if (updatedRecord.activationAt !== prevRecord.activationAt) {
    dbPatch.activation_at = updatedRecord.activationAt;
  }
  if (updatedRecord.expiresAt !== prevRecord.expiresAt) {
    dbPatch.expires_at = updatedRecord.expiresAt;
  }
  if (updatedRecord.activatedAt !== prevRecord.activatedAt) {
    dbPatch.activated_at = updatedRecord.activatedAt;
  }
  if (updatedRecord.maxSessions !== prevRecord.maxSessions) {
    dbPatch.max_sessions = updatedRecord.maxSessions;
  }
  if (updatedRecord.sessionTtlMinutes !== prevRecord.sessionTtlMinutes) {
    dbPatch.session_ttl_minutes = updatedRecord.sessionTtlMinutes;
  }
  if (updatedRecord.isRevoked !== prevRecord.isRevoked) {
    dbPatch.is_revoked = updatedRecord.isRevoked;
  }
  if (updatedRecord.note !== prevRecord.note) {
    dbPatch.note = updatedRecord.note;
  }
  if (updatedRecord.advancedSecurity !== prevRecord.advancedSecurity) {
    dbPatch.advanced_security = updatedRecord.advancedSecurity;
  }
  if (updatedRecord.groupId !== prevRecord.groupId) {
    dbPatch.group_id = updatedRecord.groupId;
  }
  if (updatedRecord.groupName !== prevRecord.groupName) {
    dbPatch.group_name = updatedRecord.groupName;
  }

  const hasFieldChanges = Object.keys(dbPatch).length > 0;
  if (!hasFieldChanges && !opts?.newPassword) {
    return;
  }

  const prevAppMeta = (authUser.app_metadata || {}) as Record<string, unknown>;
  const prevUserMeta = (authUser.user_metadata || {}) as Record<string, unknown>;
  const { error: authErr } = await adminClient.auth.admin.updateUserById(authUser.id, {
    ...(opts?.newPassword ? { password: opts.newPassword } : {}),
    ...(hasFieldChanges
      ? {
          app_metadata: {
            ...prevAppMeta,
            role: updatedRecord.role,
            username: updatedRecord.username,
            is_temporary: true,
            temp_account: {
              groupId: updatedRecord.groupId,
              groupName: updatedRecord.groupName,
              username: updatedRecord.username,
              displayName: updatedRecord.displayName,
              role: updatedRecord.role,
              activationAt: updatedRecord.activationAt,
              expiresAt: updatedRecord.expiresAt,
              activatedAt: updatedRecord.activatedAt,
              advancedSecurity: updatedRecord.advancedSecurity,
              maxSessions: updatedRecord.maxSessions,
              sessionTtlMinutes: updatedRecord.sessionTtlMinutes,
              isRevoked: updatedRecord.isRevoked,
              note: updatedRecord.note,
              createdBy: updatedRecord.createdBy,
              createdAt: updatedRecord.createdAt,
            },
          },
          ...(updatedRecord.displayName !== prevRecord.displayName
            ? {
                user_metadata: {
                  ...prevUserMeta,
                  full_name: updatedRecord.displayName || updatedRecord.username,
                },
              }
            : {}),
        }
      : {}),
  });

  if (authErr) {
    throw new Error(`Không thể cập nhật dữ liệu tài khoản tạm thời: ${authErr.message}`);
  }

  if (!hasFieldChanges) return;

  try {
    let { error: updErr } = await adminClient
      .from('temporary_accounts')
      .update(dbPatch)
      .eq('user_id', updatedRecord.userId);

    if (updErr && isMissingSchemaError(updErr)) {
      const basePatch = { ...dbPatch };
      delete basePatch.advanced_security;
      delete basePatch.group_id;
      delete basePatch.group_name;
      if (Object.keys(basePatch).length > 0) {
        const retry = await adminClient
          .from('temporary_accounts')
          .update(basePatch)
          .eq('user_id', updatedRecord.userId);
        updErr = retry.error;
      }
    }
    if (updErr && !isMissingSchemaError(updErr)) {
      console.warn('temporary_accounts patch warning:', updErr.message);
    }
  } catch {
    // Graceful fallback if table hasn't been migrated yet
  }
}

export function computeTempAccountStatus(
  record: TempAccountRecord,
  nowMs = Date.now()
): TempAccountStatus {
  if (record.isRevoked) return 'revoked';
  const expMs = new Date(record.expiresAt).getTime();
  if (Number.isNaN(expMs) || expMs <= nowMs) return 'expired';
  if (record.activationAt) {
    const actMs = new Date(record.activationAt).getTime();
    if (!Number.isNaN(actMs) && nowMs < actMs) {
      return 'pending_activation';
    }
  }
  return record.activatedAt ? 'active' : 'ready';
}

export function validateTempAccountAccess(
  record: TempAccountRecord,
  nowMs = Date.now()
): { ok: true } | { ok: false; reason: string } {
  if (record.isRevoked) {
    return { ok: false, reason: 'Tài khoản tạm thời này đã bị quản trị viên thu hồi.' };
  }
  const expMs = new Date(record.expiresAt).getTime();
  if (Number.isNaN(expMs) || expMs <= nowMs) {
    return { ok: false, reason: 'Tài khoản tạm thời này đã hết hạn sử dụng.' };
  }
  if (record.activationAt) {
    const actMs = new Date(record.activationAt).getTime();
    if (!Number.isNaN(actMs) && nowMs < actMs) {
      const formatted = formatDateTimeGmt7(record.activationAt);
      return {
        ok: false,
        reason: `Tài khoản tạm thời chưa đến thời gian kích hoạt (mở từ ${formatted}).`,
      };
    }
  }
  return { ok: true };
}

export function computeTempSessionTtlSeconds(
  record: TempAccountRecord,
  nowMs = Date.now()
): number {
  const expMs = new Date(record.expiresAt).getTime();
  const remainingSec = Math.max(30, Math.floor((expMs - nowMs) / 1000));
  if (!record.advancedSecurity) {
    return remainingSec;
  }
  const configuredSec = Math.max(60, Math.floor(record.sessionTtlMinutes * 60));
  return Math.min(remainingSec, configuredSec);
}

export async function countActiveUserSessions(
  adminClient: SupabaseClient,
  userId: string
): Promise<number> {
  try {
    const nowIso = new Date().toISOString();
    const { count, error } = await adminClient
      .from('app_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .is('revoked_at', null)
      .gt('expires_at', nowIso);

    if (error) return 0;
    return Number(count || 0);
  } catch {
    return 0;
  }
}

export async function revokeAllUserSessions(
  adminClient: SupabaseClient,
  userId: string
): Promise<void> {
  try {
    await adminClient
      .from('app_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', userId)
      .is('revoked_at', null);
  } catch {
    // Ignore if app_sessions table missing
  }
}

export async function markTempAccountActivated(
  adminClient: SupabaseClient,
  authUser: User,
  record: TempAccountRecord
): Promise<TempAccountRecord> {
  if (record.activatedAt) return record;
  const updated: TempAccountRecord = {
    ...record,
    activatedAt: new Date().toISOString(),
  };
  await saveTempAccountRecord(adminClient, authUser, updated);
  return updated;
}

export function createTempAccessToken(
  record: TempAccountRecord,
  config: ServerAuthConfig
): string {
  const expMs = new Date(record.expiresAt).getTime();
  return sealPayload(
    {
      typ: 'temp_access',
      userId: record.userId,
      exp: expMs,
    } satisfies TempAccessTokenEnvelope,
    config.cookieSecret
  );
}

export function verifyTempAccessToken(
  token: string,
  config: ServerAuthConfig
): { userId: string } | null {
  const env = unsealPayload<TempAccessTokenEnvelope>(token, config.cookieSecret);
  if (!env || env.typ !== 'temp_access' || !env.userId) return null;
  return { userId: env.userId };
}

export async function requireAdminSession(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<{
  config: ServerAuthConfig;
  supabaseAdmin: SupabaseClient;
  ctx: AuthenticatedSession;
} | null> {
  const config = getServerConfig();
  const supabaseAdmin = getSupabaseAdmin(config);
  const ctx = await resolveAppSession(req, supabaseAdmin, config);

  if (!ctx) {
    sendJson(res, 401, { error: 'Vui lòng đăng nhập để tiếp tục.' });
    return null;
  }
  if (ctx.refreshedCookieHeader) {
    appendSetCookies(res, [ctx.refreshedCookieHeader]);
  }
  if (ctx.role !== 'admin') {
    sendJson(res, 403, { error: 'Chỉ quản trị viên mới có quyền truy cập chức năng này.' });
    return null;
  }
  return { config, supabaseAdmin, ctx };
}

const TEMP_GROUP_REGISTRY_EMAIL = '__sys_temp_groups__@utt-hsr1.vercel.app';

export function isSystemRegistryUser(user: User): boolean {
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  return (
    appMeta.is_system_registry === true ||
    String(user.email || '').toLowerCase() === TEMP_GROUP_REGISTRY_EMAIL
  );
}

export async function listAllAuthUsers(
  adminClient: SupabaseClient,
  opts?: { includeSystem?: boolean }
): Promise<User[]> {
  const result: User[] = [];
  let page = 1;
  const perPage = 1000;
  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`Không thể tải danh sách tài khoản: ${error.message}`);
    }
    const users = data?.users || [];
    for (const u of users) {
      if (!opts?.includeSystem && isSystemRegistryUser(u)) continue;
      result.push(u);
    }
    if (users.length < perPage) break;
    page += 1;
  }
  return result;
}

let cachedRegistryUserId: string | null = null;

export async function getRegistryUserCached(
  adminClient: SupabaseClient
): Promise<User | null> {
  if (cachedRegistryUserId) {
    try {
      const { data, error } = await adminClient.auth.admin.getUserById(cachedRegistryUserId);
      if (!error && data?.user) return data.user;
    } catch {
      cachedRegistryUserId = null;
    }
  }
  const all = await listAllAuthUsers(adminClient, { includeSystem: true });
  const existing = all.find(
    (u) =>
      String(u.email || '').toLowerCase() === TEMP_GROUP_REGISTRY_EMAIL ||
      (u.app_metadata as Record<string, unknown>)?.is_system_registry === true
  );
  if (existing) {
    cachedRegistryUserId = existing.id;
    return existing;
  }
  return null;
}

export async function getOrCreateGroupRegistryUser(adminClient: SupabaseClient): Promise<User> {
  const existing = await getRegistryUserCached(adminClient);
  if (existing) return existing;

  const { data, error } = await adminClient.auth.admin.createUser({
    email: TEMP_GROUP_REGISTRY_EMAIL,
    password: crypto.randomBytes(24).toString('hex'),
    email_confirm: true,
    ban_duration: '876000h',
    app_metadata: {
      is_system_registry: true,
      temp_groups: [],
      locked_ticket_ids: [],
    },
    user_metadata: {
      full_name: 'System Group Registry',
    },
  });
  if (error || !data?.user) {
    throw new Error(`Không thể khởi tạo kho lưu nhóm: ${error?.message || 'Lỗi máy chủ'}`);
  }
  cachedRegistryUserId = data.user.id;
  return data.user;
}

export async function loadFallbackTempGroups(
  adminClient: SupabaseClient
): Promise<TempAccountGroupRecord[]> {
  try {
    const all = await listAllAuthUsers(adminClient, { includeSystem: true });
    const reg = all.find(
      (u) =>
        String(u.email || '').toLowerCase() === TEMP_GROUP_REGISTRY_EMAIL ||
        (u.app_metadata as Record<string, unknown>)?.is_system_registry === true
    );
    const raw = (reg?.app_metadata as Record<string, unknown> | undefined)?.temp_groups;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x) => ({
        id: String(x.id || ''),
        name: String(x.name || ''),
        activationAt: x.activationAt ? String(x.activationAt) : null,
        expiresAt: String(x.expiresAt || ''),
        note: String(x.note || ''),
        createdBy: x.createdBy ? String(x.createdBy) : null,
        createdAt: String(x.createdAt || new Date().toISOString()),
      }))
      .filter((g) => Boolean(g.id && g.name));
  } catch {
    return [];
  }
}

export async function saveFallbackTempGroups(
  adminClient: SupabaseClient,
  groups: TempAccountGroupRecord[]
): Promise<void> {
  const reg = await getOrCreateGroupRegistryUser(adminClient);
  const prevMeta = (reg.app_metadata || {}) as Record<string, unknown>;
  const { error } = await adminClient.auth.admin.updateUserById(reg.id, {
    app_metadata: {
      ...prevMeta,
      is_system_registry: true,
      temp_groups: groups,
    },
  });
  if (error) {
    throw new Error(`Không thể lưu nhóm tài khoản tạm thời: ${error.message}`);
  }
}

export async function loadFallbackLockedTicketIds(
  adminClient: SupabaseClient
): Promise<Set<string>> {
  try {
    const reg = await getRegistryUserCached(adminClient);
    const raw = (reg?.app_metadata as Record<string, unknown> | undefined)?.locked_ticket_ids;
    if (!Array.isArray(raw)) return new Set();
    return new Set(raw.map((id) => String(id || '').trim()).filter(Boolean));
  } catch {
    return new Set();
  }
}

export async function setFallbackTicketLocked(
  adminClient: SupabaseClient,
  ticketId: string,
  locked: boolean
): Promise<void> {
  const cleanId = ticketId.trim();
  if (!cleanId) return;
  const reg = await getOrCreateGroupRegistryUser(adminClient);
  const prevMeta = (reg.app_metadata || {}) as Record<string, unknown>;
  const existing = Array.isArray(prevMeta.locked_ticket_ids)
    ? prevMeta.locked_ticket_ids.map((id) => String(id || '').trim()).filter(Boolean)
    : [];
  const nextSet = new Set(existing);
  if (locked) nextSet.add(cleanId);
  else nextSet.delete(cleanId);

  const { error } = await adminClient.auth.admin.updateUserById(reg.id, {
    app_metadata: {
      ...prevMeta,
      is_system_registry: true,
      locked_ticket_ids: Array.from(nextSet),
    },
  });
  if (error) {
    throw new Error(`Không thể cập nhật khóa tình trạng yêu cầu: ${error.message}`);
  }
}

export async function loadActiveSessionsCountByUser(
  adminClient: SupabaseClient
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await adminClient
      .from('app_sessions')
      .select('user_id')
      .is('revoked_at', null)
      .gt('expires_at', nowIso);

    if (!error && data) {
      for (const row of data) {
        const uid = String(row.user_id || '');
        if (uid) counts.set(uid, (counts.get(uid) || 0) + 1);
      }
    }
  } catch {
    // Ignore if app_sessions table missing
  }
  return counts;
}

export async function deleteAccountCompletely(
  adminClient: SupabaseClient,
  targetUserId: string
): Promise<void> {
  try {
    await adminClient.from('app_sessions').delete().eq('user_id', targetUserId);
  } catch {
    // Ignore
  }
  try {
    await adminClient.from('temporary_accounts').delete().eq('user_id', targetUserId);
  } catch {
    // Ignore
  }
  try {
    await adminClient.from('users').delete().eq('id', targetUserId);
  } catch {
    // Ignore
  }
  const { error: delErr } = await adminClient.auth.admin.deleteUser(targetUserId);
  if (delErr) {
    throw new Error(`Không thể xóa tài khoản: ${delErr.message}`);
  }
}

export function mapDbGroupRowToRecord(row: Record<string, unknown>): TempAccountGroupRecord {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    activationAt: row.activation_at ? String(row.activation_at) : null,
    expiresAt: String(row.expires_at),
    note: String(row.note || ''),
    createdBy: row.created_by ? String(row.created_by) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export async function createSingleTempAccount(
  adminClient: SupabaseClient,
  config: ServerAuthConfig,
  params: {
    sanitizedUsername: string;
    displayName: string;
    password: string;
    role: UserRole;
    activationAt: string | null;
    expiresAt: string;
    advancedSecurity: boolean;
    maxSessions: number;
    sessionTtlMinutes: number;
    note: string;
    createdBy: string;
    groupId: string | null;
    groupName: string;
    preCreateSession: boolean;
  }
): Promise<{
  tempAccount: TempAccountRecord & {
    status: TempAccountStatus;
    activeSessionCount: number;
    accessTokenLinkPath: string;
  };
  credentials: {
    username: string;
    displayName: string;
    password: string;
    accessTokenLinkPath: string;
    preCreatedSessionId: string | null;
  };
}> {
  const authEmail = `temp_${params.sanitizedUsername}@utt-hsr1.vercel.app`;
  const nowIso = new Date().toISOString();

  const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
    email: authEmail,
    password: params.password,
    email_confirm: true,
    app_metadata: {
      role: params.role,
      username: params.sanitizedUsername,
      is_temporary: true,
    },
    user_metadata: {
      full_name: params.displayName,
      username: params.sanitizedUsername,
    },
  });

  if (createErr || !created?.user) {
    throw new Error(
      `Không thể tạo tài khoản "${params.sanitizedUsername}": ${createErr?.message || 'Lỗi máy chủ.'}`
    );
  }

  const record: TempAccountRecord = {
    userId: created.user.id,
    groupId: params.groupId,
    groupName: params.groupName,
    username: params.sanitizedUsername,
    displayName: params.displayName,
    role: params.role,
    activationAt: params.activationAt,
    expiresAt: params.expiresAt,
    activatedAt: null,
    advancedSecurity: params.advancedSecurity,
    maxSessions: params.maxSessions,
    sessionTtlMinutes: params.sessionTtlMinutes,
    isRevoked: false,
    note: params.note,
    createdBy: params.createdBy,
    createdAt: nowIso,
  };

  await saveTempAccountRecord(adminClient, created.user, record);
  await syncPublicUserRow(adminClient, created.user, { forceRole: params.role });

  let preCreatedSessionId: string | null = null;
  if (params.advancedSecurity && params.preCreateSession) {
    const canActivateNow = validateTempAccountAccess(record, Date.now());
    if (canActivateNow.ok) {
      const sbSess = await issueSupabaseSessionForEmail(adminClient, config, authEmail);
      const ttlSec = computeTempSessionTtlSeconds(record);
      const sessExpIso = new Date(Date.now() + ttlSec * 1000).toISOString();
      const { data: sessRow } = await adminClient
        .from('app_sessions')
        .insert({
          user_id: created.user.id,
          access_token: sbSess.accessToken,
          refresh_token: sbSess.refreshToken,
          oauth_provider: 'temporary',
          oauth_access_token: '',
          expires_at: sessExpIso,
        })
        .select('id')
        .maybeSingle();

      if (sessRow?.id) {
        preCreatedSessionId = String(sessRow.id);
        record.activatedAt = new Date().toISOString();
        await saveTempAccountRecord(adminClient, created.user, record);
      }
    }
  }

  const accessTokenLinkPath = `/auth?temp_token=${encodeURIComponent(
    createTempAccessToken(record, config)
  )}`;

  return {
    tempAccount: {
      ...record,
      status: computeTempAccountStatus(record),
      activeSessionCount: preCreatedSessionId ? 1 : 0,
      accessTokenLinkPath,
    },
    credentials: {
      username: params.sanitizedUsername,
      displayName: params.displayName,
      password: params.password,
      accessTokenLinkPath,
      preCreatedSessionId,
    },
  };
}

export async function loadAllTempGroupRecords(
  adminClient: SupabaseClient
): Promise<TempAccountGroupRecord[]> {
  const byId = new Map<string, TempAccountGroupRecord>();
  try {
    const { data, error } = await adminClient
      .from('temporary_account_groups')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error && data) {
      for (const row of data as Array<Record<string, unknown>>) {
        const rec = mapDbGroupRowToRecord(row);
        byId.set(rec.id, rec);
      }
    }
  } catch {
    // Ignore
  }

  const fallback = await loadFallbackTempGroups(adminClient);
  for (const g of fallback) {
    if (!byId.has(g.id)) byId.set(g.id, g);
  }
  return Array.from(byId.values());
}

export async function createTempGroupRecord(
  adminClient: SupabaseClient,
  params: {
    name: string;
    activationAt: string | null;
    expiresAt: string;
    note: string;
    createdBy: string;
  }
): Promise<TempAccountGroupRecord> {
  const fallbackId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  try {
    const { data, error } = await adminClient
      .from('temporary_account_groups')
      .insert({
        name: params.name,
        activation_at: params.activationAt,
        expires_at: params.expiresAt,
        note: params.note,
        created_by: params.createdBy,
      })
      .select('*')
      .single();

    if (!error && data) {
      return mapDbGroupRowToRecord(data as Record<string, unknown>);
    }
    if (error && !isMissingSchemaError(error)) {
      throw new Error(`Không thể tạo nhóm tài khoản tạm thời: ${error.message}`);
    }
  } catch (err) {
    if (err instanceof Error && !isMissingSchemaError({ message: err.message })) {
      throw err;
    }
  }

  // Persistent fallback in system registry metadata when temporary_account_groups table is not yet migrated
  const newGroup: TempAccountGroupRecord = {
    id: fallbackId,
    name: params.name,
    activationAt: params.activationAt,
    expiresAt: params.expiresAt,
    note: params.note,
    createdBy: params.createdBy,
    createdAt: nowIso,
  };
  const existingGroups = await loadFallbackTempGroups(adminClient);
  await saveFallbackTempGroups(adminClient, [newGroup, ...existingGroups]);
  return newGroup;
}

export async function findTempGroupById(
  adminClient: SupabaseClient,
  groupId: string
): Promise<TempAccountGroupRecord | null> {
  try {
    const { data, error } = await adminClient
      .from('temporary_account_groups')
      .select('*')
      .eq('id', groupId)
      .maybeSingle();
    if (!error && data) {
      return mapDbGroupRowToRecord(data as Record<string, unknown>);
    }
  } catch {
    // Fall back to metadata registry
  }
  const fallback = await loadFallbackTempGroups(adminClient);
  return fallback.find((g) => g.id === groupId) || null;
}

export async function patchTempGroupFields(
  adminClient: SupabaseClient,
  currentGroup: TempAccountGroupRecord,
  nextGroup: TempAccountGroupRecord
): Promise<void> {
  const dbPatch: Record<string, unknown> = {};
  if (nextGroup.name !== currentGroup.name) dbPatch.name = nextGroup.name;
  if (nextGroup.activationAt !== currentGroup.activationAt) {
    dbPatch.activation_at = nextGroup.activationAt;
  }
  if (nextGroup.expiresAt !== currentGroup.expiresAt) dbPatch.expires_at = nextGroup.expiresAt;
  if (nextGroup.note !== currentGroup.note) dbPatch.note = nextGroup.note;

  if (Object.keys(dbPatch).length === 0) return;

  try {
    const { error } = await adminClient
      .from('temporary_account_groups')
      .update(dbPatch)
      .eq('id', currentGroup.id);
    if (!error) return;
    if (!isMissingSchemaError(error)) {
      throw new Error(`Không thể cập nhật nhóm tài khoản tạm thời: ${error.message}`);
    }
  } catch (err) {
    if (err instanceof Error && !isMissingSchemaError({ message: err.message })) {
      throw err;
    }
  }

  const existingGroups = await loadFallbackTempGroups(adminClient);
  const idx = existingGroups.findIndex((g) => g.id === nextGroup.id);
  const next =
    idx >= 0
      ? existingGroups.map((g, i) => (i === idx ? nextGroup : g))
      : [nextGroup, ...existingGroups];
  await saveFallbackTempGroups(adminClient, next);
}

export async function updateTempGroupRecord(
  adminClient: SupabaseClient,
  group: TempAccountGroupRecord
): Promise<void> {
  try {
    const { error } = await adminClient.from('temporary_account_groups').upsert(
      {
        id: group.id,
        name: group.name,
        activation_at: group.activationAt,
        expires_at: group.expiresAt,
        note: group.note,
        created_by: group.createdBy,
      },
      { onConflict: 'id' }
    );
    if (!error) return;
    if (!isMissingSchemaError(error)) {
      throw new Error(`Không thể cập nhật nhóm tài khoản tạm thời: ${error.message}`);
    }
  } catch (err) {
    if (err instanceof Error && !isMissingSchemaError({ message: err.message })) {
      throw err;
    }
  }

  const existingGroups = await loadFallbackTempGroups(adminClient);
  const idx = existingGroups.findIndex((g) => g.id === group.id);
  const next =
    idx >= 0
      ? existingGroups.map((g, i) => (i === idx ? group : g))
      : [group, ...existingGroups];
  await saveFallbackTempGroups(adminClient, next);
}

export async function deleteTempGroupRecord(
  adminClient: SupabaseClient,
  groupId: string
): Promise<void> {
  try {
    const { error } = await adminClient
      .from('temporary_account_groups')
      .delete()
      .eq('id', groupId);
    if (!error) return;
    if (!isMissingSchemaError(error)) {
      throw new Error(`Không thể xóa nhóm tài khoản tạm thời: ${error.message}`);
    }
  } catch (err) {
    if (err instanceof Error && !isMissingSchemaError({ message: err.message })) {
      throw err;
    }
  }

  const existingGroups = await loadFallbackTempGroups(adminClient);
  await saveFallbackTempGroups(
    adminClient,
    existingGroups.filter((g) => g.id !== groupId)
  );
}
