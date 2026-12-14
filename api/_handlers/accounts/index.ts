import type { ServerResponse } from 'node:http';
import {
  findConflictingUserByContact,
  isMissingSchemaError,
  normalizePhoneNumber,
  readJsonBody,
  resolveUserProviderFromAuthUser,
  resolveUserRoleFromAuthUser,
  resolveUsernameFromAuthUser,
  sendJson,
  syncPublicUserRow,
  updatePublicUserFields,
  type UserRole,
  type VercelRequestLike,
} from '../../_lib/authHelpers.js';
import {
  computeTempAccountStatus,
  deleteAccountCompletely,
  extractTempAccountFromAuthUser,
  isUserDisabled,
  listAllAuthUsers,
  loadActiveSessionsCountByUser,
  mapDbTempRowToRecord,
  requireAdminSession,
  revokeAllUserSessions,
  type TempAccountRecord,
} from '../../_lib/tempAccountHelpers.js';

export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse
): Promise<void> {
  try {
    const auth = await requireAdminSession(req, res);
    if (!auth) return;
    const { supabaseAdmin, ctx } = auth;

    if (req.method === 'GET') {
      const [authUsers, sessionCounts, publicUsersRes, tempRowsRes] = await Promise.all([
        listAllAuthUsers(supabaseAdmin),
        loadActiveSessionsCountByUser(supabaseAdmin),
        supabaseAdmin
          .from('users')
          .select('id, username, role, auth_provider, full_name, avatar_url, phone, email, is_temporary, disabled_at, created_at')
          .then((r) => (r.error ? [] : r.data || [])),
        supabaseAdmin
          .from('temporary_accounts')
          .select('*')
          .then((r) => (r.error ? [] : r.data || [])),
      ]);

      const dbUserById = new Map<string, Record<string, unknown>>();
      for (const row of publicUsersRes as Array<Record<string, unknown>>) {
        dbUserById.set(String(row.id), row);
      }

      const dbTempById = new Map<string, TempAccountRecord>();
      for (const row of tempRowsRes as Array<Record<string, unknown>>) {
        const rec = mapDbTempRowToRecord(row);
        dbTempById.set(rec.userId, rec);
      }

      const nowMs = Date.now();
      let adminCount = 0;
      let normalCount = 0;
      let disabledCount = 0;
      let tempActiveCount = 0;
      let tempPendingCount = 0;
      let tempExpiredCount = 0;
      let totalActiveSessions = 0;

      const accounts = authUsers
        .map((u) => {
          const dbRow = dbUserById.get(u.id);
          const appMeta = (u.app_metadata || {}) as Record<string, unknown>;
          const userMeta = (u.user_metadata || {}) as Record<string, unknown>;
          const tempAccount = dbTempById.get(u.id) || extractTempAccountFromAuthUser(u);
          const isTemporary = Boolean(tempAccount || appMeta.is_temporary || dbRow?.is_temporary);
          const isDisabled = isUserDisabled(u, dbRow as { disabled_at?: unknown } | undefined);

          const role: UserRole =
            dbRow?.role === 'admin' || resolveUserRoleFromAuthUser(u) === 'admin'
              ? 'admin'
              : 'normal';
          const username = String(dbRow?.username || resolveUsernameFromAuthUser(u));
          const fullName = String(
            dbRow?.full_name || userMeta.full_name || tempAccount?.displayName || username
          );
          const phone = String(dbRow?.phone || appMeta.phone || userMeta.phone || '');
          const rawEmail = String(
            dbRow?.email || appMeta.google_email || userMeta.google_email || u.email || ''
          );
          const publicEmail = rawEmail.toLowerCase().endsWith('@utt-hsr1.vercel.app') ? '' : rawEmail;
          const avatarUrl = String(dbRow?.avatar_url || userMeta.avatar_url || '');
          const authProvider = isTemporary
            ? 'temporary'
            : resolveUserProviderFromAuthUser(u);

          const linkedProviders: Array<'google' | 'zalo'> = [];
          if (appMeta.google_id || userMeta.google_id) linkedProviders.push('google');
          if (appMeta.zalo_id || userMeta.zalo_id) linkedProviders.push('zalo');

          const activeSessionCount = sessionCounts.get(u.id) || 0;
          totalActiveSessions += activeSessionCount;

          if (role === 'admin') adminCount += 1;
          else normalCount += 1;
          if (isDisabled) disabledCount += 1;

          const tempStatus = tempAccount ? computeTempAccountStatus(tempAccount, nowMs) : null;
          if (tempStatus === 'active' || tempStatus === 'ready') tempActiveCount += 1;
          else if (tempStatus === 'pending_activation') tempPendingCount += 1;
          else if (tempStatus === 'expired' || tempStatus === 'revoked') tempExpiredCount += 1;

          return {
            id: u.id,
            username,
            fullName,
            avatarUrl,
            role,
            phone,
            email: publicEmail,
            authProvider,
            linkedProviders,
            isTemporary,
            isDisabled,
            activeSessionCount,
            createdAt: String(u.created_at || dbRow?.created_at || ''),
            lastSignInAt: String(u.last_sign_in_at || ''),
            tempAccount,
            tempStatus,
          };
        })
        .sort(
          (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );

      sendJson(res, 200, {
        accounts,
        summary: {
          totalAccounts: accounts.length,
          adminCount,
          normalCount,
          disabledCount,
          tempActiveCount,
          tempPendingCount,
          tempExpiredCount,
          totalActiveSessions,
        },
      });
      return;
    }

    if (req.method === 'POST') {
      const body = await readJsonBody<{
        identifier?: string;
        fullName?: string;
        password?: string;
        role?: string;
        bulkItems?: Array<{
          identifier?: string;
          fullName?: string;
          password?: string;
          role?: string;
        }>;
      }>(req);

      const createStandardAccount = async (item: {
        identifier?: string;
        fullName?: string;
        password?: string;
        role?: string;
      }) => {
        const rawIdentifier = typeof item.identifier === 'string' ? item.identifier.trim() : '';
        const fullName = typeof item.fullName === 'string' ? item.fullName.trim() : '';
        const password = typeof item.password === 'string' ? item.password : '';
        const nextRole: UserRole = item.role === 'admin' ? 'admin' : 'normal';

        if (!rawIdentifier || rawIdentifier.length < 3 || rawIdentifier.length > 100) {
          throw new Error('Vui lòng nhập Gmail, số điện thoại hoặc tên đăng nhập (3–100 ký tự).');
        }
        if (password.length < 6) {
          throw new Error('Mật khẩu phải có ít nhất 6 ký tự.');
        }

        let authEmail = '';
        let username = '';
        let phone = '';
        let canonicalDigits = '';
        let googleEmail = '';

        if (rawIdentifier.includes('@')) {
          const lower = rawIdentifier.toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lower)) {
            throw new Error('Địa chỉ email không hợp lệ.');
          }
          authEmail = lower;
          username = lower;
          googleEmail = lower;
        } else {
          const phoneInfo = normalizePhoneNumber(rawIdentifier);
          if (phoneInfo.valid) {
            authEmail = phoneInfo.syntheticEmail;
            username = phoneInfo.displayPhone;
            phone = phoneInfo.displayPhone;
            canonicalDigits = phoneInfo.canonicalDigits;
          } else {
            const clean = rawIdentifier.toLowerCase().replace(/[^a-z0-9._-]/g, '');
            if (clean.length < 3) {
              throw new Error('Tên đăng nhập chỉ dùng chữ cái không dấu, số, ".", "_" hoặc "-".');
            }
            username = clean;
            authEmail = `temp_${clean}@utt-hsr1.vercel.app`;
          }
        }

        const conflict = await findConflictingUserByContact(supabaseAdmin, {
          excludeUserId: '',
          displayPhone: phone,
          canonicalDigits,
          email: googleEmail || authEmail,
        });
        if (conflict) {
          throw new Error(`Tài khoản "${rawIdentifier}" đã tồn tại.`);
        }

        const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
          email: authEmail,
          password,
          email_confirm: true,
          app_metadata: {
            role: nextRole,
            username,
            ...(phone ? { phone, phone_canonical: canonicalDigits, registered_provider: 'zalo' } : {}),
            ...(googleEmail ? { google_email: googleEmail, registered_provider: 'google' } : {}),
          },
          user_metadata: {
            full_name: fullName || username,
            username,
            ...(phone ? { phone } : {}),
            ...(googleEmail ? { google_email: googleEmail } : {}),
          },
        });

        if (createErr || !created?.user) {
          throw new Error(
            `Không thể tạo tài khoản "${rawIdentifier}": ${createErr?.message || 'Dữ liệu không hợp lệ.'}`
          );
        }

        await syncPublicUserRow(supabaseAdmin, created.user, { forceRole: nextRole });
        const nowIso = created.user.created_at || new Date().toISOString();
        return {
          id: created.user.id,
          username,
          fullName: fullName || username,
          avatarUrl: '',
          role: nextRole,
          phone,
          email: googleEmail || '',
          authProvider: phone ? ('zalo' as const) : ('google' as const),
          linkedProviders: phone ? (['zalo'] as Array<'google' | 'zalo'>) : (['google'] as Array<'google' | 'zalo'>),
          isTemporary: false,
          isDisabled: false,
          activeSessionCount: 0,
          createdAt: nowIso,
          lastSignInAt: '',
          tempAccount: null,
          tempStatus: null,
          password,
        };
      };

      if (Array.isArray(body.bulkItems)) {
        if (body.bulkItems.length === 0 || body.bulkItems.length > 100) {
          sendJson(res, 400, {
            error: 'Danh sách tạo hàng loạt phải có từ 1 đến 100 tài khoản mỗi lần.',
          });
          return;
        }
        const defaultRole = body.role === 'admin' ? 'admin' : 'normal';
        const defaultPassword = typeof body.password === 'string' ? body.password : '';
        const createdList = [];
        const failedList: Array<{ identifier: string; error: string }> = [];

        for (const item of body.bulkItems) {
          const ident = typeof item.identifier === 'string' ? item.identifier.trim() : '';
          try {
            const acc = await createStandardAccount({
              identifier: ident,
              fullName: item.fullName,
              password: item.password || defaultPassword,
              role: item.role || defaultRole,
            });
            createdList.push(acc);
          } catch (err) {
            failedList.push({
              identifier: ident || '(trống)',
              error: err instanceof Error ? err.message : 'Lỗi tạo tài khoản.',
            });
          }
        }

        if (createdList.length === 0) {
          sendJson(res, 400, {
            error: failedList[0]?.error || 'Không tạo được tài khoản nào.',
            failed: failedList,
          });
          return;
        }

        sendJson(res, 201, {
          bulk: true,
          createdCount: createdList.length,
          failedCount: failedList.length,
          accounts: createdList,
          failed: failedList,
        });
        return;
      }

      try {
        const account = await createStandardAccount(body);
        sendJson(res, 201, { account });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể tạo tài khoản.';
        sendJson(res, msg.includes('đã tồn tại') ? 409 : 400, { error: msg });
      }
      return;
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody<{
        userId?: string;
        fullName?: string;
        role?: string;
        isDisabled?: boolean;
        newPassword?: string;
      }>(req);

      const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
      if (!userId) {
        sendJson(res, 400, { error: 'Thiếu mã tài khoản cần cập nhật.' });
        return;
      }

      const { data: userRes, error: fetchErr } = await supabaseAdmin.auth.admin.getUserById(userId);
      const targetUser = userRes?.user;
      if (fetchErr || !targetUser) {
        sendJson(res, 404, { error: 'Không tìm thấy tài khoản.' });
        return;
      }

      const prevAppMeta = (targetUser.app_metadata || {}) as Record<string, unknown>;
      const prevUserMeta = (targetUser.user_metadata || {}) as Record<string, unknown>;
      const prevRole = resolveUserRoleFromAuthUser(targetUser);
      const prevDisabled = isUserDisabled(targetUser);
      const prevFullName = String(prevUserMeta.full_name || resolveUsernameFromAuthUser(targetUser));

      const nextRole: UserRole =
        body.role === 'admin' || body.role === 'normal' ? body.role : prevRole;
      const nextDisabled =
        typeof body.isDisabled === 'boolean' ? body.isDisabled : prevDisabled;

      if (userId === ctx.user.id && nextDisabled) {
        sendJson(res, 400, { error: 'Không thể tự vô hiệu hóa tài khoản đang đăng nhập.' });
        return;
      }

      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      if (newPassword && newPassword.length < 6) {
        sendJson(res, 400, { error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
        return;
      }

      const nextFullName =
        typeof body.fullName === 'string' && body.fullName.trim()
          ? body.fullName.trim().slice(0, 80)
          : prevFullName;

      const roleChanged = nextRole !== prevRole;
      const disabledChanged = nextDisabled !== prevDisabled;
      const fullNameChanged = nextFullName !== prevFullName;
      const passwordChanged = Boolean(newPassword);

      if (!roleChanged && !disabledChanged && !fullNameChanged && !passwordChanged) {
        sendJson(res, 200, { ok: true, id: userId });
        return;
      }

      const prevTemp = prevAppMeta.temp_account as Record<string, unknown> | undefined;
      const shouldUpdateAppMeta = roleChanged || disabledChanged || (Boolean(prevTemp) && fullNameChanged);

      const { data: updatedRes, error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(
        userId,
        {
          ...(passwordChanged ? { password: newPassword } : {}),
          ...(disabledChanged ? { ban_duration: nextDisabled ? '876000h' : 'none' } : {}),
          ...(shouldUpdateAppMeta
            ? {
                app_metadata: {
                  ...prevAppMeta,
                  ...(roleChanged ? { role: nextRole } : {}),
                  ...(disabledChanged ? { is_disabled: nextDisabled } : {}),
                  ...(prevTemp && (fullNameChanged || roleChanged)
                    ? {
                        temp_account: {
                          ...prevTemp,
                          ...(fullNameChanged ? { displayName: nextFullName } : {}),
                          ...(roleChanged ? { role: nextRole } : {}),
                        },
                      }
                    : {}),
                },
              }
            : {}),
          ...(fullNameChanged
            ? {
                user_metadata: {
                  ...prevUserMeta,
                  full_name: nextFullName,
                },
              }
            : {}),
        }
      );

      if (updateErr || !updatedRes?.user) {
        sendJson(res, 500, {
          error: `Không thể cập nhật tài khoản: ${updateErr?.message || 'Lỗi máy chủ'}`,
        });
        return;
      }

      if (disabledChanged && nextDisabled) {
        await revokeAllUserSessions(supabaseAdmin, userId);
      }

      // Selective UPDATE by PK (WHERE id = userId), writing only changed columns
      const userPatch: Record<string, unknown> = {};
      if (fullNameChanged) userPatch.full_name = nextFullName;
      if (roleChanged) userPatch.role = nextRole;
      if (disabledChanged) userPatch.disabled_at = nextDisabled ? new Date().toISOString() : null;
      await updatePublicUserFields(supabaseAdmin, userId, userPatch);

      if (prevTemp && (fullNameChanged || roleChanged)) {
        const tempPatch: Record<string, unknown> = {};
        if (fullNameChanged) tempPatch.display_name = nextFullName;
        if (roleChanged) tempPatch.role = nextRole;
        try {
          await supabaseAdmin
            .from('temporary_accounts')
            .update(tempPatch)
            .eq('user_id', userId);
        } catch (e) {
          void e;
        }
      }

      sendJson(res, 200, {
        ok: true,
        id: userId,
        ...(fullNameChanged ? { fullName: nextFullName } : {}),
        ...(roleChanged ? { role: nextRole } : {}),
        ...(disabledChanged ? { isDisabled: nextDisabled } : {}),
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
        sendJson(res, 400, { error: 'Thiếu mã tài khoản cần xóa.' });
        return;
      }
      if (userId === ctx.user.id) {
        sendJson(res, 400, { error: 'Không thể tự xóa tài khoản quản trị viên đang đăng nhập.' });
        return;
      }

      await deleteAccountCompletely(supabaseAdmin, userId);
      sendJson(res, 200, { ok: true, deletedUserId: userId });
      return;
    }

    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi xử lý quản lý tài khoản.';
    if (isMissingSchemaError({ message })) {
      sendJson(res, 503, { error: message });
      return;
    }
    sendJson(res, 500, { error: message });
  }
}
