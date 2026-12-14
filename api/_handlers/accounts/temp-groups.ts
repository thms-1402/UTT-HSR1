import type { ServerResponse } from 'node:http';
import {
  readJsonBody,
  sendJson,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import {
  computeTempAccountStatus,
  createTempGroupRecord,
  deleteAccountCompletely,
  deleteTempGroupRecord,
  extractTempAccountFromAuthUser,
  findTempGroupById,
  listAllAuthUsers,
  loadAllTempGroupRecords,
  mapDbTempRowToRecord,
  parseOptionalIsoDate,
  patchTempAccountRecord,
  patchTempGroupFields,
  requireAdminSession,
  revokeAllUserSessions,
  saveTempAccountRecord,
  type TempAccountGroupRecord,
  type TempAccountRecord,
} from '../../_lib/tempAccountHelpers.js';

function computeGroupStatus(activationAt: string | null, expiresAt: string, nowMs = Date.now()) {
  const expMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expMs) || expMs <= nowMs) return 'expired' as const;
  if (activationAt) {
    const actMs = new Date(activationAt).getTime();
    if (!Number.isNaN(actMs) && nowMs < actMs) return 'pending_activation' as const;
  }
  return 'active' as const;
}

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  try {
    const auth = await requireAdminSession(req, res);
    if (!auth) return;
    const { supabaseAdmin, ctx } = auth;

    if (req.method === 'GET') {
      const [authUsers, tempRowsRes, storedGroups] = await Promise.all([
        listAllAuthUsers(supabaseAdmin),
        supabaseAdmin
          .from('temporary_accounts')
          .select('*')
          .then((r) => (r.error ? [] : r.data || [])),
        loadAllTempGroupRecords(supabaseAdmin),
      ]);

      const dbTempById = new Map<string, TempAccountRecord>();
      for (const row of tempRowsRes as Array<Record<string, unknown>>) {
        const rec = mapDbTempRowToRecord(row);
        dbTempById.set(rec.userId, rec);
      }

      const groupMap = new Map<string, TempAccountGroupRecord>();
      for (const g of storedGroups) {
        groupMap.set(g.id, g);
      }

      const nowMs = Date.now();
      const membersByGroup = new Map<
        string,
        Array<{ userId: string; username: string; displayName: string; status: string }>
      >();

      for (const u of authUsers) {
        const rec = dbTempById.get(u.id) || extractTempAccountFromAuthUser(u);
        if (!rec || !rec.groupId) continue;

        if (!groupMap.has(rec.groupId)) {
          groupMap.set(rec.groupId, {
            id: rec.groupId,
            name: rec.groupName || 'Nhóm tạm thời',
            activationAt: rec.activationAt,
            expiresAt: rec.expiresAt,
            note: '',
            createdBy: rec.createdBy,
            createdAt: rec.createdAt,
          });
        }

        const list = membersByGroup.get(rec.groupId) || [];
        list.push({
          userId: rec.userId,
          username: rec.username,
          displayName: rec.displayName,
          status: computeTempAccountStatus(rec, nowMs),
        });
        membersByGroup.set(rec.groupId, list);
      }

      const groups = Array.from(groupMap.values())
        .map((g) => {
          const members = membersByGroup.get(g.id) || [];
          return {
            ...g,
            status: computeGroupStatus(g.activationAt, g.expiresAt, nowMs),
            memberCount: members.length,
            memberUserIds: members.map((m) => m.userId),
            activeCount: members.filter((m) => m.status === 'active' || m.status === 'ready').length,
            pendingCount: members.filter((m) => m.status === 'pending_activation').length,
            expiredCount: members.filter((m) => m.status === 'expired' || m.status === 'revoked')
              .length,
          };
        })
        .sort(
          (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );

      sendJson(res, 200, { groups });
      return;
    }

    if (req.method === 'POST') {
      const body = await readJsonBody<{
        name?: string;
        activationAt?: string | null;
        expiresAt?: string;
        note?: string;
        memberUserIds?: string[];
      }>(req);

      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
      if (name.length < 2) {
        sendJson(res, 400, { error: 'Tên nhóm tài khoản tạm thời phải có ít nhất 2 ký tự.' });
        return;
      }

      const activationAt = parseOptionalIsoDate(body.activationAt);
      if (activationAt === 'invalid') {
        sendJson(res, 400, { error: 'Ngày kích hoạt không hợp lệ.' });
        return;
      }

      const expiresAt = parseOptionalIsoDate(body.expiresAt);
      if (!expiresAt || expiresAt === 'invalid') {
        sendJson(res, 400, { error: 'Vui lòng chọn ngày giờ hết hạn cho nhóm.' });
        return;
      }

      const expMs = new Date(expiresAt).getTime();
      if (expMs <= Date.now() + 60 * 1000) {
        sendJson(res, 400, { error: 'Thời gian hết hạn phải sau thời điểm hiện tại ít nhất 1 phút.' });
        return;
      }
      if (activationAt && expMs <= new Date(activationAt).getTime()) {
        sendJson(res, 400, { error: 'Ngày hết hạn phải sau ngày kích hoạt.' });
        return;
      }

      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';
      const existingGroups = await loadAllTempGroupRecords(supabaseAdmin);
      const duplicateGroup = existingGroups.find(
        (g) => g.name.trim().toLowerCase() === name.toLowerCase()
      );
      if (duplicateGroup) {
        sendJson(res, 409, { error: `Nhóm tài khoản "${name}" đã tồn tại.` });
        return;
      }

      const group = await createTempGroupRecord(supabaseAdmin, {
        name,
        activationAt,
        expiresAt,
        note,
        createdBy: ctx.user.id,
      });

      const memberIds = Array.isArray(body.memberUserIds)
        ? body.memberUserIds.map((x) => String(x || '').trim()).filter(Boolean)
        : [];

      let updatedCount = 0;
      if (memberIds.length > 0) {
        const authUsers = await listAllAuthUsers(supabaseAdmin);
        const byId = new Map(authUsers.map((u) => [u.id, u]));
        for (const uid of memberIds) {
          const u = byId.get(uid);
          if (!u) continue;
          const rec = extractTempAccountFromAuthUser(u);
          if (!rec) continue;
          const updated: TempAccountRecord = {
            ...rec,
            groupId: group.id,
            groupName: group.name,
            activationAt: group.activationAt,
            expiresAt: group.expiresAt,
          };
          await saveTempAccountRecord(supabaseAdmin, u, updated);
          const st = computeTempAccountStatus(updated);
          if (st === 'pending_activation' || st === 'expired' || st === 'revoked') {
            await revokeAllUserSessions(supabaseAdmin, uid);
          }
          updatedCount += 1;
        }
      }

      sendJson(res, 201, {
        group: {
          ...group,
          status: computeGroupStatus(group.activationAt, group.expiresAt),
          memberCount: updatedCount,
          memberUserIds: memberIds,
        },
      });
      return;
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody<{
        groupId?: string;
        name?: string;
        activationAt?: string | null;
        expiresAt?: string;
        note?: string;
        memberUserIds?: string[];
      }>(req);

      const groupId = typeof body.groupId === 'string' ? body.groupId.trim() : '';
      if (!groupId) {
        sendJson(res, 400, { error: 'Thiếu mã nhóm tài khoản tạm thời.' });
        return;
      }

      let currentGroup = await findTempGroupById(supabaseAdmin, groupId);

      // Determine which fields changed before touching members
      const nextName =
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim().slice(0, 100)
          : currentGroup?.name || 'Nhóm tạm thời';

      let nextActivationAt = currentGroup ? currentGroup.activationAt : null;
      if ('activationAt' in body) {
        const parsed = parseOptionalIsoDate(body.activationAt);
        if (parsed === 'invalid') {
          sendJson(res, 400, { error: 'Ngày kích hoạt không hợp lệ.' });
          return;
        }
        nextActivationAt = parsed;
      } else if (!currentGroup) {
        nextActivationAt = null;
      }

      let nextExpiresAt = currentGroup ? currentGroup.expiresAt : '';
      if (typeof body.expiresAt === 'string') {
        const parsed = parseOptionalIsoDate(body.expiresAt);
        if (!parsed || parsed === 'invalid') {
          sendJson(res, 400, { error: 'Ngày hết hạn không hợp lệ.' });
          return;
        }
        nextExpiresAt = parsed;
      }

      if (
        nextActivationAt &&
        nextExpiresAt &&
        new Date(nextExpiresAt).getTime() <= new Date(nextActivationAt).getTime()
      ) {
        sendJson(res, 400, { error: 'Ngày hết hạn phải sau ngày kích hoạt.' });
        return;
      }

      const nextNote =
        typeof body.note === 'string'
          ? body.note.trim().slice(0, 500)
          : currentGroup?.note || '';

      const hasExplicitMembers = Array.isArray(body.memberUserIds);
      const explicitMemberSet = new Set(
        hasExplicitMembers
          ? (body.memberUserIds || []).map((x) => String(x || '').trim()).filter(Boolean)
          : []
      );

      // Load only if group was inferred from user metadata OR members need cascading updates
      const nameChanged = Boolean(currentGroup && nextName !== currentGroup.name);
      const scheduleChanged = Boolean(
        currentGroup &&
          (nextActivationAt !== currentGroup.activationAt ||
            nextExpiresAt !== currentGroup.expiresAt)
      );

      let tempEntries: Array<{ user: Awaited<ReturnType<typeof listAllAuthUsers>>[number]; rec: TempAccountRecord }> = [];
      if (!currentGroup || nameChanged || scheduleChanged || hasExplicitMembers) {
        const [authUsers, tempRowsRes] = await Promise.all([
          listAllAuthUsers(supabaseAdmin),
          supabaseAdmin
            .from('temporary_accounts')
            .select('*')
            .then((r) => (r.error ? [] : r.data || [])),
        ]);
        const dbTempById = new Map<string, TempAccountRecord>();
        for (const row of tempRowsRes as Array<Record<string, unknown>>) {
          const rec = mapDbTempRowToRecord(row);
          dbTempById.set(rec.userId, rec);
        }
        for (const u of authUsers) {
          const rec = dbTempById.get(u.id) || extractTempAccountFromAuthUser(u);
          if (!rec) continue;
          if (!currentGroup && rec.groupId === groupId) {
            currentGroup = {
              id: groupId,
              name: rec.groupName || 'Nhóm tạm thời',
              activationAt: rec.activationAt,
              expiresAt: rec.expiresAt,
              note: '',
              createdBy: rec.createdBy,
              createdAt: rec.createdAt,
            };
            if (!('activationAt' in body)) nextActivationAt = currentGroup.activationAt;
            if (typeof body.expiresAt !== 'string') nextExpiresAt = currentGroup.expiresAt;
          }
          if (rec.groupId === groupId || (hasExplicitMembers && explicitMemberSet.has(rec.userId))) {
            tempEntries.push({ user: u, rec });
          }
        }
      }

      if (!currentGroup) {
        sendJson(res, 404, { error: 'Không tìm thấy nhóm tài khoản tạm thời.' });
        return;
      }

      const finalGroup: TempAccountGroupRecord = {
        ...currentGroup,
        name: nextName,
        activationAt: nextActivationAt,
        expiresAt: nextExpiresAt,
        note: nextNote,
      };
      await patchTempGroupFields(supabaseAdmin, currentGroup, finalGroup);

      let syncedCount = 0;
      let deletedMemberCount = 0;
      for (const { user, rec } of tempEntries) {
        const currentlyInGroup = rec.groupId === groupId;
        const shouldBeInGroup = hasExplicitMembers
          ? explicitMemberSet.has(rec.userId)
          : currentlyInGroup;

        if (shouldBeInGroup) {
          const updated: TempAccountRecord = {
            ...rec,
            groupId,
            groupName: nextName,
            activationAt: nextActivationAt,
            expiresAt: nextExpiresAt,
          };
          await patchTempAccountRecord(supabaseAdmin, user, updated, rec);
          const st = computeTempAccountStatus(updated);
          if (st === 'pending_activation' || st === 'expired' || st === 'revoked') {
            await revokeAllUserSessions(supabaseAdmin, rec.userId);
          }
          syncedCount += 1;
        } else if (currentlyInGroup && hasExplicitMembers && !shouldBeInGroup) {
          if (rec.userId !== ctx.user.id) {
            await deleteAccountCompletely(supabaseAdmin, rec.userId);
            deletedMemberCount += 1;
          }
        }
      }

      sendJson(res, 200, {
        ok: true,
        groupId,
        status: computeGroupStatus(nextActivationAt, nextExpiresAt),
        syncedCount,
        deletedMemberCount,
        ...(nextName !== currentGroup.name ? { name: nextName } : {}),
        ...(nextActivationAt !== currentGroup.activationAt
          ? { activationAt: nextActivationAt }
          : {}),
        ...(nextExpiresAt !== currentGroup.expiresAt ? { expiresAt: nextExpiresAt } : {}),
        ...(nextNote !== currentGroup.note ? { note: nextNote } : {}),
      });
      return;
    }

    if (req.method === 'DELETE') {
      const body = await readJsonBody<{ groupId?: string; deleteMembers?: boolean }>(req).catch(
        () => ({ groupId: undefined, deleteMembers: undefined })
      );
      const queryGroupId =
        typeof req.query?.groupId === 'string' ? req.query.groupId.trim() : '';
      const groupId =
        typeof body.groupId === 'string' && body.groupId.trim()
          ? body.groupId.trim()
          : queryGroupId;

      if (!groupId) {
        sendJson(res, 400, { error: 'Thiếu mã nhóm cần xóa.' });
        return;
      }

      // Default to deleting all members when a group is deleted
      const shouldDeleteMembers = body.deleteMembers !== false;

      const [authUsers, tempRowsRes] = await Promise.all([
        listAllAuthUsers(supabaseAdmin),
        supabaseAdmin
          .from('temporary_accounts')
          .select('*')
          .then((r) => (r.error ? [] : r.data || [])),
      ]);

      const dbTempById = new Map<string, TempAccountRecord>();
      for (const row of tempRowsRes as Array<Record<string, unknown>>) {
        const rec = mapDbTempRowToRecord(row);
        dbTempById.set(rec.userId, rec);
      }

      let deletedMemberCount = 0;
      for (const u of authUsers) {
        const rec = dbTempById.get(u.id) || extractTempAccountFromAuthUser(u);
        if (!rec || rec.groupId !== groupId) continue;

        if (shouldDeleteMembers && rec.userId !== ctx.user.id) {
          await deleteAccountCompletely(supabaseAdmin, rec.userId);
          deletedMemberCount += 1;
        } else {
          await saveTempAccountRecord(supabaseAdmin, u, {
            ...rec,
            groupId: null,
            groupName: '',
          });
        }
      }

      await deleteTempGroupRecord(supabaseAdmin, groupId);

      sendJson(res, 200, { ok: true, deletedGroupId: groupId, deletedMemberCount });
      return;
    }

    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi xử lý nhóm tài khoản tạm thời.';
    sendJson(res, 500, { error: message });
  }
}
