import crypto from 'node:crypto';
import type { ServerResponse } from 'node:http';
import {
  readJsonBody,
  sendJson,
  updatePublicUserFields,
  type UserRole,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import {
  computeTempAccountStatus,
  createSingleTempAccount,
  createTempAccessToken,
  createTempGroupRecord,
  deleteAccountCompletely,
  extractTempAccountFromAuthUser,
  findTempGroupById,
  getTempAccountForUser,
  listAllAuthUsers,
  loadActiveSessionsCountByUser,
  mapDbTempRowToRecord,
  parseOptionalIsoDate,
  patchTempAccountRecord,
  requireAdminSession,
  revokeAllUserSessions,
  type TempAccountGroupRecord,
  type TempAccountRecord,
} from '../../_lib/tempAccountHelpers.js';

async function resolveGroupForAssignment(
  adminClient: Parameters<typeof listAllAuthUsers>[0],
  existingUsers: Awaited<ReturnType<typeof listAllAuthUsers>> | null,
  groupId: string
): Promise<TempAccountGroupRecord | null> {
  const byPk = await findTempGroupById(adminClient, groupId);
  if (byPk) return byPk;

  const users = existingUsers ?? (await listAllAuthUsers(adminClient));
  for (const u of users) {
    const rec = extractTempAccountFromAuthUser(u);
    if (rec && rec.groupId === groupId) {
      return {
        id: groupId,
        name: rec.groupName || 'Nhóm tạm thời',
        activationAt: rec.activationAt,
        expiresAt: rec.expiresAt,
        note: '',
        createdBy: rec.createdBy,
        createdAt: rec.createdAt,
      };
    }
  }
  return null;
}

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  try {
    const auth = await requireAdminSession(req, res);
    if (!auth) return;
    const { config, supabaseAdmin, ctx } = auth;

    if (req.method === 'GET') {
      const [authUsers, sessionCounts, tempRowsRes] = await Promise.all([
        listAllAuthUsers(supabaseAdmin),
        loadActiveSessionsCountByUser(supabaseAdmin),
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

      const nowMs = Date.now();
      const items = authUsers
        .map((u) => {
          const rec = dbTempById.get(u.id) || extractTempAccountFromAuthUser(u);
          if (!rec) return null;
          return {
            ...rec,
            status: computeTempAccountStatus(rec, nowMs),
            activeSessionCount: sessionCounts.get(rec.userId) || 0,
            lastSignInAt: String(u.last_sign_in_at || ''),
            accessTokenLinkPath: `/auth?temp_token=${encodeURIComponent(
              createTempAccessToken(rec, config)
            )}`,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort(
          (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );

      sendJson(res, 200, { tempAccounts: items });
      return;
    }

    if (req.method === 'POST') {
      const body = await readJsonBody<{
        username?: string;
        displayName?: string;
        password?: string;
        role?: string;
        activationAt?: string | null;
        expiresAt?: string;
        advancedSecurity?: boolean;
        maxSessions?: number;
        sessionTtlMinutes?: number;
        note?: string;
        preCreateSession?: boolean;
        groupId?: string | null;
        newGroupName?: string;
        bulkItems?: Array<{
          username?: string;
          displayName?: string;
          password?: string;
        }>;
      }>(req);

      const role: UserRole = body.role === 'admin' ? 'admin' : 'normal';
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';
      const existingUsers = await listAllAuthUsers(supabaseAdmin);

      let groupId: string | null =
        typeof body.groupId === 'string' && body.groupId.trim() ? body.groupId.trim() : null;
      let groupName = '';

      let activationAt = parseOptionalIsoDate(body.activationAt);
      if (activationAt === 'invalid') {
        sendJson(res, 400, { error: 'Ngày kích hoạt không hợp lệ.' });
        return;
      }

      let expiresAt = parseOptionalIsoDate(body.expiresAt);
      if (expiresAt === 'invalid') {
        sendJson(res, 400, { error: 'Vui lòng chọn ngày giờ hết hạn hợp lệ.' });
        return;
      }

      if (groupId) {
        const grp = await resolveGroupForAssignment(supabaseAdmin, existingUsers, groupId);
        if (!grp) {
          sendJson(res, 404, { error: 'Không tìm thấy nhóm tài khoản tạm thời đã chọn.' });
          return;
        }
        groupName = grp.name;
        activationAt = grp.activationAt;
        expiresAt = grp.expiresAt;
      }

      if (!expiresAt) {
        sendJson(res, 400, { error: 'Vui lòng chọn ngày giờ hết hạn hợp lệ.' });
        return;
      }

      const nowMs = Date.now();
      const expMs = new Date(expiresAt).getTime();
      if (expMs <= nowMs + 60 * 1000) {
        sendJson(res, 400, { error: 'Thời gian hết hạn phải nằm sau thời điểm hiện tại ít nhất 1 phút.' });
        return;
      }

      if (activationAt) {
        const actMs = new Date(activationAt).getTime();
        if (expMs <= actMs) {
          sendJson(res, 400, { error: 'Ngày hết hạn phải sau ngày kích hoạt.' });
          return;
        }
      }

      let createdNewGroupDto: TempAccountGroupRecord | null = null;
      const newGroupName =
        typeof body.newGroupName === 'string' ? body.newGroupName.trim().slice(0, 100) : '';
      if (!groupId && newGroupName) {
        if (newGroupName.length < 2) {
          sendJson(res, 400, { error: 'Tên nhóm mới phải có ít nhất 2 ký tự.' });
          return;
        }
        const createdGroup = await createTempGroupRecord(supabaseAdmin, {
          name: newGroupName,
          activationAt,
          expiresAt,
          note,
          createdBy: ctx.user.id,
        });
        createdNewGroupDto = createdGroup;
        groupId = createdGroup.id;
        groupName = createdGroup.name;
      }

      const advancedSecurity = Boolean(body.advancedSecurity);
      const maxSessions = advancedSecurity
        ? Math.min(50, Math.max(1, Math.floor(Number(body.maxSessions) || 1)))
        : 1;
      const sessionTtlMinutes = advancedSecurity
        ? Math.min(43200, Math.max(5, Math.floor(Number(body.sessionTtlMinutes) || 480)))
        : 480;

      const takenUsernames = new Set<string>();
      for (const u of existingUsers) {
        const metaUser = String((u.app_metadata || {}).username || '').toLowerCase();
        if (metaUser) takenUsernames.add(metaUser);
        if (u.email) takenUsernames.add(u.email.toLowerCase());
      }

      // Bulk creation path
      if (Array.isArray(body.bulkItems)) {
        if (body.bulkItems.length === 0 || body.bulkItems.length > 100) {
          sendJson(res, 400, {
            error: 'Danh sách tạo hàng loạt phải có từ 1 đến 100 tài khoản mỗi lần.',
          });
          return;
        }

        const createdList = [];
        const failedList: Array<{ username: string; error: string }> = [];

        for (const item of body.bulkItems) {
          const rawU = typeof item.username === 'string' ? item.username.trim() : '';
          const sanitized = (rawU || `temp-${crypto.randomBytes(3).toString('hex')}`)
            .toLowerCase()
            .replace(/[^a-z0-9._-]/g, '');

          if (sanitized.length < 3 || sanitized.length > 60) {
            failedList.push({
              username: rawU || '(trống)',
              error: 'Tên đăng nhập không hợp lệ (3–60 ký tự a-z, 0-9, ., _, -).',
            });
            continue;
          }

          const authEmail = `temp_${sanitized}@utt-hsr1.vercel.app`;
          if (takenUsernames.has(sanitized) || takenUsernames.has(authEmail)) {
            failedList.push({
              username: sanitized,
              error: 'Tên đăng nhập đã tồn tại.',
            });
            continue;
          }

          const rawPw = typeof item.password === 'string' ? item.password : '';
          const pw =
            rawPw.trim() || `HSR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
          if (pw.length < 6) {
            failedList.push({
              username: sanitized,
              error: 'Mật khẩu phải có ít nhất 6 ký tự.',
            });
            continue;
          }

          const disp =
            typeof item.displayName === 'string' && item.displayName.trim()
              ? item.displayName.trim().slice(0, 80)
              : `Tài khoản tạm (${sanitized})`;

          try {
            const created = await createSingleTempAccount(supabaseAdmin, config, {
              sanitizedUsername: sanitized,
              displayName: disp,
              password: pw,
              role,
              activationAt,
              expiresAt,
              advancedSecurity,
              maxSessions,
              sessionTtlMinutes,
              note,
              createdBy: ctx.user.id,
              groupId,
              groupName,
              preCreateSession: Boolean(body.preCreateSession),
            });
            takenUsernames.add(sanitized);
            takenUsernames.add(authEmail);
            createdList.push(created);
          } catch (err) {
            failedList.push({
              username: sanitized,
              error: err instanceof Error ? err.message : 'Lỗi tạo tài khoản.',
            });
          }
        }

        if (createdList.length === 0) {
          sendJson(res, 400, {
            error: failedList[0]?.error || 'Không tạo được tài khoản nào trong danh sách.',
            failed: failedList,
          });
          return;
        }

        sendJson(res, 201, {
          bulk: true,
          groupId,
          groupName,
          ...(createdNewGroupDto ? { createdGroup: createdNewGroupDto } : {}),
          activationAt,
          expiresAt,
          createdCount: createdList.length,
          failedCount: failedList.length,
          tempAccounts: createdList.map((c) => c.tempAccount),
          credentialsList: createdList.map((c) => c.credentials),
          failed: failedList,
        });
        return;
      }

      // Single creation path
      const rawUsername = typeof body.username === 'string' ? body.username.trim() : '';
      const sanitizedUsername = (
        rawUsername || `temp-${crypto.randomBytes(3).toString('hex')}`
      )
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '');

      if (sanitizedUsername.length < 3 || sanitizedUsername.length > 60) {
        sendJson(res, 400, {
          error: 'Tên đăng nhập tạm thời phải từ 3 đến 60 ký tự (chữ không dấu, số, ".", "_", "-").',
        });
        return;
      }

      const rawPassword = typeof body.password === 'string' ? body.password : '';
      const password =
        rawPassword.trim() || `HSR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      if (password.length < 6) {
        sendJson(res, 400, { error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
        return;
      }

      const authEmail = `temp_${sanitizedUsername}@utt-hsr1.vercel.app`;
      if (takenUsernames.has(sanitizedUsername) || takenUsernames.has(authEmail)) {
        sendJson(res, 409, { error: `Tên đăng nhập "${sanitizedUsername}" đã tồn tại.` });
        return;
      }

      const displayName =
        typeof body.displayName === 'string' && body.displayName.trim()
          ? body.displayName.trim().slice(0, 80)
          : `Tài khoản tạm (${sanitizedUsername})`;

      const single = await createSingleTempAccount(supabaseAdmin, config, {
        sanitizedUsername,
        displayName,
        password,
        role,
        activationAt,
        expiresAt,
        advancedSecurity,
        maxSessions,
        sessionTtlMinutes,
        note,
        createdBy: ctx.user.id,
        groupId,
        groupName,
        preCreateSession: Boolean(body.preCreateSession),
      });

      sendJson(res, 201, {
        ...single,
        ...(createdNewGroupDto ? { createdGroup: createdNewGroupDto } : {}),
      });
      return;
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody<{
        userId?: string;
        displayName?: string;
        role?: string;
        groupId?: string | null;
        newGroupName?: string;
        activationAt?: string | null;
        expiresAt?: string;
        advancedSecurity?: boolean;
        maxSessions?: number;
        sessionTtlMinutes?: number;
        note?: string;
        isRevoked?: boolean;
        newPassword?: string;
      }>(req);

      const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
      if (!userId) {
        sendJson(res, 400, { error: 'Thiếu mã tài khoản tạm thời.' });
        return;
      }

      const { data: userRes, error: userErr } = await supabaseAdmin.auth.admin.getUserById(userId);
      const targetUser = userRes?.user;
      if (userErr || !targetUser) {
        sendJson(res, 404, { error: 'Không tìm thấy tài khoản tạm thời.' });
        return;
      }

      const existing = await getTempAccountForUser(supabaseAdmin, targetUser);
      if (!existing) {
        sendJson(res, 404, { error: 'Tài khoản này không phải tài khoản tạm thời.' });
        return;
      }

      let nextGroupId = existing.groupId;
      let nextGroupName = existing.groupName;
      let nextActivationAt = existing.activationAt;
      let nextExpiresAt = existing.expiresAt;

      let createdNewGroupDto: TempAccountGroupRecord | null = null;
      if ('groupId' in body) {
        if (!body.groupId) {
          nextGroupId = null;
          nextGroupName = '';
        } else {
          const grp = await resolveGroupForAssignment(
            supabaseAdmin,
            null,
            String(body.groupId).trim()
          );
          if (!grp) {
            sendJson(res, 404, { error: 'Không tìm thấy nhóm tài khoản tạm thời.' });
            return;
          }
          nextGroupId = grp.id;
          nextGroupName = grp.name;
          nextActivationAt = grp.activationAt;
          nextExpiresAt = grp.expiresAt;
        }
      }

      if ('activationAt' in body && (!('groupId' in body) || !nextGroupId)) {
        const parsed = parseOptionalIsoDate(body.activationAt);
        if (parsed === 'invalid') {
          sendJson(res, 400, { error: 'Ngày kích hoạt không hợp lệ.' });
          return;
        }
        nextActivationAt = parsed;
      }

      if (typeof body.expiresAt === 'string' && (!('groupId' in body) || !nextGroupId)) {
        const parsed = parseOptionalIsoDate(body.expiresAt);
        if (!parsed || parsed === 'invalid') {
          sendJson(res, 400, { error: 'Ngày hết hạn không hợp lệ.' });
          return;
        }
        nextExpiresAt = parsed;
      }

      const newGroupName =
        typeof body.newGroupName === 'string' ? body.newGroupName.trim().slice(0, 100) : '';
      if (newGroupName) {
        if (newGroupName.length < 2) {
          sendJson(res, 400, { error: 'Tên nhóm mới phải có ít nhất 2 ký tự.' });
          return;
        }
        const createdGroup = await createTempGroupRecord(supabaseAdmin, {
          name: newGroupName,
          activationAt: nextActivationAt,
          expiresAt: nextExpiresAt,
          note: existing.note,
          createdBy: ctx.user.id,
        });
        createdNewGroupDto = createdGroup;
        nextGroupId = createdGroup.id;
        nextGroupName = createdGroup.name;
      } else if ('groupId' in body && (!body.groupId || !nextGroupId)) {
        nextGroupId = null;
        nextGroupName = '';
      }

      if (nextActivationAt && new Date(nextExpiresAt).getTime() <= new Date(nextActivationAt).getTime()) {
        sendJson(res, 400, { error: 'Ngày hết hạn phải sau ngày kích hoạt.' });
        return;
      }

      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      if (newPassword && newPassword.length < 6) {
        sendJson(res, 400, { error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
        return;
      }

      const nextRole: UserRole =
        body.role === 'admin' || body.role === 'normal' ? body.role : existing.role;
      const updatedRecord: TempAccountRecord = {
        ...existing,
        groupId: nextGroupId,
        groupName: nextGroupName,
        displayName:
          typeof body.displayName === 'string' && body.displayName.trim()
            ? body.displayName.trim().slice(0, 80)
            : existing.displayName,
        role: nextRole,
        activationAt: nextActivationAt,
        expiresAt: nextExpiresAt,
        advancedSecurity:
          typeof body.advancedSecurity === 'boolean'
            ? body.advancedSecurity
            : existing.advancedSecurity,
        maxSessions:
          body.maxSessions !== undefined
            ? Math.min(50, Math.max(1, Math.floor(Number(body.maxSessions) || 1)))
            : existing.maxSessions,
        sessionTtlMinutes:
          body.sessionTtlMinutes !== undefined
            ? Math.min(43200, Math.max(5, Math.floor(Number(body.sessionTtlMinutes) || 480)))
            : existing.sessionTtlMinutes,
        note: typeof body.note === 'string' ? body.note.trim().slice(0, 500) : existing.note,
        isRevoked: typeof body.isRevoked === 'boolean' ? body.isRevoked : existing.isRevoked,
      };

      await patchTempAccountRecord(supabaseAdmin, targetUser, updatedRecord, existing, {
        ...(newPassword ? { newPassword } : {}),
      });

      const userPatch: Record<string, unknown> = {};
      if (updatedRecord.displayName !== existing.displayName) {
        userPatch.full_name = updatedRecord.displayName || updatedRecord.username;
      }
      if (updatedRecord.role !== existing.role) {
        userPatch.role = updatedRecord.role;
      }
      await updatePublicUserFields(supabaseAdmin, userId, userPatch);

      // Revoke active sessions if revoked, expired, or pushed back into pending_activation
      const status = computeTempAccountStatus(updatedRecord);
      if (status === 'revoked' || status === 'expired' || status === 'pending_activation') {
        await revokeAllUserSessions(supabaseAdmin, userId);
      }

      sendJson(res, 200, {
        ok: true,
        userId,
        status,
        ...(createdNewGroupDto ? { createdGroup: createdNewGroupDto } : {}),
        ...(updatedRecord.groupId !== existing.groupId ? { groupId: updatedRecord.groupId } : {}),
        ...(updatedRecord.groupName !== existing.groupName ? { groupName: updatedRecord.groupName } : {}),
        ...(updatedRecord.activationAt !== existing.activationAt
          ? { activationAt: updatedRecord.activationAt }
          : {}),
        ...(updatedRecord.expiresAt !== existing.expiresAt ? { expiresAt: updatedRecord.expiresAt } : {}),
        ...(updatedRecord.isRevoked !== existing.isRevoked ? { isRevoked: updatedRecord.isRevoked } : {}),
        ...(updatedRecord.expiresAt !== existing.expiresAt ||
        updatedRecord.activationAt !== existing.activationAt ||
        updatedRecord.advancedSecurity !== existing.advancedSecurity
          ? {
              accessTokenLinkPath: `/auth?temp_token=${encodeURIComponent(
                createTempAccessToken(updatedRecord, config)
              )}`,
            }
          : {}),
      });
      return;
    }

    if (req.method === 'DELETE') {
      const body = await readJsonBody<{ userId?: string }>(req).catch(() => ({
        userId: undefined,
      }));
      const queryUserId =
        typeof req.query?.userId === 'string' ? req.query.userId.trim() : '';
      const userId =
        typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim() : queryUserId;

      if (!userId) {
        sendJson(res, 400, { error: 'Thiếu mã tài khoản tạm thời cần xóa.' });
        return;
      }
      if (userId === ctx.user.id) {
        sendJson(res, 400, { error: 'Không thể tự xóa tài khoản đang đăng nhập.' });
        return;
      }

      await deleteAccountCompletely(supabaseAdmin, userId);
      sendJson(res, 200, { ok: true, deletedUserId: userId });
      return;
    }

    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi xử lý tài khoản tạm thời.';
    sendJson(res, 500, { error: message });
  }
}
