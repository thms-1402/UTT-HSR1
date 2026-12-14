import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  App as AntdApp,
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Carousel,
  Checkbox,
  Col,
  DatePicker,
  Divider,
  Drawer,
  Dropdown,
  Empty,
  Flex,
  Form,
  Grid,
  Input,
  InputNumber,
  Layout,
  Modal,
  Popconfirm,
  QRCode,
  Radio,
  Result,
  Row,
  Select,
  Space,
  Statistic,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  theme,
  type MenuProps,
} from 'antd';
import type { CarouselRef } from 'antd/es/carousel';
import type { ColumnsType } from 'antd/es/table';
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  FileWordOutlined,
  FilterOutlined,
  FolderOutlined,
  KeyOutlined,
  LeftOutlined,
  LinkOutlined,
  LockOutlined,
  LogoutOutlined,
  MailOutlined,
  MoonOutlined,
  PlusOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  StopOutlined,
  SunOutlined,
  TeamOutlined,
  UnlockOutlined,
  UserAddOutlined,
  UserOutlined,
  UsergroupAddOutlined,
} from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import logoColourised from '../../logo_utt/colourised.webp';
import logoWhite from '../../logo_utt/White.webp';
import type { AuthenticatedUserProfile, UserRole } from '../lib/supabase';
import type { TempDocxExportItem } from '../lib/exportTempDocx';
import { SITE_TIMEZONE, formatDateTimeGmt7 } from '../lib/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.tz.setDefault(SITE_TIMEZONE);

function nowGmt7(): Dayjs {
  return dayjs().tz(SITE_TIMEZONE);
}

function toGmt7Dayjs(iso: string): Dayjs {
  return dayjs(iso).tz(SITE_TIMEZONE);
}

function toGmt7Iso(d: Dayjs): string {
  const tzName = (d as unknown as { $x?: { $timezone?: string } }).$x?.$timezone;
  if (tzName === SITE_TIMEZONE) {
    return d.toISOString();
  }
  return dayjs.tz(d.format('YYYY-MM-DD HH:mm:ss.SSS'), SITE_TIMEZONE).toISOString();
}

function toGmt7Epoch(d: Dayjs): number {
  return new Date(toGmt7Iso(d)).getTime();
}

export type TempAccountStatus =
  | 'pending_activation'
  | 'ready'
  | 'active'
  | 'expired'
  | 'revoked';

export interface TempAccountGroupDto {
  id: string;
  name: string;
  activationAt: string | null;
  expiresAt: string;
  note: string;
  createdBy: string | null;
  createdAt: string;
  status: 'pending_activation' | 'active' | 'expired';
  memberCount: number;
  memberUserIds?: string[];
  activeCount?: number;
  pendingCount?: number;
  expiredCount?: number;
}

export interface TempAccountRecordDto {
  userId: string;
  groupId?: string | null;
  groupName?: string;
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
  status?: TempAccountStatus;
  activeSessionCount?: number;
  lastSignInAt?: string;
  accessTokenLinkPath?: string;
}

export interface ManagedAccountItem {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string;
  role: UserRole;
  phone: string;
  email: string;
  authProvider: 'google' | 'zalo' | 'temporary';
  linkedProviders: Array<'google' | 'zalo'>;
  isTemporary: boolean;
  isDisabled: boolean;
  activeSessionCount: number;
  createdAt: string;
  lastSignInAt: string;
  tempAccount: TempAccountRecordDto | null;
  tempStatus: TempAccountStatus | null;
}

interface AccountsSummary {
  totalAccounts: number;
  adminCount: number;
  normalCount: number;
  disabledCount: number;
  tempActiveCount: number;
  tempPendingCount: number;
  tempExpiredCount: number;
  totalActiveSessions: number;
}

interface SessionItem {
  id: string;
  userId: string;
  provider: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  status: 'active' | 'expired' | 'revoked';
}

export interface AccountsManagementPageProps {
  activeTab: 'accounts' | 'temp';
  currentUser: AuthenticatedUserProfile | null;
  isDark: boolean;
  signingOut: boolean;
  onThemeChange: (dark: boolean) => void;
  onSwitchTab: (tab: 'accounts' | 'temp') => void;
  onBackToApp: () => void;
  onOpenTickets: () => void;
  onOpenEditProfile: () => void;
  onSignOut: () => void;
  onSelfUpdated?: () => Promise<void> | void;
  onUnauthorized: () => void;
}

function formatDateTime(iso?: string | null): string {
  return formatDateTimeGmt7(iso, { emptyValue: '—' });
}

function computeClientTempStatus(
  rec: {
    isRevoked?: boolean;
    activationAt?: string | null;
    expiresAt: string;
    activatedAt?: string | null;
  },
  nowMs = Date.now()
): TempAccountStatus {
  if (rec.isRevoked) return 'revoked';
  const expMs = new Date(rec.expiresAt).getTime();
  if (Number.isNaN(expMs) || expMs <= nowMs) return 'expired';
  if (rec.activationAt) {
    const actMs = new Date(rec.activationAt).getTime();
    if (!Number.isNaN(actMs) && nowMs < actMs) return 'pending_activation';
  }
  return rec.activatedAt ? 'active' : 'ready';
}

function useDebouncedValue<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs, value]);
  return debounced;
}

function tempDtoToManagedAccount(t: TempAccountRecordDto): ManagedAccountItem {
  return {
    id: t.userId,
    username: t.username,
    fullName: t.displayName || t.username,
    avatarUrl: '',
    role: t.role,
    phone: '',
    email: '',
    authProvider: 'temporary',
    linkedProviders: [],
    isTemporary: true,
    isDisabled: false,
    activeSessionCount: t.activeSessionCount ?? 0,
    createdAt: t.createdAt,
    lastSignInAt: t.lastSignInAt || '',
    tempAccount: t,
    tempStatus: t.status || computeClientTempStatus(t),
  };
}

function renderTempStatusTag(status?: TempAccountStatus | null) {
  switch (status) {
    case 'pending_activation':
      return (
        <Tag color="gold" icon={<ClockCircleOutlined />}>
          Chờ kích hoạt
        </Tag>
      );
    case 'ready':
      return (
        <Tag color="cyan" icon={<CheckCircleOutlined />}>
          Sẵn sàng kích hoạt
        </Tag>
      );
    case 'active':
      return (
        <Tag color="green" icon={<CheckCircleOutlined />}>
          Đã kích hoạt
        </Tag>
      );
    case 'expired':
      return <Tag color="default">Hết hạn</Tag>;
    case 'revoked':
      return (
        <Tag color="red" icon={<StopOutlined />}>
          Đã thu hồi
        </Tag>
      );
    default:
      return <Tag>Tạm thời</Tag>;
  }
}

function generateRandomCode(prefix: string): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${out}`;
}

function generateRandomPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#';
  let out = 'Hsr@';
  for (let i = 0; i < 8; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export const AccountsManagementPage: React.FC<AccountsManagementPageProps> = ({
  activeTab,
  currentUser,
  isDark,
  signingOut,
  onThemeChange,
  onSwitchTab,
  onBackToApp,
  onOpenTickets,
  onOpenEditProfile,
  onSignOut,
  onSelfUpdated,
  onUnauthorized,
}) => {
  const { message } = AntdApp.useApp();
  const { token } = theme.useToken();
  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;

  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<ManagedAccountItem[]>([]);
  const [tempAccounts, setTempAccounts] = useState<TempAccountRecordDto[]>([]);
  const [tempGroups, setTempGroups] = useState<TempAccountGroupDto[]>([]);

  const summary = useMemo<AccountsSummary>(() => {
    let adminCount = 0;
    let normalCount = 0;
    let disabledCount = 0;
    let totalActiveSessions = 0;
    for (const a of accounts) {
      if (a.role === 'admin') adminCount += 1;
      else normalCount += 1;
      if (a.isDisabled) disabledCount += 1;
      totalActiveSessions += a.activeSessionCount || 0;
    }
    let tempActiveCount = 0;
    let tempPendingCount = 0;
    let tempExpiredCount = 0;
    for (const t of tempAccounts) {
      if (t.status === 'pending_activation') tempPendingCount += 1;
      else if (t.status === 'expired' || t.status === 'revoked') tempExpiredCount += 1;
      else tempActiveCount += 1;
    }
    return {
      totalAccounts: accounts.length,
      adminCount,
      normalCount,
      disabledCount,
      tempActiveCount,
      tempPendingCount,
      tempExpiredCount,
      totalActiveSessions,
    };
  }, [accounts, tempAccounts]);

  // Filters for /accounts tab (debounced text search for instant typing on large tables)
  const [accountSearch, setAccountSearch] = useState('');
  const debouncedAccountSearch = useDebouncedValue(accountSearch, 350);
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'permanent' | 'temporary'>('all');
  const [stateFilter, setStateFilter] = useState<'all' | 'enabled' | 'disabled'>('all');

  // Filters for /accounts/temp tab
  const [tempSearch, setTempSearch] = useState('');
  const debouncedTempSearch = useDebouncedValue(tempSearch, 350);
  const [tempStatusFilter, setTempStatusFilter] = useState<'all' | TempAccountStatus>('all');
  const [tempGroupFilter, setTempGroupFilter] = useState<'all' | 'ungrouped' | string>('all');

  // Create regular account modal
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [createAccountForm] = Form.useForm<{
    identifier: string;
    fullName: string;
    password: string;
    role: UserRole;
  }>();

  // Edit regular/general account modal
  const [editTarget, setEditTarget] = useState<ManagedAccountItem | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editAccountForm] = Form.useForm<{
    fullName: string;
    role: UserRole;
    newPassword?: string;
  }>();

  // Create / Edit Temporary Account Modal
  const [tempModalMode, setTempModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingTempTarget, setEditingTempTarget] = useState<TempAccountRecordDto | null>(null);
  const [savingTemp, setSavingTemp] = useState(false);
  const [tempForm] = Form.useForm<{
    username: string;
    displayName: string;
    password?: string;
    newPassword?: string;
    role: UserRole;
    groupSelection: string;
    newGroupName?: string;
    activationAt?: Dayjs | null;
    expiresAt: Dayjs;
    advancedSecurity: boolean;
    maxSessions: number;
    sessionTtlMinutes: number;
    preCreateSession: boolean;
    note: string;
  }>();

  // Temp Account Group Modal
  const [groupModalMode, setGroupModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingGroupTarget, setEditingGroupTarget] = useState<TempAccountGroupDto | null>(null);
  const [savingGroup, setSavingGroup] = useState(false);
  const [groupForm] = Form.useForm<{
    name: string;
    activationAt?: Dayjs | null;
    expiresAt: Dayjs;
    note: string;
    memberUserIds: string[];
  }>();

  // Bulk Create Temp Modal
  const [bulkTempOpen, setBulkTempOpen] = useState(false);
  const [savingBulkTemp, setSavingBulkTemp] = useState(false);
  const [bulkTempForm] = Form.useForm<{
    inputMode: 'auto' | 'list';
    prefix: string;
    displayPrefix: string;
    count: number;
    startNumber: number;
    sharedPassword?: string;
    rawLines: string;
    groupSelection: string;
    newGroupName?: string;
    role: UserRole;
    activationAt?: Dayjs | null;
    expiresAt: Dayjs;
    advancedSecurity: boolean;
    maxSessions: number;
    sessionTtlMinutes: number;
    preCreateSession: boolean;
    note: string;
  }>();

  // Bulk Create Regular Accounts Modal
  const [bulkRegularOpen, setBulkRegularOpen] = useState(false);
  const [savingBulkRegular, setSavingBulkRegular] = useState(false);
  const [bulkRegularForm] = Form.useForm<{
    inputMode: 'auto' | 'list';
    prefix: string;
    displayPrefix: string;
    count: number;
    startNumber: number;
    sharedPassword?: string;
    rawLines: string;
    role: UserRole;
  }>();

  // Bulk Result Modal
  const [bulkResult, setBulkResult] = useState<{
    title: string;
    subtitle: string;
    items: Array<{
      username: string;
      displayName: string;
      password: string;
      linkPath?: string;
    }>;
    failed: Array<{ label: string; error: string }>;
  } | null>(null);

  // Created Temp Credentials Result Modal
  const [createdCredentials, setCreatedCredentials] = useState<{
    username: string;
    password: string;
    accessTokenLinkPath: string;
    preCreatedSessionId?: string | null;
    activationAt?: string | null;
    expiresAt: string;
  } | null>(null);

  // Sessions Management Drawer
  const [sessionsTarget, setSessionsTarget] = useState<{
    userId: string;
    username: string;
    fullName: string;
    isTemporary: boolean;
    tempStatus?: TempAccountStatus | null;
  } | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsList, setSessionsList] = useState<SessionItem[]>([]);
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);

  // Multi-select bulk actions state
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [selectedTempIds, setSelectedTempIds] = useState<string[]>([]);
  const [bulkActionBusy, setBulkActionBusy] = useState(false);
  const [bulkAssignGroupOpen, setBulkAssignGroupOpen] = useState(false);
  const [bulkAssignGroupValue, setBulkAssignGroupValue] = useState<string>('none');
  const [exportingDocx, setExportingDocx] = useState(false);
  const [bulkResultDocxItems, setBulkResultDocxItems] = useState<TempDocxExportItem[] | null>(null);

  // Quick Access Link & QR Modal (supports Carousel when multiple accounts selected)
  const [quickAccessItems, setQuickAccessItems] = useState<TempAccountRecordDto[]>([]);
  const [quickAccessSlide, setQuickAccessSlide] = useState(0);
  const [quickAccessLoading, setQuickAccessLoading] = useState(false);
  const quickCarouselRef = useRef<CarouselRef | null>(null);

  useEffect(() => {
    document.title = 'Quản lý tài khoản';
  }, [activeTab]);

  const fetchAllData = useCallback(async () => {
    if (currentUser?.role !== 'admin') {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const [accRes, tempRes, groupRes] = await Promise.all([
        fetch('/api/accounts', { credentials: 'same-origin', cache: 'no-store' }),
        fetch('/api/accounts/temp', { credentials: 'same-origin', cache: 'no-store' }),
        fetch('/api/accounts/temp-groups', { credentials: 'same-origin', cache: 'no-store' }),
      ]);

      if (accRes.status === 401 || tempRes.status === 401 || groupRes.status === 401) {
        onUnauthorized();
        return;
      }

      const accJson = (await accRes.json()) as {
        accounts?: ManagedAccountItem[];
        summary?: AccountsSummary;
        error?: string;
      };
      const tempJson = (await tempRes.json()) as {
        tempAccounts?: TempAccountRecordDto[];
        error?: string;
      };
      const groupJson = (await groupRes.json()) as {
        groups?: TempAccountGroupDto[];
        error?: string;
      };

      if (!accRes.ok) {
        throw new Error(accJson.error || 'Không thể tải danh sách tài khoản.');
      }
      if (!tempRes.ok) {
        throw new Error(tempJson.error || 'Không thể tải danh sách tài khoản tạm thời.');
      }

      setAccounts(accJson.accounts || []);
      setTempAccounts(tempJson.tempAccounts || []);
      setTempGroups(groupJson.groups || []);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Lỗi tải dữ liệu tài khoản.');
    } finally {
      setLoading(false);
    }
  }, [currentUser?.role, message, onUnauthorized]);

  useEffect(() => {
    void fetchAllData();
  }, [fetchAllData]);

  const loadUserSessions = useCallback(
    async (userId: string) => {
      setSessionsLoading(true);
      try {
        const res = await fetch(`/api/accounts/sessions?userId=${encodeURIComponent(userId)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json()) as { sessions?: SessionItem[]; error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Không thể tải danh sách phiên.');
        }
        setSessionsList(data.sessions || []);
      } catch (err) {
        message.error(err instanceof Error ? err.message : 'Lỗi tải danh sách phiên.');
      } finally {
        setSessionsLoading(false);
      }
    },
    [message, onUnauthorized]
  );

  const openSessionsDrawer = (target: {
    userId: string;
    username: string;
    fullName: string;
    isTemporary: boolean;
    tempStatus?: TempAccountStatus | null;
  }) => {
    setSessionsTarget(target);
    void loadUserSessions(target.userId);
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success(`Đã sao chép ${label}.`);
    } catch {
      message.info(text);
    }
  };

  const handleCreateAccount = async (values: {
    identifier: string;
    fullName: string;
    password: string;
    role: UserRole;
  }) => {
    setCreatingAccount(true);
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        error?: string;
        account?: ManagedAccountItem & { password?: string };
      };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể tạo tài khoản.');
      }
      if (data.account) {
        const createdItem: ManagedAccountItem = {
          id: data.account.id,
          username: data.account.username,
          fullName: data.account.fullName,
          avatarUrl: data.account.avatarUrl || '',
          role: data.account.role,
          phone: data.account.phone || '',
          email: data.account.email || '',
          authProvider: data.account.authProvider || 'google',
          linkedProviders: data.account.linkedProviders || ['google'],
          isTemporary: false,
          isDisabled: false,
          activeSessionCount: 0,
          createdAt: data.account.createdAt || new Date().toISOString(),
          lastSignInAt: '',
          tempAccount: null,
          tempStatus: null,
        };
        setAccounts((prev) => [createdItem, ...prev]);
      }
      message.success('Đã tạo tài khoản mới.');
      setCreateAccountOpen(false);
      createAccountForm.resetFields();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Tạo tài khoản thất bại.');
    } finally {
      setCreatingAccount(false);
    }
  };

  const handleSaveEditAccount = async (values: {
    fullName: string;
    role: UserRole;
    newPassword?: string;
  }) => {
    if (!editTarget) return;
    const trimmedName = values.fullName.trim();
    const trimmedPw = values.newPassword?.trim() || '';
    const patchPayload: Record<string, unknown> = { userId: editTarget.id };
    if (trimmedName !== editTarget.fullName) patchPayload.fullName = trimmedName;
    if (values.role !== editTarget.role) patchPayload.role = values.role;
    if (trimmedPw) patchPayload.newPassword = trimmedPw;

    if (Object.keys(patchPayload).length === 1) {
      setEditTarget(null);
      return;
    }

    const target = editTarget;
    const editedSelf = target.id === currentUser?.id;
    const prevAccounts = accounts;
    const prevTempAccounts = tempAccounts;

    // Optimistic local state patch
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === target.id
          ? {
              ...a,
              fullName: trimmedName,
              role: values.role,
              tempAccount: a.tempAccount
                ? { ...a.tempAccount, displayName: trimmedName, role: values.role }
                : null,
            }
          : a
      )
    );
    setTempAccounts((prev) =>
      prev.map((t) =>
        t.userId === target.id ? { ...t, displayName: trimmedName, role: values.role } : t
      )
    );
    setEditTarget(null);
    setSavingEdit(true);

    try {
      const res = await fetch('/api/accounts', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patchPayload),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể cập nhật tài khoản.');
      }
      message.success('Đã cập nhật thông tin tài khoản.');
      if (editedSelf) {
        await onSelfUpdated?.();
      }
    } catch (err) {
      setAccounts(prevAccounts);
      setTempAccounts(prevTempAccounts);
      message.error(err instanceof Error ? err.message : 'Cập nhật thất bại.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleDisable = async (acc: ManagedAccountItem) => {
    const nextDisabled = !acc.isDisabled;
    const prevAccounts = accounts;

    // Optimistic state update
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === acc.id
          ? {
              ...a,
              isDisabled: nextDisabled,
              activeSessionCount: nextDisabled ? 0 : a.activeSessionCount,
            }
          : a
      )
    );

    try {
      const res = await fetch('/api/accounts', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: acc.id, isDisabled: nextDisabled }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể cập nhật trạng thái.');
      }
      message.success(
        nextDisabled
          ? `Đã vô hiệu hóa tài khoản ${acc.username} và thu hồi phiên.`
          : `Đã kích hoạt lại tài khoản ${acc.username}.`
      );
    } catch (err) {
      setAccounts(prevAccounts);
      message.error(err instanceof Error ? err.message : 'Thao tác thất bại.');
    }
  };

  const handleDeleteAccount = async (userId: string) => {
    const prevAccounts = accounts;
    const prevTempAccounts = tempAccounts;
    const prevTempGroups = tempGroups;
    const deletedTemp = tempAccounts.find((t) => t.userId === userId);

    // Optimistic removal from local state
    setAccounts((prev) => prev.filter((a) => a.id !== userId));
    setTempAccounts((prev) => prev.filter((t) => t.userId !== userId));
    if (deletedTemp?.groupId) {
      setTempGroups((prev) =>
        prev.map((g) =>
          g.id === deletedTemp.groupId
            ? {
                ...g,
                memberCount: Math.max(0, g.memberCount - 1),
                memberUserIds: (g.memberUserIds || []).filter((id) => id !== userId),
              }
            : g
        )
      );
    }
    if (sessionsTarget?.userId === userId) {
      setSessionsTarget(null);
    }

    try {
      const res = await fetch('/api/accounts', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể xóa tài khoản.');
      }
      message.success('Đã xóa tài khoản khỏi hệ thống.');
    } catch (err) {
      setAccounts(prevAccounts);
      setTempAccounts(prevTempAccounts);
      setTempGroups(prevTempGroups);
      message.error(err instanceof Error ? err.message : 'Xóa tài khoản thất bại.');
    }
  };

  const openCreateTempModal = () => {
    setEditingTempTarget(null);
    setTempModalMode('create');
    tempForm.setFieldsValue({
      username: generateRandomCode('temp'),
      displayName: '',
      password: generateRandomPassword(),
      role: 'normal',
      groupSelection: 'none',
      newGroupName: '',
      activationAt: null,
      expiresAt: nowGmt7().add(24, 'hour'),
      advancedSecurity: false,
      maxSessions: 1,
      sessionTtlMinutes: 480,
      preCreateSession: false,
      note: '',
    });
  };

  const openEditTempModal = (rec: TempAccountRecordDto) => {
    setEditingTempTarget(rec);
    setTempModalMode('edit');
    tempForm.setFieldsValue({
      username: rec.username,
      displayName: rec.displayName,
      newPassword: '',
      role: rec.role,
      groupSelection: rec.groupId || 'none',
      newGroupName: '',
      activationAt: rec.activationAt ? toGmt7Dayjs(rec.activationAt) : null,
      expiresAt: toGmt7Dayjs(rec.expiresAt),
      advancedSecurity: Boolean(rec.advancedSecurity),
      maxSessions: rec.maxSessions,
      sessionTtlMinutes: rec.sessionTtlMinutes,
      preCreateSession: false,
      note: rec.note,
    });
  };

  const handleSaveTempAccount = async (values: {
    username: string;
    displayName: string;
    password?: string;
    newPassword?: string;
    role: UserRole;
    groupSelection: string;
    newGroupName?: string;
    activationAt?: Dayjs | null;
    expiresAt: Dayjs;
    advancedSecurity: boolean;
    maxSessions: number;
    sessionTtlMinutes: number;
    preCreateSession: boolean;
    note: string;
  }) => {
    if (!values.expiresAt) {
      message.error('Vui lòng chọn ngày giờ hết hạn.');
      return;
    }
    if (values.activationAt && toGmt7Epoch(values.expiresAt) <= toGmt7Epoch(values.activationAt)) {
      message.error('Thời gian hết hạn phải nằm sau thời gian kích hoạt.');
      return;
    }

    const useAdvanced = Boolean(values.advancedSecurity);
    const groupId =
      values.groupSelection && values.groupSelection !== 'none' && values.groupSelection !== 'new'
        ? values.groupSelection
        : null;
    const newGroupName =
      values.groupSelection === 'new' ? (values.newGroupName || '').trim() : '';

    setSavingTemp(true);
    try {
      if (tempModalMode === 'create') {
        const res = await fetch('/api/accounts/temp', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: values.username,
            displayName: values.displayName,
            password: values.password,
            role: values.role,
            groupId,
            newGroupName: newGroupName || undefined,
            activationAt: values.activationAt ? toGmt7Iso(values.activationAt) : null,
            expiresAt: toGmt7Iso(values.expiresAt),
            advancedSecurity: useAdvanced,
            maxSessions: useAdvanced ? values.maxSessions : 1,
            sessionTtlMinutes: useAdvanced ? values.sessionTtlMinutes : 480,
            preCreateSession: useAdvanced ? Boolean(values.preCreateSession) : false,
            note: values.note || '',
          }),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json()) as {
          error?: string;
          tempAccount?: TempAccountRecordDto;
          createdGroup?: TempAccountGroupDto;
          credentials?: {
            username: string;
            password: string;
            accessTokenLinkPath: string;
            preCreatedSessionId?: string | null;
          };
        };
        if (!res.ok || !data.credentials) {
          throw new Error(data.error || 'Không thể tạo tài khoản tạm thời.');
        }

        if (data.tempAccount) {
          const createdTemp = data.tempAccount;
          setTempAccounts((prev) => [createdTemp, ...prev]);
          setAccounts((prev) => [tempDtoToManagedAccount(createdTemp), ...prev]);
          if (data.createdGroup) {
            const g = data.createdGroup;
            setTempGroups((prev) => [
              {
                ...g,
                status: computeClientTempStatus({ activationAt: g.activationAt, expiresAt: g.expiresAt }) === 'expired'
                  ? 'expired'
                  : computeClientTempStatus({ activationAt: g.activationAt, expiresAt: g.expiresAt }) === 'pending_activation'
                    ? 'pending_activation'
                    : 'active',
                memberCount: 1,
                memberUserIds: [createdTemp.userId],
              },
              ...prev,
            ]);
          } else if (createdTemp.groupId) {
            setTempGroups((prev) =>
              prev.map((g) =>
                g.id === createdTemp.groupId
                  ? {
                      ...g,
                      memberCount: g.memberCount + 1,
                      memberUserIds: [...(g.memberUserIds || []), createdTemp.userId],
                    }
                  : g
              )
            );
          }
        }

        setTempModalMode(null);
        setCreatedCredentials({
          ...data.credentials,
          activationAt: data.tempAccount?.activationAt ?? null,
          expiresAt: data.tempAccount?.expiresAt || toGmt7Iso(values.expiresAt),
        });
        message.success('Đã tạo tài khoản tạm thời thành công.');
      } else if (tempModalMode === 'edit' && editingTempTarget) {
        const target = editingTempTarget;
        const nextActIso = values.activationAt ? toGmt7Iso(values.activationAt) : null;
        const nextExpIso = toGmt7Iso(values.expiresAt);
        const nextDisplayName = values.displayName.trim() || target.displayName;
        const nextMaxSessions = useAdvanced ? values.maxSessions : target.maxSessions;
        const nextTtl = useAdvanced ? values.sessionTtlMinutes : target.sessionTtlMinutes;
        const nextNote = (values.note || '').trim();
        const trimmedPw = values.newPassword?.trim() || '';

        const patchPayload: Record<string, unknown> = { userId: target.userId };
        if (nextDisplayName !== target.displayName) patchPayload.displayName = nextDisplayName;
        if (values.role !== target.role) patchPayload.role = values.role;
        if (newGroupName) {
          patchPayload.newGroupName = newGroupName;
        } else if ((groupId ?? null) !== (target.groupId ?? null)) {
          patchPayload.groupId = groupId;
        }
        if (nextActIso !== (target.activationAt ?? null)) patchPayload.activationAt = nextActIso;
        if (nextExpIso !== target.expiresAt) patchPayload.expiresAt = nextExpIso;
        if (useAdvanced !== Boolean(target.advancedSecurity)) {
          patchPayload.advancedSecurity = useAdvanced;
        }
        if (nextMaxSessions !== target.maxSessions) patchPayload.maxSessions = nextMaxSessions;
        if (nextTtl !== target.sessionTtlMinutes) patchPayload.sessionTtlMinutes = nextTtl;
        if (nextNote !== target.note) patchPayload.note = nextNote;
        if (trimmedPw) patchPayload.newPassword = trimmedPw;

        if (Object.keys(patchPayload).length === 1) {
          setTempModalMode(null);
          setEditingTempTarget(null);
          return;
        }

        const matchedGroup = groupId ? tempGroups.find((g) => g.id === groupId) : null;
        const nextGroupName = newGroupName || matchedGroup?.name || '';
        const optimisticTemp: TempAccountRecordDto = {
          ...target,
          displayName: nextDisplayName,
          role: values.role,
          groupId: newGroupName ? target.groupId : groupId,
          groupName: nextGroupName,
          activationAt: nextActIso,
          expiresAt: nextExpIso,
          advancedSecurity: useAdvanced,
          maxSessions: nextMaxSessions,
          sessionTtlMinutes: nextTtl,
          note: nextNote,
        };
        optimisticTemp.status = computeClientTempStatus(optimisticTemp);

        const prevTempAccounts = tempAccounts;
        const prevAccounts = accounts;
        const prevTempGroups = tempGroups;

        setTempAccounts((prev) =>
          prev.map((t) => (t.userId === target.userId ? optimisticTemp : t))
        );
        setAccounts((prev) =>
          prev.map((a) =>
            a.id === target.userId
              ? {
                  ...a,
                  fullName: nextDisplayName,
                  role: values.role,
                  tempAccount: optimisticTemp,
                  tempStatus: optimisticTemp.status || null,
                }
              : a
          )
        );
        setTempModalMode(null);
        setEditingTempTarget(null);

        try {
          const res = await fetch('/api/accounts/temp', {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchPayload),
          });
          if (res.status === 401) {
            onUnauthorized();
            return;
          }
          const data = (await res.json()) as {
            error?: string;
            status?: TempAccountStatus;
            groupId?: string | null;
            groupName?: string;
            createdGroup?: TempAccountGroupDto;
            accessTokenLinkPath?: string;
          };
          if (!res.ok) {
            throw new Error(data.error || 'Không thể cập nhật tài khoản tạm thời.');
          }
          if (data.createdGroup) {
            const g = data.createdGroup;
            const gStatus = computeClientTempStatus({
              activationAt: g.activationAt,
              expiresAt: g.expiresAt,
            });
            setTempGroups((prev) => [
              {
                ...g,
                status:
                  gStatus === 'expired'
                    ? 'expired'
                    : gStatus === 'pending_activation'
                      ? 'pending_activation'
                      : 'active',
                memberCount: 1,
                memberUserIds: [target.userId],
              },
              ...prev,
            ]);
          }
          setTempAccounts((prev) =>
            prev.map((t) =>
              t.userId === target.userId
                ? {
                    ...t,
                    ...(data.groupId !== undefined ? { groupId: data.groupId } : {}),
                    ...(data.groupName !== undefined ? { groupName: data.groupName } : {}),
                    ...(data.status ? { status: data.status } : {}),
                    ...(data.accessTokenLinkPath
                      ? { accessTokenLinkPath: data.accessTokenLinkPath }
                      : {}),
                  }
                : t
            )
          );
          message.success('Đã cập nhật cấu hình tài khoản tạm thời.');
        } catch (err) {
          setTempAccounts(prevTempAccounts);
          setAccounts(prevAccounts);
          setTempGroups(prevTempGroups);
          throw err;
        }
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Thao tác thất bại.');
    } finally {
      setSavingTemp(false);
    }
  };

  const openCreateGroupModal = () => {
    setEditingGroupTarget(null);
    setGroupModalMode('create');
    groupForm.setFieldsValue({
      name: '',
      activationAt: null,
      expiresAt: nowGmt7().add(24, 'hour'),
      note: '',
      memberUserIds: [],
    });
  };

  const openEditGroupModal = (grp: TempAccountGroupDto) => {
    setEditingGroupTarget(grp);
    setGroupModalMode('edit');
    groupForm.setFieldsValue({
      name: grp.name,
      activationAt: grp.activationAt ? toGmt7Dayjs(grp.activationAt) : null,
      expiresAt: toGmt7Dayjs(grp.expiresAt),
      note: grp.note || '',
      memberUserIds:
        grp.memberUserIds ||
        tempAccounts.filter((t) => t.groupId === grp.id).map((t) => t.userId),
    });
  };

  const handleSaveTempGroup = async (values: {
    name: string;
    activationAt?: Dayjs | null;
    expiresAt: Dayjs;
    note: string;
    memberUserIds: string[];
  }) => {
    if (!values.expiresAt) {
      message.error('Vui lòng chọn ngày giờ hết hạn cho nhóm.');
      return;
    }
    if (values.activationAt && toGmt7Epoch(values.expiresAt) <= toGmt7Epoch(values.activationAt)) {
      message.error('Ngày hết hạn phải sau ngày kích hoạt.');
      return;
    }

    const isEdit = groupModalMode === 'edit' && editingGroupTarget;
    const nextName = values.name.trim();
    const nextActIso = values.activationAt ? toGmt7Iso(values.activationAt) : null;
    const nextExpIso = toGmt7Iso(values.expiresAt);
    const nextNote = (values.note || '').trim();
    const nextMembers = values.memberUserIds || [];

    if (isEdit && editingGroupTarget) {
      const target = editingGroupTarget;
      const prevMembers =
        target.memberUserIds ||
        tempAccounts.filter((t) => t.groupId === target.id).map((t) => t.userId);
      const membersSame =
        prevMembers.length === nextMembers.length &&
        prevMembers.every((id) => nextMembers.includes(id));

      const patchPayload: Record<string, unknown> = { groupId: target.id };
      if (nextName !== target.name) patchPayload.name = nextName;
      if (nextActIso !== (target.activationAt ?? null)) patchPayload.activationAt = nextActIso;
      if (nextExpIso !== target.expiresAt) patchPayload.expiresAt = nextExpIso;
      if (nextNote !== (target.note || '')) patchPayload.note = nextNote;
      if (!membersSame) patchPayload.memberUserIds = nextMembers;

      if (Object.keys(patchPayload).length === 1) {
        setGroupModalMode(null);
        setEditingGroupTarget(null);
        return;
      }

      const prevGroups = tempGroups;
      const prevTempAccounts = tempAccounts;
      const prevAccounts = accounts;
      const nextMemberSet = new Set(nextMembers);
      const removedSet = new Set(prevMembers.filter((id) => !nextMemberSet.has(id)));
      const nextStatusRaw = computeClientTempStatus({
        activationAt: nextActIso,
        expiresAt: nextExpIso,
      });
      const nextGroupStatus: TempAccountGroupDto['status'] =
        nextStatusRaw === 'expired'
          ? 'expired'
          : nextStatusRaw === 'pending_activation'
            ? 'pending_activation'
            : 'active';

      // Optimistic local state patch
      setTempGroups((prev) =>
        prev.map((g) =>
          g.id === target.id
            ? {
                ...g,
                name: nextName,
                activationAt: nextActIso,
                expiresAt: nextExpIso,
                note: nextNote,
                status: nextGroupStatus,
                memberCount: nextMembers.length,
                memberUserIds: nextMembers,
              }
            : g
        )
      );
      setTempAccounts((prev) =>
        prev
          .filter((t) => !removedSet.has(t.userId))
          .map((t) => {
            if (!nextMemberSet.has(t.userId)) return t;
            const updated: TempAccountRecordDto = {
              ...t,
              groupId: target.id,
              groupName: nextName,
              activationAt: nextActIso,
              expiresAt: nextExpIso,
            };
            updated.status = computeClientTempStatus(updated);
            return updated;
          })
      );
      setAccounts((prev) =>
        prev
          .filter((a) => !removedSet.has(a.id))
          .map((a) => {
            if (!nextMemberSet.has(a.id) || !a.tempAccount) return a;
            const updated: TempAccountRecordDto = {
              ...a.tempAccount,
              groupId: target.id,
              groupName: nextName,
              activationAt: nextActIso,
              expiresAt: nextExpIso,
            };
            const st = computeClientTempStatus(updated);
            updated.status = st;
            return { ...a, tempAccount: updated, tempStatus: st };
          })
      );
      setGroupModalMode(null);
      setEditingGroupTarget(null);
      setSavingGroup(true);

      try {
        const res = await fetch('/api/accounts/temp-groups', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patchPayload),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json()) as {
          error?: string;
          syncedCount?: number;
          deletedMemberCount?: number;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Không thể lưu nhóm tài khoản tạm thời.');
        }
        message.success(
          `Đã cập nhật nhóm (${data.syncedCount ?? nextMembers.length} thành viên)${
            data.deletedMemberCount ? ` và xóa ${data.deletedMemberCount} thành viên bị gỡ` : ''
          }.`
        );
      } catch (err) {
        setTempGroups(prevGroups);
        setTempAccounts(prevTempAccounts);
        setAccounts(prevAccounts);
        message.error(err instanceof Error ? err.message : 'Thao tác nhóm thất bại.');
      } finally {
        setSavingGroup(false);
      }
      return;
    }

    setSavingGroup(true);
    try {
      const res = await fetch('/api/accounts/temp-groups', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: nextName,
          activationAt: nextActIso,
          expiresAt: nextExpIso,
          note: nextNote,
          memberUserIds: nextMembers,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        error?: string;
        group?: TempAccountGroupDto;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể lưu nhóm tài khoản tạm thời.');
      }

      if (data.group) {
        const createdGrp = data.group;
        const memberSet = new Set(nextMembers);
        setTempGroups((prev) => [{ ...createdGrp, memberUserIds: nextMembers }, ...prev]);
        if (memberSet.size > 0) {
          setTempAccounts((prev) =>
            prev.map((t) => {
              if (!memberSet.has(t.userId)) return t;
              const updated: TempAccountRecordDto = {
                ...t,
                groupId: createdGrp.id,
                groupName: createdGrp.name,
                activationAt: createdGrp.activationAt,
                expiresAt: createdGrp.expiresAt,
              };
              updated.status = computeClientTempStatus(updated);
              return updated;
            })
          );
        }
      }
      message.success('Đã tạo nhóm tài khoản tạm thời mới.');
      setGroupModalMode(null);
      setEditingGroupTarget(null);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Thao tác nhóm thất bại.');
    } finally {
      setSavingGroup(false);
    }
  };

  const handleDeleteTempGroup = async (groupId: string) => {
    const prevGroups = tempGroups;
    const prevTempAccounts = tempAccounts;
    const prevAccounts = accounts;
    const prevGroupFilter = tempGroupFilter;
    const memberIdsToDelete = new Set(
      tempAccounts.filter((t) => t.groupId === groupId).map((t) => t.userId)
    );

    // Optimistic delete of group & its members
    setTempGroups((prev) => prev.filter((g) => g.id !== groupId));
    setTempAccounts((prev) => prev.filter((t) => t.groupId !== groupId));
    setAccounts((prev) => prev.filter((a) => !memberIdsToDelete.has(a.id)));
    if (tempGroupFilter === groupId) {
      setTempGroupFilter('all');
    }

    try {
      const res = await fetch('/api/accounts/temp-groups', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId, deleteMembers: true }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { error?: string; deletedMemberCount?: number };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể xóa nhóm.');
      }
      message.success(
        `Đã xóa nhóm và ${data.deletedMemberCount ?? 0} tài khoản thành viên trong nhóm.`
      );
    } catch (err) {
      setTempGroups(prevGroups);
      setTempAccounts(prevTempAccounts);
      setAccounts(prevAccounts);
      setTempGroupFilter(prevGroupFilter);
      message.error(err instanceof Error ? err.message : 'Xóa nhóm thất bại.');
    }
  };

  const openBulkTempModal = () => {
    setBulkTempOpen(true);
    bulkTempForm.setFieldsValue({
      inputMode: 'auto',
      prefix: 'temp-user',
      displayPrefix: 'Người dùng tạm',
      count: 5,
      startNumber: 1,
      sharedPassword: '',
      rawLines: '',
      groupSelection: 'none',
      newGroupName: '',
      role: 'normal',
      activationAt: null,
      expiresAt: nowGmt7().add(24, 'hour'),
      advancedSecurity: false,
      maxSessions: 1,
      sessionTtlMinutes: 480,
      preCreateSession: false,
      note: '',
    });
  };

  const handleBulkCreateTemp = async (values: {
    inputMode: 'auto' | 'list';
    prefix: string;
    displayPrefix: string;
    count: number;
    startNumber: number;
    sharedPassword?: string;
    rawLines: string;
    groupSelection: string;
    newGroupName?: string;
    role: UserRole;
    activationAt?: Dayjs | null;
    expiresAt: Dayjs;
    advancedSecurity: boolean;
    maxSessions: number;
    sessionTtlMinutes: number;
    preCreateSession: boolean;
    note: string;
  }) => {
    const bulkItems: Array<{ username: string; displayName: string; password: string }> = [];
    const sharedPw = (values.sharedPassword || '').trim();
    if (sharedPw && sharedPw.length < 6) {
      message.error('Mật khẩu dùng chung phải có ít nhất 6 ký tự.');
      return;
    }

    if (values.inputMode === 'auto') {
      const cleanPrefix = (values.prefix || 'temp')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '-');
      const count = Math.min(100, Math.max(1, Math.floor(values.count || 1)));
      const start = Math.max(1, Math.floor(values.startNumber || 1));
      const padLen = String(start + count - 1).length < 2 ? 2 : String(start + count - 1).length;
      for (let i = 0; i < count; i += 1) {
        const idxStr = String(start + i).padStart(padLen, '0');
        bulkItems.push({
          username: `${cleanPrefix}-${idxStr}`,
          displayName: values.displayPrefix?.trim()
            ? `${values.displayPrefix.trim()} ${idxStr}`
            : `Tài khoản tạm ${idxStr}`,
          password: sharedPw || generateRandomPassword(),
        });
      }
    } else {
      const lines = (values.rawLines || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        message.error('Vui lòng nhập ít nhất 1 dòng tài khoản.');
        return;
      }
      if (lines.length > 100) {
        message.error('Tối đa 100 tài khoản mỗi lần tạo hàng loạt.');
        return;
      }
      for (const line of lines) {
        const parts = line.split(/[,;\t|]+/).map((p) => p.trim());
        const uname = parts[0] || '';
        const dname = parts[1] || '';
        const pw = parts[2] || sharedPw || generateRandomPassword();
        bulkItems.push({ username: uname, displayName: dname, password: pw });
      }
    }

    const useAdvanced = Boolean(values.advancedSecurity);
    const groupId =
      values.groupSelection && values.groupSelection !== 'none' && values.groupSelection !== 'new'
        ? values.groupSelection
        : null;
    const newGroupName =
      values.groupSelection === 'new' ? (values.newGroupName || '').trim() : '';

    setSavingBulkTemp(true);
    try {
      const res = await fetch('/api/accounts/temp', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bulkItems,
          groupId,
          newGroupName: newGroupName || undefined,
          role: values.role,
          activationAt: values.activationAt ? toGmt7Iso(values.activationAt) : null,
          expiresAt: toGmt7Iso(values.expiresAt),
          advancedSecurity: useAdvanced,
          maxSessions: useAdvanced ? values.maxSessions : 1,
          sessionTtlMinutes: useAdvanced ? values.sessionTtlMinutes : 480,
          preCreateSession: useAdvanced ? Boolean(values.preCreateSession) : false,
          note: values.note || '',
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        error?: string;
        createdCount?: number;
        failedCount?: number;
        groupId?: string | null;
        groupName?: string;
        createdGroup?: TempAccountGroupDto;
        activationAt?: string | null;
        expiresAt?: string;
        tempAccounts?: TempAccountRecordDto[];
        credentialsList?: Array<{
          username: string;
          displayName: string;
          password: string;
          accessTokenLinkPath: string;
        }>;
        failed?: Array<{ username: string; error: string }>;
      };
      if (!res.ok || !data.credentialsList) {
        throw new Error(data.error || 'Tạo hàng loạt thất bại.');
      }

      if (data.tempAccounts && data.tempAccounts.length > 0) {
        const createdList = data.tempAccounts;
        setTempAccounts((prev) => [...createdList, ...prev]);
        setAccounts((prev) => [...createdList.map(tempDtoToManagedAccount), ...prev]);
        if (data.createdGroup) {
          const g = data.createdGroup;
          const gSt = computeClientTempStatus({
            activationAt: g.activationAt,
            expiresAt: g.expiresAt,
          });
          setTempGroups((prev) => [
            {
              ...g,
              status:
                gSt === 'expired'
                  ? 'expired'
                  : gSt === 'pending_activation'
                    ? 'pending_activation'
                    : 'active',
              memberCount: createdList.length,
              memberUserIds: createdList.map((c) => c.userId),
            },
            ...prev,
          ]);
        } else if (data.groupId) {
          const gid = data.groupId;
          setTempGroups((prev) =>
            prev.map((g) =>
              g.id === gid
                ? {
                    ...g,
                    memberCount: g.memberCount + createdList.length,
                    memberUserIds: [
                      ...(g.memberUserIds || []),
                      ...createdList.map((c) => c.userId),
                    ],
                  }
                : g
            )
          );
        }
      }

      setBulkTempOpen(false);
      setBulkResult({
        title: `Đã tạo ${data.createdCount} tài khoản tạm thời`,
        subtitle: `${
          data.groupName ? `Nhóm: ${data.groupName} · ` : ''
        }${
          data.activationAt
            ? `Kích hoạt từ ${formatDateTime(data.activationAt)}`
            : 'Kích hoạt bất kỳ lúc nào trước hạn'
        } · Hết hạn: ${formatDateTime(data.expiresAt)}`,
        items: data.credentialsList.map((c) => ({
          username: c.username,
          displayName: c.displayName,
          password: c.password,
          linkPath: c.accessTokenLinkPath,
        })),
        failed: (data.failed || []).map((f) => ({ label: f.username, error: f.error })),
      });
      if (data.tempAccounts && data.tempAccounts.length > 0) {
        const pwByUsername = new Map(
          data.credentialsList.map((c) => [c.username, c.password])
        );
        setBulkResultDocxItems(
          data.tempAccounts.map((t) => ({
            ...t,
            password: pwByUsername.get(t.username) || '',
          }))
        );
      } else {
        setBulkResultDocxItems(null);
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Tạo hàng loạt thất bại.');
    } finally {
      setSavingBulkTemp(false);
    }
  };

  const openBulkRegularModal = () => {
    setBulkRegularOpen(true);
    bulkRegularForm.setFieldsValue({
      inputMode: 'auto',
      prefix: 'sv',
      displayPrefix: 'Sinh viên',
      count: 5,
      startNumber: 1,
      sharedPassword: '',
      rawLines: '',
      role: 'normal',
    });
  };

  const handleBulkCreateRegular = async (values: {
    inputMode: 'auto' | 'list';
    prefix: string;
    displayPrefix: string;
    count: number;
    startNumber: number;
    sharedPassword?: string;
    rawLines: string;
    role: UserRole;
  }) => {
    const bulkItems: Array<{
      identifier: string;
      fullName: string;
      password: string;
      role: UserRole;
    }> = [];
    const sharedPw = (values.sharedPassword || '').trim();
    if (sharedPw && sharedPw.length < 6) {
      message.error('Mật khẩu dùng chung phải có ít nhất 6 ký tự.');
      return;
    }

    if (values.inputMode === 'auto') {
      const cleanPrefix = (values.prefix || 'user')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '-');
      const count = Math.min(100, Math.max(1, Math.floor(values.count || 1)));
      const start = Math.max(1, Math.floor(values.startNumber || 1));
      const padLen = String(start + count - 1).length < 2 ? 2 : String(start + count - 1).length;
      for (let i = 0; i < count; i += 1) {
        const idxStr = String(start + i).padStart(padLen, '0');
        bulkItems.push({
          identifier: `${cleanPrefix}-${idxStr}`,
          fullName: values.displayPrefix?.trim()
            ? `${values.displayPrefix.trim()} ${idxStr}`
            : `Người dùng ${idxStr}`,
          password: sharedPw || generateRandomPassword(),
          role: values.role,
        });
      }
    } else {
      const lines = (values.rawLines || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        message.error('Vui lòng nhập ít nhất 1 dòng tài khoản.');
        return;
      }
      if (lines.length > 100) {
        message.error('Tối đa 100 tài khoản mỗi lần tạo hàng loạt.');
        return;
      }
      for (const line of lines) {
        const parts = line.split(/[,;\t|]+/).map((p) => p.trim());
        const ident = parts[0] || '';
        const fname = parts[1] || '';
        const pw = parts[2] || sharedPw || generateRandomPassword();
        bulkItems.push({
          identifier: ident,
          fullName: fname,
          password: pw,
          role: values.role,
        });
      }
    }

    setSavingBulkRegular(true);
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bulkItems,
          role: values.role,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        error?: string;
        createdCount?: number;
        accounts?: Array<ManagedAccountItem & { password?: string }>;
        failed?: Array<{ identifier: string; error: string }>;
      };
      if (!res.ok || !data.accounts) {
        throw new Error(data.error || 'Tạo nhiều tài khoản thất bại.');
      }

      const newItems: ManagedAccountItem[] = data.accounts
        .filter((a) => Boolean(a.id))
        .map((a) => ({
          id: a.id,
          username: a.username,
          fullName: a.fullName,
          avatarUrl: a.avatarUrl || '',
          role: a.role || values.role,
          phone: a.phone || '',
          email: a.email || '',
          authProvider: a.authProvider || 'google',
          linkedProviders: a.linkedProviders || ['google'],
          isTemporary: false,
          isDisabled: false,
          activeSessionCount: 0,
          createdAt: a.createdAt || new Date().toISOString(),
          lastSignInAt: '',
          tempAccount: null,
          tempStatus: null,
        }));
      if (newItems.length > 0) {
        setAccounts((prev) => [...newItems, ...prev]);
      }

      setBulkRegularOpen(false);
      setBulkResultDocxItems(null);
      setBulkResult({
        title: `Đã tạo ${data.createdCount} tài khoản`,
        subtitle: `Vai trò mặc định: ${values.role === 'admin' ? 'Quản trị viên' : 'Người dùng thường'}`,
        items: data.accounts.map((a) => ({
          username: a.username,
          displayName: a.fullName,
          password: a.password || '',
        })),
        failed: (data.failed || []).map((f) => ({ label: f.identifier, error: f.error })),
      });
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Tạo nhiều tài khoản thất bại.');
    } finally {
      setSavingBulkRegular(false);
    }
  };

  const buildBulkCsvContent = () => {
    if (!bulkResult) return '';
    const hasLinks = bulkResult.items.some((i) => Boolean(i.linkPath));
    const header = hasLinks
      ? ['Ten dang nhap', 'Ten hien thi', 'Mat khau', 'Lien ket phien']
      : ['Ten dang nhap', 'Ten hien thi', 'Mat khau'];
    const esc = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    const rows = bulkResult.items.map((i) => {
      const cols = [i.username, i.displayName, i.password];
      if (hasLinks) {
        cols.push(i.linkPath ? `${window.location.origin}${i.linkPath}` : '');
      }
      return cols.map(esc).join(',');
    });
    return `\uFEFF${header.map(esc).join(',')}\n${rows.join('\n')}`;
  };

  const handleDownloadBulkCsv = () => {
    const csv = buildBulkCsvContent();
    if (!csv) return;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `accounts-${nowGmt7().format('YYYYMMDD-HHmmss')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleToggleTempRevoke = async (rec: TempAccountRecordDto) => {
    const nextRevoked = !rec.isRevoked;
    const prevTempAccounts = tempAccounts;
    const prevAccounts = accounts;
    const nextStatus = computeClientTempStatus({ ...rec, isRevoked: nextRevoked });

    // Optimistic state update
    setTempAccounts((prev) =>
      prev.map((t) =>
        t.userId === rec.userId
          ? {
              ...t,
              isRevoked: nextRevoked,
              status: nextStatus,
              activeSessionCount: nextRevoked ? 0 : t.activeSessionCount,
            }
          : t
      )
    );
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === rec.userId
          ? {
              ...a,
              tempStatus: nextStatus,
              activeSessionCount: nextRevoked ? 0 : a.activeSessionCount,
              tempAccount: a.tempAccount
                ? { ...a.tempAccount, isRevoked: nextRevoked, status: nextStatus }
                : null,
            }
          : a
      )
    );

    try {
      const res = await fetch('/api/accounts/temp', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: rec.userId, isRevoked: nextRevoked }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { error?: string; status?: TempAccountStatus };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể cập nhật trạng thái.');
      }
      if (data.status && data.status !== nextStatus) {
        const srvStatus = data.status;
        setTempAccounts((prev) =>
          prev.map((t) => (t.userId === rec.userId ? { ...t, status: srvStatus } : t))
        );
      }
      message.success(
        nextRevoked
          ? `Đã thu hồi tài khoản tạm thời ${rec.username}.`
          : `Đã mở lại tài khoản tạm thời ${rec.username}.`
      );
    } catch (err) {
      setTempAccounts(prevTempAccounts);
      setAccounts(prevAccounts);
      message.error(err instanceof Error ? err.message : 'Thao tác thất bại.');
    }
  };

  const handleIssueTempSession = async (userId: string, createDbSession: boolean) => {
    setSessionBusyId('create');
    try {
      const res = await fetch('/api/accounts/sessions', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, createDbSession }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        error?: string;
        accessTokenLinkPath?: string;
      };
      if (!res.ok || !data.accessTokenLinkPath) {
        throw new Error(data.error || 'Không thể tạo phiên.');
      }
      const fullUrl = `${window.location.origin}${data.accessTokenLinkPath}`;
      await handleCopyText(fullUrl, 'liên kết kích hoạt phiên');
      if (createDbSession) {
        setAccounts((prev) =>
          prev.map((a) =>
            a.id === userId ? { ...a, activeSessionCount: (a.activeSessionCount || 0) + 1 } : a
          )
        );
        setTempAccounts((prev) =>
          prev.map((t) =>
            t.userId === userId
              ? { ...t, activeSessionCount: (t.activeSessionCount || 0) + 1, status: 'active' }
              : t
          )
        );
        await loadUserSessions(userId);
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Lỗi tạo phiên.');
    } finally {
      setSessionBusyId(null);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    if (!sessionsTarget) return;
    const targetUserId = sessionsTarget.userId;
    const prevSessions = sessionsList;
    const prevAccounts = accounts;
    const prevTempAccounts = tempAccounts;
    const nowIso = new Date().toISOString();

    // Optimistic local state patch
    setSessionsList((prev) =>
      prev.map((s) =>
        s.id === sessionId ? { ...s, status: 'revoked', revokedAt: nowIso } : s
      )
    );
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === targetUserId
          ? { ...a, activeSessionCount: Math.max(0, (a.activeSessionCount || 0) - 1) }
          : a
      )
    );
    setTempAccounts((prev) =>
      prev.map((t) =>
        t.userId === targetUserId
          ? { ...t, activeSessionCount: Math.max(0, (t.activeSessionCount || 0) - 1) }
          : t
      )
    );
    setSessionBusyId(sessionId);

    try {
      const res = await fetch('/api/accounts/sessions', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể thu hồi phiên.');
      }
      message.success('Đã thu hồi phiên đăng nhập.');
    } catch (err) {
      setSessionsList(prevSessions);
      setAccounts(prevAccounts);
      setTempAccounts(prevTempAccounts);
      message.error(err instanceof Error ? err.message : 'Thu hồi phiên thất bại.');
    } finally {
      setSessionBusyId(null);
    }
  };

  const handleRevokeAllSessions = async (userId: string) => {
    const prevSessions = sessionsList;
    const prevAccounts = accounts;
    const prevTempAccounts = tempAccounts;
    const nowIso = new Date().toISOString();

    // Optimistic local state patch
    setSessionsList((prev) =>
      prev.map((s) =>
        s.status === 'active' ? { ...s, status: 'revoked', revokedAt: nowIso } : s
      )
    );
    setAccounts((prev) =>
      prev.map((a) => (a.id === userId ? { ...a, activeSessionCount: 0 } : a))
    );
    setTempAccounts((prev) =>
      prev.map((t) => (t.userId === userId ? { ...t, activeSessionCount: 0 } : t))
    );
    setSessionBusyId('all');

    try {
      const res = await fetch('/api/accounts/sessions', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, revokeAll: true }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể thu hồi phiên.');
      }
      message.success('Đã thu hồi toàn bộ phiên đang hoạt động.');
    } catch (err) {
      setSessionsList(prevSessions);
      setAccounts(prevAccounts);
      setTempAccounts(prevTempAccounts);
      message.error(err instanceof Error ? err.message : 'Thu hồi phiên thất bại.');
    } finally {
      setSessionBusyId(null);
    }
  };

  const runInBatches = async <T,>(
    items: T[],
    worker: (item: T) => Promise<void>,
    concurrency = 5
  ): Promise<{ succeeded: T[]; failed: Array<{ item: T; error: string }> }> => {
    const succeeded: T[] = [];
    const failed: Array<{ item: T; error: string }> = [];
    for (let i = 0; i < items.length; i += concurrency) {
      const slice = items.slice(i, i + concurrency);
      const settled = await Promise.allSettled(slice.map((item) => worker(item)));
      settled.forEach((res, idx) => {
        const item = slice[idx];
        if (res.status === 'fulfilled') {
          succeeded.push(item);
        } else {
          failed.push({
            item,
            error: res.reason instanceof Error ? res.reason.message : 'Lỗi xử lý.',
          });
        }
      });
    }
    return { succeeded, failed };
  };

  const handleExportTempDocx = async (
    records: TempDocxExportItem[],
    filenamePrefix = 'tai-khoan-tam-thoi'
  ) => {
    if (records.length === 0) {
      message.warning('Không có tài khoản tạm thời nào để xuất DOCX.');
      return;
    }
    setExportingDocx(true);
    try {
      const { exportTempAccountsToDocx } = await import('../lib/exportTempDocx');
      await exportTempAccountsToDocx(records, {
        origin: window.location.origin,
        exportedAtText: formatDateTimeGmt7(new Date().toISOString(), { includeSeconds: true }),
        filename: `${filenamePrefix}-${nowGmt7().format('YYYYMMDD-HHmmss')}.docx`,
      });
      message.success(`Đã xuất ${records.length} tài khoản tạm thời ra tệp DOCX.`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Không thể xuất tệp DOCX.');
    } finally {
      setExportingDocx(false);
    }
  };

  const openQuickAccessForTempRecords = async (records: TempAccountRecordDto[]) => {
    if (records.length === 0) return;
    setQuickAccessSlide(0);
    const missingLinks = records.filter((r) => !r.accessTokenLinkPath);
    if (missingLinks.length === 0) {
      setQuickAccessItems(records);
      return;
    }

    setQuickAccessLoading(true);
    try {
      const resolvedById = new Map<string, string>();
      await runInBatches(missingLinks, async (rec) => {
        const res = await fetch('/api/accounts/sessions', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: rec.userId, createDbSession: false }),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json()) as { accessTokenLinkPath?: string; error?: string };
        if (!res.ok || !data.accessTokenLinkPath) {
          throw new Error(data.error || 'Không thể lấy liên kết truy cập.');
        }
        resolvedById.set(rec.userId, data.accessTokenLinkPath);
      });

      const merged = records.map((r) => ({
        ...r,
        accessTokenLinkPath: r.accessTokenLinkPath || resolvedById.get(r.userId) || '',
      }));
      if (resolvedById.size > 0) {
        setTempAccounts((prev) =>
          prev.map((t) =>
            resolvedById.has(t.userId)
              ? { ...t, accessTokenLinkPath: resolvedById.get(t.userId) }
              : t
          )
        );
      }
      setQuickAccessItems(merged);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Không thể mở QR & liên kết nhanh.');
    } finally {
      setQuickAccessLoading(false);
    }
  };

  // --- Bulk actions for "Tất cả tài khoản" (/accounts) ---
  const selectedAccountsList = useMemo(
    () => accounts.filter((a) => selectedAccountIds.includes(a.id)),
    [accounts, selectedAccountIds]
  );

  const handleBulkAccountsSetRole = async (role: UserRole) => {
    const targets = selectedAccountsList.filter((a) => a.role !== role);
    if (targets.length === 0) {
      message.info('Các tài khoản đã chọn đều đã có vai trò này.');
      return;
    }
    const targetIds = new Set(targets.map((t) => t.id));
    const prevAccounts = accounts;
    const prevTempAccounts = tempAccounts;

    setAccounts((prev) =>
      prev.map((a) =>
        targetIds.has(a.id)
          ? {
              ...a,
              role,
              tempAccount: a.tempAccount ? { ...a.tempAccount, role } : null,
            }
          : a
      )
    );
    setTempAccounts((prev) =>
      prev.map((t) => (targetIds.has(t.userId) ? { ...t, role } : t))
    );
    setBulkActionBusy(true);

    try {
      const { succeeded, failed } = await runInBatches(targets, async (acc) => {
        const res = await fetch('/api/accounts', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: acc.id, role }),
        });
        if (res.status === 401) {
          onUnauthorized();
          throw new Error('Phiên đăng nhập hết hạn.');
        }
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Cập nhật vai trò thất bại.');
      });

      if (failed.length > 0) {
        const failedIds = new Set(failed.map((f) => f.item.id));
        const prevAccMap = new Map(prevAccounts.map((a) => [a.id, a]));
        const prevTempMap = new Map(prevTempAccounts.map((t) => [t.userId, t]));
        setAccounts((prev) =>
          prev.map((a) => (failedIds.has(a.id) ? prevAccMap.get(a.id) || a : a))
        );
        setTempAccounts((prev) =>
          prev.map((t) => (failedIds.has(t.userId) ? prevTempMap.get(t.userId) || t : t))
        );
        message.warning(
          `Đã cập nhật ${succeeded.length} tài khoản, lỗi ${failed.length}: ${failed[0].error}`
        );
      } else {
        message.success(
          `Đã đổi vai trò ${succeeded.length} tài khoản thành ${
            role === 'admin' ? 'Quản trị viên' : 'Người dùng'
          }.`
        );
      }
      if (targets.some((t) => t.id === currentUser?.id) && succeeded.some((s) => s.id === currentUser?.id)) {
        await onSelfUpdated?.();
      }
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleBulkAccountsSetDisabled = async (nextDisabled: boolean) => {
    const targets = selectedAccountsList.filter(
      (a) => a.id !== currentUser?.id && a.isDisabled !== nextDisabled
    );
    if (targets.length === 0) {
      message.info('Không có tài khoản hợp lệ để thay đổi trạng thái khóa.');
      return;
    }
    const targetIds = new Set(targets.map((t) => t.id));
    const prevAccounts = accounts;

    setAccounts((prev) =>
      prev.map((a) =>
        targetIds.has(a.id)
          ? {
              ...a,
              isDisabled: nextDisabled,
              activeSessionCount: nextDisabled ? 0 : a.activeSessionCount,
            }
          : a
      )
    );
    setBulkActionBusy(true);

    try {
      const { succeeded, failed } = await runInBatches(targets, async (acc) => {
        const res = await fetch('/api/accounts', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: acc.id, isDisabled: nextDisabled }),
        });
        if (res.status === 401) {
          onUnauthorized();
          throw new Error('Phiên đăng nhập hết hạn.');
        }
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Cập nhật thất bại.');
      });

      if (failed.length > 0) {
        const failedIds = new Set(failed.map((f) => f.item.id));
        const prevAccMap = new Map(prevAccounts.map((a) => [a.id, a]));
        setAccounts((prev) =>
          prev.map((a) => (failedIds.has(a.id) ? prevAccMap.get(a.id) || a : a))
        );
        message.warning(
          `Thành công ${succeeded.length}, lỗi ${failed.length}: ${failed[0].error}`
        );
      } else {
        message.success(
          nextDisabled
            ? `Đã vô hiệu hóa ${succeeded.length} tài khoản và thu hồi phiên.`
            : `Đã kích hoạt lại ${succeeded.length} tài khoản.`
        );
      }
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleBulkAccountsRevokeSessions = async () => {
    const targets = selectedAccountsList;
    if (targets.length === 0) return;
    const targetIds = new Set(targets.map((t) => t.id));
    const prevAccounts = accounts;
    const prevTempAccounts = tempAccounts;

    setAccounts((prev) =>
      prev.map((a) => (targetIds.has(a.id) ? { ...a, activeSessionCount: 0 } : a))
    );
    setTempAccounts((prev) =>
      prev.map((t) => (targetIds.has(t.userId) ? { ...t, activeSessionCount: 0 } : t))
    );
    setBulkActionBusy(true);

    try {
      const { succeeded, failed } = await runInBatches(targets, async (acc) => {
        const res = await fetch('/api/accounts/sessions', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: acc.id, revokeAll: true }),
        });
        if (res.status === 401) {
          onUnauthorized();
          throw new Error('Phiên đăng nhập hết hạn.');
        }
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Thu hồi phiên thất bại.');
      });

      if (failed.length > 0) {
        const failedIds = new Set(failed.map((f) => f.item.id));
        const prevAccMap = new Map(prevAccounts.map((a) => [a.id, a]));
        const prevTempMap = new Map(prevTempAccounts.map((t) => [t.userId, t]));
        setAccounts((prev) =>
          prev.map((a) => (failedIds.has(a.id) ? prevAccMap.get(a.id) || a : a))
        );
        setTempAccounts((prev) =>
          prev.map((t) => (failedIds.has(t.userId) ? prevTempMap.get(t.userId) || t : t))
        );
        message.warning(
          `Đã thu hồi phiên của ${succeeded.length} tài khoản, lỗi ${failed.length}.`
        );
      } else {
        message.success(`Đã thu hồi toàn bộ phiên của ${succeeded.length} tài khoản đã chọn.`);
      }
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleBulkDeleteAccounts = async () => {
    const targets = selectedAccountsList.filter((a) => a.id !== currentUser?.id);
    if (targets.length === 0) {
      message.warning('Không thể xóa tài khoản đang đăng nhập.');
      return;
    }
    const targetIds = new Set(targets.map((t) => t.id));
    const prevAccounts = accounts;
    const prevTempAccounts = tempAccounts;
    const prevTempGroups = tempGroups;

    setAccounts((prev) => prev.filter((a) => !targetIds.has(a.id)));
    setTempAccounts((prev) => prev.filter((t) => !targetIds.has(t.userId)));
    setTempGroups((prev) =>
      prev.map((g) => {
        const nextMemberIds = (g.memberUserIds || []).filter((id) => !targetIds.has(id));
        const removedFromGroup = prevTempAccounts.filter(
          (t) => t.groupId === g.id && targetIds.has(t.userId)
        ).length;
        return removedFromGroup > 0
          ? {
              ...g,
              memberCount: Math.max(0, g.memberCount - removedFromGroup),
              memberUserIds: nextMemberIds,
            }
          : g;
      })
    );
    setSelectedAccountIds((prev) => prev.filter((id) => !targetIds.has(id)));
    if (sessionsTarget && targetIds.has(sessionsTarget.userId)) {
      setSessionsTarget(null);
    }
    setBulkActionBusy(true);

    try {
      const { succeeded, failed } = await runInBatches(targets, async (acc) => {
        const res = await fetch('/api/accounts', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: acc.id }),
        });
        if (res.status === 401) {
          onUnauthorized();
          throw new Error('Phiên đăng nhập hết hạn.');
        }
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Xóa thất bại.');
      });

      if (failed.length > 0) {
        const failedIds = new Set(failed.map((f) => f.item.id));
        const restoredAcc = prevAccounts.filter((a) => failedIds.has(a.id));
        const restoredTemp = prevTempAccounts.filter((t) => failedIds.has(t.userId));
        setAccounts((prev) => [...restoredAcc, ...prev]);
        setTempAccounts((prev) => [...restoredTemp, ...prev]);
        setTempGroups(prevTempGroups);
        message.warning(
          `Đã xóa ${succeeded.length} tài khoản, lỗi ${failed.length}: ${failed[0].error}`
        );
      } else {
        message.success(`Đã xóa vĩnh viễn ${succeeded.length} tài khoản.`);
      }
    } finally {
      setBulkActionBusy(false);
    }
  };

  // --- Bulk actions for "Tài khoản tạm thời" (/accounts/temp) ---
  const selectedTempRecords = useMemo(
    () => tempAccounts.filter((t) => selectedTempIds.includes(t.userId)),
    [selectedTempIds, tempAccounts]
  );

  const handleBulkTempSetRevoked = async (nextRevoked: boolean) => {
    const targets = selectedTempRecords.filter((t) => Boolean(t.isRevoked) !== nextRevoked);
    if (targets.length === 0) {
      message.info('Không có tài khoản tạm nào cần thay đổi trạng thái.');
      return;
    }
    const targetIds = new Set(targets.map((t) => t.userId));
    const prevTempAccounts = tempAccounts;
    const prevAccounts = accounts;

    setTempAccounts((prev) =>
      prev.map((t) => {
        if (!targetIds.has(t.userId)) return t;
        const st = computeClientTempStatus({ ...t, isRevoked: nextRevoked });
        return {
          ...t,
          isRevoked: nextRevoked,
          status: st,
          activeSessionCount: nextRevoked ? 0 : t.activeSessionCount,
        };
      })
    );
    setAccounts((prev) =>
      prev.map((a) => {
        if (!targetIds.has(a.id) || !a.tempAccount) return a;
        const st = computeClientTempStatus({ ...a.tempAccount, isRevoked: nextRevoked });
        return {
          ...a,
          tempStatus: st,
          activeSessionCount: nextRevoked ? 0 : a.activeSessionCount,
          tempAccount: { ...a.tempAccount, isRevoked: nextRevoked, status: st },
        };
      })
    );
    setBulkActionBusy(true);

    try {
      const { succeeded, failed } = await runInBatches(targets, async (rec) => {
        const res = await fetch('/api/accounts/temp', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: rec.userId, isRevoked: nextRevoked }),
        });
        if (res.status === 401) {
          onUnauthorized();
          throw new Error('Phiên đăng nhập hết hạn.');
        }
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Thao tác thất bại.');
      });

      if (failed.length > 0) {
        const failedIds = new Set(failed.map((f) => f.item.userId));
        const prevTempMap = new Map(prevTempAccounts.map((t) => [t.userId, t]));
        const prevAccMap = new Map(prevAccounts.map((a) => [a.id, a]));
        setTempAccounts((prev) =>
          prev.map((t) => (failedIds.has(t.userId) ? prevTempMap.get(t.userId) || t : t))
        );
        setAccounts((prev) =>
          prev.map((a) => (failedIds.has(a.id) ? prevAccMap.get(a.id) || a : a))
        );
        message.warning(`Thành công ${succeeded.length}, lỗi ${failed.length}: ${failed[0].error}`);
      } else {
        message.success(
          nextRevoked
            ? `Đã thu hồi ${succeeded.length} tài khoản tạm thời.`
            : `Đã khôi phục ${succeeded.length} tài khoản tạm thời.`
        );
      }
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleBulkTempSetRole = async (role: UserRole) => {
    const targets = selectedTempRecords.filter((t) => t.role !== role);
    if (targets.length === 0) {
      message.info('Các tài khoản tạm đã chọn đều đã có vai trò này.');
      return;
    }
    const targetIds = new Set(targets.map((t) => t.userId));
    const prevTempAccounts = tempAccounts;
    const prevAccounts = accounts;

    setTempAccounts((prev) =>
      prev.map((t) => (targetIds.has(t.userId) ? { ...t, role } : t))
    );
    setAccounts((prev) =>
      prev.map((a) =>
        targetIds.has(a.id)
          ? {
              ...a,
              role,
              tempAccount: a.tempAccount ? { ...a.tempAccount, role } : null,
            }
          : a
      )
    );
    setBulkActionBusy(true);

    try {
      const { succeeded, failed } = await runInBatches(targets, async (rec) => {
        const res = await fetch('/api/accounts/temp', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: rec.userId, role }),
        });
        if (res.status === 401) {
          onUnauthorized();
          throw new Error('Phiên đăng nhập hết hạn.');
        }
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Cập nhật thất bại.');
      });

      if (failed.length > 0) {
        const failedIds = new Set(failed.map((f) => f.item.userId));
        const prevTempMap = new Map(prevTempAccounts.map((t) => [t.userId, t]));
        const prevAccMap = new Map(prevAccounts.map((a) => [a.id, a]));
        setTempAccounts((prev) =>
          prev.map((t) => (failedIds.has(t.userId) ? prevTempMap.get(t.userId) || t : t))
        );
        setAccounts((prev) =>
          prev.map((a) => (failedIds.has(a.id) ? prevAccMap.get(a.id) || a : a))
        );
        message.warning(`Thành công ${succeeded.length}, lỗi ${failed.length}.`);
      } else {
        message.success(
          `Đã cập nhật vai trò cho ${succeeded.length} tài khoản tạm thời.`
        );
      }
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleBulkAssignTempGroup = async () => {
    const targets = selectedTempRecords;
    if (targets.length === 0) return;
    const targetGroupId = bulkAssignGroupValue === 'none' ? null : bulkAssignGroupValue;
    const matchedGroup = targetGroupId
      ? tempGroups.find((g) => g.id === targetGroupId) || null
      : null;

    const targetIds = new Set(targets.map((t) => t.userId));
    const prevTempAccounts = tempAccounts;
    const prevAccounts = accounts;
    const prevTempGroups = tempGroups;

    setTempAccounts((prev) =>
      prev.map((t) => {
        if (!targetIds.has(t.userId)) return t;
        const nextRec: TempAccountRecordDto = matchedGroup
          ? {
              ...t,
              groupId: matchedGroup.id,
              groupName: matchedGroup.name,
              activationAt: matchedGroup.activationAt,
              expiresAt: matchedGroup.expiresAt,
            }
          : { ...t, groupId: null, groupName: '' };
        nextRec.status = computeClientTempStatus(nextRec);
        return nextRec;
      })
    );
    setAccounts((prev) =>
      prev.map((a) => {
        if (!targetIds.has(a.id) || !a.tempAccount) return a;
        const nextRec: TempAccountRecordDto = matchedGroup
          ? {
              ...a.tempAccount,
              groupId: matchedGroup.id,
              groupName: matchedGroup.name,
              activationAt: matchedGroup.activationAt,
              expiresAt: matchedGroup.expiresAt,
            }
          : { ...a.tempAccount, groupId: null, groupName: '' };
        const st = computeClientTempStatus(nextRec);
        nextRec.status = st;
        return { ...a, tempAccount: nextRec, tempStatus: st };
      })
    );
    setBulkAssignGroupOpen(false);
    setBulkActionBusy(true);

    try {
      const { succeeded, failed } = await runInBatches(targets, async (rec) => {
        const res = await fetch('/api/accounts/temp', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: rec.userId, groupId: targetGroupId }),
        });
        if (res.status === 401) {
          onUnauthorized();
          throw new Error('Phiên đăng nhập hết hạn.');
        }
        const data = (await res.json()) as {
          error?: string;
          status?: TempAccountStatus;
          accessTokenLinkPath?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Gán nhóm thất bại.');
        if (data.status || data.accessTokenLinkPath) {
          setTempAccounts((prev) =>
            prev.map((t) =>
              t.userId === rec.userId
                ? {
                    ...t,
                    ...(data.status ? { status: data.status } : {}),
                    ...(data.accessTokenLinkPath
                      ? { accessTokenLinkPath: data.accessTokenLinkPath }
                      : {}),
                  }
                : t
            )
          );
        }
      });

      const succeededIds = new Set(succeeded.map((s) => s.userId));
      setTempGroups((prev) =>
        prev.map((g) => {
          const prevMemberSet = new Set(
            g.memberUserIds ||
              prevTempAccounts.filter((t) => t.groupId === g.id).map((t) => t.userId)
          );
          for (const sid of succeededIds) {
            if (g.id === targetGroupId) prevMemberSet.add(sid);
            else prevMemberSet.delete(sid);
          }
          const nextIds = Array.from(prevMemberSet);
          return { ...g, memberCount: nextIds.length, memberUserIds: nextIds };
        })
      );

      if (failed.length > 0) {
        const failedIds = new Set(failed.map((f) => f.item.userId));
        const prevTempMap = new Map(prevTempAccounts.map((t) => [t.userId, t]));
        const prevAccMap = new Map(prevAccounts.map((a) => [a.id, a]));
        setTempAccounts((prev) =>
          prev.map((t) => (failedIds.has(t.userId) ? prevTempMap.get(t.userId) || t : t))
        );
        setAccounts((prev) =>
          prev.map((a) => (failedIds.has(a.id) ? prevAccMap.get(a.id) || a : a))
        );
        message.warning(`Đã gán ${succeeded.length}, lỗi ${failed.length}: ${failed[0].error}`);
      } else {
        message.success(
          matchedGroup
            ? `Đã chuyển ${succeeded.length} tài khoản vào nhóm "${matchedGroup.name}".`
            : `Đã gỡ ${succeeded.length} tài khoản khỏi nhóm.`
        );
      }
    } catch {
      setTempGroups(prevTempGroups);
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleBulkDeleteTempAccounts = async () => {
    const targets = selectedTempRecords.filter((t) => t.userId !== currentUser?.id);
    if (targets.length === 0) return;
    const targetIds = new Set(targets.map((t) => t.userId));
    const prevTempAccounts = tempAccounts;
    const prevAccounts = accounts;
    const prevTempGroups = tempGroups;

    setTempAccounts((prev) => prev.filter((t) => !targetIds.has(t.userId)));
    setAccounts((prev) => prev.filter((a) => !targetIds.has(a.id)));
    setTempGroups((prev) =>
      prev.map((g) => {
        const nextIds = (g.memberUserIds || []).filter((id) => !targetIds.has(id));
        const removed = prevTempAccounts.filter(
          (t) => t.groupId === g.id && targetIds.has(t.userId)
        ).length;
        return removed > 0
          ? {
              ...g,
              memberCount: Math.max(0, g.memberCount - removed),
              memberUserIds: nextIds,
            }
          : g;
      })
    );
    setSelectedTempIds((prev) => prev.filter((id) => !targetIds.has(id)));
    setBulkActionBusy(true);

    try {
      const { succeeded, failed } = await runInBatches(targets, async (rec) => {
        const res = await fetch('/api/accounts/temp', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: rec.userId }),
        });
        if (res.status === 401) {
          onUnauthorized();
          throw new Error('Phiên đăng nhập hết hạn.');
        }
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Xóa thất bại.');
      });

      if (failed.length > 0) {
        const failedIds = new Set(failed.map((f) => f.item.userId));
        setTempAccounts((prev) => [
          ...prevTempAccounts.filter((t) => failedIds.has(t.userId)),
          ...prev,
        ]);
        setAccounts((prev) => [
          ...prevAccounts.filter((a) => failedIds.has(a.id)),
          ...prev,
        ]);
        setTempGroups(prevTempGroups);
        message.warning(`Đã xóa ${succeeded.length}, lỗi ${failed.length}: ${failed[0].error}`);
      } else {
        message.success(`Đã xóa vĩnh viễn ${succeeded.length} tài khoản tạm thời.`);
      }
    } finally {
      setBulkActionBusy(false);
    }
  };

  const filteredAccounts = useMemo(() => {
    const q = debouncedAccountSearch.trim().toLowerCase();
    return accounts.filter((a) => {
      if (roleFilter !== 'all' && a.role !== roleFilter) return false;
      if (typeFilter === 'permanent' && a.isTemporary) return false;
      if (typeFilter === 'temporary' && !a.isTemporary) return false;
      if (stateFilter === 'enabled' && a.isDisabled) return false;
      if (stateFilter === 'disabled' && !a.isDisabled) return false;
      if (q) {
        const hay = `${a.username} ${a.fullName} ${a.phone} ${a.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [accounts, debouncedAccountSearch, roleFilter, stateFilter, typeFilter]);

  const filteredTempAccounts = useMemo(() => {
    const q = debouncedTempSearch.trim().toLowerCase();
    return tempAccounts.filter((t) => {
      if (tempStatusFilter !== 'all' && t.status !== tempStatusFilter) return false;
      if (tempGroupFilter === 'ungrouped' && t.groupId) return false;
      if (
        tempGroupFilter !== 'all' &&
        tempGroupFilter !== 'ungrouped' &&
        t.groupId !== tempGroupFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${t.username} ${t.displayName} ${t.groupName || ''} ${t.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [debouncedTempSearch, tempAccounts, tempGroupFilter, tempStatusFilter]);

  const displayName = currentUser?.fullName || currentUser?.username || 'Admin';
  const avatarInitial = displayName.trim().charAt(0).toUpperCase() || 'A';

  const accountMenuItems: MenuProps['items'] = [
    {
      key: 'identity',
      icon: <UserOutlined />,
      label: <span style={{ fontWeight: 500, color: token.colorText }}>{displayName}</span>,
      disabled: true,
      style: { cursor: 'default', opacity: 1 },
    },
    { type: 'divider' },
    {
      key: 'tickets',
      icon: <MailOutlined />,
      label: 'Hòm thư hỗ trợ',
      onClick: onOpenTickets,
    },
    {
      key: 'profile',
      icon: <EditOutlined />,
      label: 'Chỉnh sửa hồ sơ',
      onClick: onOpenEditProfile,
    },
    {
      key: 'theme',
      icon: isDark ? <SunOutlined /> : <MoonOutlined />,
      label: isDark ? 'Chế độ sáng/ tối (Tối)' : 'Chế độ sáng/ tối (Sáng)',
      onClick: () => onThemeChange(!isDark),
    },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: signingOut ? 'Đang đăng xuất...' : 'Đăng xuất',
      danger: true,
      disabled: signingOut,
      onClick: onSignOut,
    },
  ];

  const accountsColumns: ColumnsType<ManagedAccountItem> = [
    {
      title: 'Tài khoản',
      key: 'account',
      render: (_, acc) => {
        const init = (acc.fullName || acc.username || 'U').trim().charAt(0).toUpperCase();
        return (
          <Space size={10} align="center">
            <Avatar src={acc.avatarUrl || undefined} size={34}>
              {!acc.avatarUrl ? init : null}
            </Avatar>
            <div style={{ minWidth: 0 }}>
              <Space size={6} wrap>
                <Typography.Text strong>{acc.fullName || acc.username}</Typography.Text>
                {acc.id === currentUser?.id && <Tag color="blue">Bạn</Tag>}
                {acc.isTemporary && <Tag color="purple">Tạm thời</Tag>}
              </Space>
              <div style={{ fontSize: 12, color: token.colorTextSecondary }}>
                {acc.username}
                {acc.phone && acc.phone !== acc.username ? ` · ${acc.phone}` : ''}
                {acc.email && acc.email !== acc.username ? ` · ${acc.email}` : ''}
              </div>
            </div>
          </Space>
        );
      },
    },
    {
      title: 'Vai trò',
      dataIndex: 'role',
      key: 'role',
      width: 130,
      render: (role: UserRole) =>
        role === 'admin' ? (
          <Tag color="geekblue" icon={<SafetyCertificateOutlined />}>
            Quản trị viên
          </Tag>
        ) : (
          <Tag>Người dùng</Tag>
        ),
    },
    {
      title: 'Xác thực / Liên kết',
      key: 'providers',
      width: 170,
      render: (_, acc) =>
        acc.isTemporary ? (
          <Tag color="purple" icon={<ClockCircleOutlined />}>
            Tài khoản tạm
          </Tag>
        ) : (
          <Space size={4} wrap>
            {(acc.linkedProviders.length > 0 ? acc.linkedProviders : [acc.authProvider]).map(
              (p) => (
                <Tag key={p} color={p === 'zalo' ? 'blue' : 'volcano'}>
                  {p === 'zalo' ? 'Zalo' : 'Google'}
                </Tag>
              )
            )}
          </Space>
        ),
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 170,
      render: (_, acc) => {
        if (acc.isDisabled) {
          return (
            <Tag color="red" icon={<LockOutlined />}>
              Đã vô hiệu hóa
            </Tag>
          );
        }
        if (acc.isTemporary && acc.tempStatus) {
          return renderTempStatusTag(acc.tempStatus);
        }
        return (
          <Tag color="green" icon={<CheckCircleOutlined />}>
            Đang hoạt động
          </Tag>
        );
      },
    },
    {
      title: 'Phiên',
      key: 'sessions',
      width: 110,
      render: (_, acc) => (
        <Button
          size="small"
          icon={<KeyOutlined />}
          onClick={() =>
            openSessionsDrawer({
              userId: acc.id,
              username: acc.username,
              fullName: acc.fullName,
              isTemporary: acc.isTemporary,
              tempStatus: acc.tempStatus,
            })
          }
        >
          {acc.activeSessionCount} phiên
        </Button>
      ),
    },
    {
      title: 'Hoạt động gần nhất',
      key: 'activity',
      width: 170,
      render: (_, acc) => (
        <div style={{ fontSize: 12, color: token.colorTextSecondary }}>
          <div>ĐN: {formatDateTime(acc.lastSignInAt)}</div>
          <div>Tạo: {formatDateTime(acc.createdAt)}</div>
        </div>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 210,
      render: (_, acc) => {
        const isSelf = acc.id === currentUser?.id;
        return (
          <Space size={4} wrap>
            <Tooltip title="Chỉnh sửa / Đổi vai trò / Đặt lại mật khẩu">
              <Button
                size="small"
                icon={<EditOutlined />}
                onClick={() => {
                  setEditTarget(acc);
                  editAccountForm.setFieldsValue({
                    fullName: acc.fullName,
                    role: acc.role,
                    newPassword: '',
                  });
                }}
              />
            </Tooltip>
            <Tooltip title="Quản lý phiên đăng nhập">
              <Button
                size="small"
                icon={<KeyOutlined />}
                onClick={() =>
                  openSessionsDrawer({
                    userId: acc.id,
                    username: acc.username,
                    fullName: acc.fullName,
                    isTemporary: acc.isTemporary,
                    tempStatus: acc.tempStatus,
                  })
                }
              />
            </Tooltip>
            <Popconfirm
              title={
                acc.isDisabled
                  ? `Kích hoạt lại tài khoản "${acc.username}"?`
                  : `Vô hiệu hóa "${acc.username}" và đăng xuất mọi phiên?`
              }
              okText="Xác nhận"
              cancelText="Hủy"
              disabled={isSelf}
              onConfirm={() => void handleToggleDisable(acc)}
            >
              <Tooltip title={isSelf ? 'Không thể khóa chính mình' : acc.isDisabled ? 'Mở khóa' : 'Vô hiệu hóa'}>
                <Button
                  size="small"
                  danger={!acc.isDisabled}
                  disabled={isSelf}
                  icon={acc.isDisabled ? <UnlockOutlined /> : <LockOutlined />}
                />
              </Tooltip>
            </Popconfirm>
            <Popconfirm
              title={`Xóa vĩnh viễn tài khoản "${acc.username}"?`}
              description="Tất cả phiên đăng nhập sẽ bị xóa và không thể hoàn tác."
              okText="Xóa"
              okButtonProps={{ danger: true }}
              cancelText="Hủy"
              disabled={isSelf}
              onConfirm={() => void handleDeleteAccount(acc.id)}
            >
              <Tooltip title={isSelf ? 'Không thể tự xóa' : 'Xóa tài khoản'}>
                <Button size="small" danger disabled={isSelf} icon={<DeleteOutlined />} />
              </Tooltip>
            </Popconfirm>
          </Space>
        );
      },
    },
  ];

  const tempColumns: ColumnsType<TempAccountRecordDto> = [
    {
      title: 'Tài khoản tạm thời',
      key: 'tempUser',
      render: (_, rec) => (
        <div>
          <Space size={6} wrap>
            <Typography.Text strong>{rec.displayName || rec.username}</Typography.Text>
            <Tag color={rec.role === 'admin' ? 'geekblue' : 'default'}>
              {rec.role === 'admin' ? 'Admin' : 'Người dùng'}
            </Tag>
            {rec.groupName && (
              <Tag color="purple" icon={<FolderOutlined />}>
                {rec.groupName}
              </Tag>
            )}
          </Space>
          <div style={{ fontSize: 12, color: token.colorTextSecondary }}>
            Tên đăng nhập: <Typography.Text code>{rec.username}</Typography.Text>
          </div>
          {rec.note && (
            <div style={{ fontSize: 12, color: token.colorTextSecondary, marginTop: 2 }}>
              Ghi chú: {rec.note}
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 165,
      render: (_, rec) => (
        <Space direction="vertical" size={2}>
          {renderTempStatusTag(rec.status)}
          {rec.activatedAt && (
            <span style={{ fontSize: 11, color: token.colorTextSecondary }}>
              Kích hoạt: {formatDateTime(rec.activatedAt)}
            </span>
          )}
        </Space>
      ),
    },
    {
      title: 'Ngày kích hoạt',
      key: 'activationAt',
      width: 185,
      render: (_, rec) =>
        rec.activationAt ? (
          <span>{formatDateTime(rec.activationAt)}</span>
        ) : (
          <Tag color="blue">Bất kỳ lúc nào trước hạn</Tag>
        ),
    },
    {
      title: 'Ngày hết hạn',
      key: 'expiresAt',
      width: 170,
      render: (_, rec) => <span>{formatDateTime(rec.expiresAt)}</span>,
    },
    {
      title: 'Phiên & Thời lượng',
      key: 'sessions',
      width: 185,
      render: (_, rec) => (
        <Space direction="vertical" size={2}>
          <Button
            size="small"
            icon={<KeyOutlined />}
            onClick={() =>
              openSessionsDrawer({
                userId: rec.userId,
                username: rec.username,
                fullName: rec.displayName || rec.username,
                isTemporary: true,
                tempStatus: rec.status,
              })
            }
          >
            {rec.advancedSecurity
              ? `${rec.activeSessionCount || 0} / ${rec.maxSessions} phiên`
              : `${rec.activeSessionCount || 0} phiên`}
          </Button>
          {rec.advancedSecurity ? (
            <Space size={4} wrap>
              <Tag color="orange" style={{ marginInlineEnd: 0 }}>
                Bảo mật nâng cao
              </Tag>
              <span style={{ fontSize: 11.5, color: token.colorTextSecondary }}>
                {rec.sessionTtlMinutes} phút/phiên
              </span>
            </Space>
          ) : (
            <span style={{ fontSize: 11.5, color: token.colorTextSecondary }}>
              Tự do đến lúc hết hạn
            </span>
          )}
        </Space>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 245,
      render: (_, rec) => (
        <Space size={4} wrap>
          <Tooltip title="Xem QR & Liên kết truy cập nhanh">
            <Button
              size="small"
              icon={<QrcodeOutlined />}
              loading={quickAccessLoading}
              disabled={rec.status === 'expired' || rec.status === 'revoked'}
              onClick={() => void openQuickAccessForTempRecords([rec])}
            />
          </Tooltip>
          <Tooltip title="Quản lý / Tạo / Thu hồi phiên">
            <Button
              size="small"
              icon={<KeyOutlined />}
              onClick={() =>
                openSessionsDrawer({
                  userId: rec.userId,
                  username: rec.username,
                  fullName: rec.displayName || rec.username,
                  isTemporary: true,
                  tempStatus: rec.status,
                })
              }
            />
          </Tooltip>
          <Tooltip title="Chỉnh sửa lịch kích hoạt / Gia hạn">
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => openEditTempModal(rec)}
            />
          </Tooltip>
          <Popconfirm
            title={
              rec.isRevoked
                ? `Khôi phục tài khoản tạm thời "${rec.username}"?`
                : `Thu hồi "${rec.username}" và ngắt toàn bộ phiên?`
            }
            okText="Xác nhận"
            cancelText="Hủy"
            onConfirm={() => void handleToggleTempRevoke(rec)}
          >
            <Tooltip title={rec.isRevoked ? 'Khôi phục' : 'Thu hồi ngay'}>
              <Button
                size="small"
                danger={!rec.isRevoked}
                icon={rec.isRevoked ? <CheckCircleOutlined /> : <StopOutlined />}
              />
            </Tooltip>
          </Popconfirm>
          <Popconfirm
            title={`Xóa vĩnh viễn tài khoản tạm "${rec.username}"?`}
            okText="Xóa"
            okButtonProps={{ danger: true }}
            cancelText="Hủy"
            onConfirm={() => void handleDeleteAccount(rec.userId)}
          >
            <Tooltip title="Xóa vĩnh viễn">
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const renderTopHeader = () => (
    <header
      className="hsr-topbar"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        background: token.colorBgContainer,
        borderBottom: `1px solid ${token.colorBorderSecondary}`,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 1400,
          margin: '0 auto',
          display: 'flex',
          flexDirection: isMobile ? 'column' : 'row',
          alignItems: isMobile ? 'stretch' : 'center',
          justifyContent: 'space-between',
          gap: isMobile ? 10 : 16,
        }}
      >
        <Flex align="center" justify="space-between" gap={10} style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <img
              src={isDark ? logoWhite : logoColourised}
              alt="Logo UTT"
              className="hsr-topbar-logo"
            />
            {!isMobile && (
              <>
                <Divider orientation="vertical" className="hsr-topbar-divider" />
                <Typography.Text strong className="hsr-topbar-title">
                  <TeamOutlined style={{ marginRight: 6 }} />
                  Quản lý tài khoản
                </Typography.Text>
              </>
            )}
          </div>

          {isMobile && currentUser && (
            <Dropdown
              menu={{ items: accountMenuItems }}
              trigger={['click']}
              placement="bottomRight"
            >
              <button
                type="button"
                aria-label="Mở menu tài khoản"
                style={{
                  appearance: 'none',
                  background: 'transparent',
                  border: 0,
                  padding: '4px 6px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  color: token.colorText,
                  flexShrink: 0,
                }}
              >
                <Avatar
                  size={28}
                  src={currentUser.avatarUrl || undefined}
                  style={{
                    flexShrink: 0,
                    backgroundColor: '#7a7a7a',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  {!currentUser.avatarUrl ? avatarInitial : null}
                </Avatar>
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    color: token.colorText,
                    whiteSpace: 'nowrap',
                    maxWidth: 118,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {displayName}
                </span>
              </button>
            </Dropdown>
          )}
        </Flex>

        {isMobile ? (
          <Flex vertical gap={8}>
            <Typography.Text strong style={{ fontSize: 14 }}>
              <TeamOutlined style={{ marginRight: 6 }} />
              Quản lý tài khoản
            </Typography.Text>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 8,
              }}
            >
              <Button icon={<ArrowLeftOutlined />} block onClick={onBackToApp}>
                Mô phỏng
              </Button>
              <Button icon={<MailOutlined />} block onClick={onOpenTickets}>
                Hòm thư
              </Button>
            </div>
          </Flex>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
            <Space size={8}>
              <Button icon={<ArrowLeftOutlined />} onClick={onBackToApp}>
                Quay lại mô phỏng
              </Button>
              <Button icon={<MailOutlined />} onClick={onOpenTickets}>
                Hòm thư hỗ trợ
              </Button>
            </Space>

            {currentUser && (
              <Dropdown
                menu={{ items: accountMenuItems }}
                trigger={['click']}
                placement="bottomRight"
              >
                <button
                  type="button"
                  aria-label="Mở menu tài khoản"
                  style={{
                    appearance: 'none',
                    background: 'transparent',
                    border: 0,
                    padding: '4px 6px',
                    borderRadius: 6,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    color: token.colorText,
                  }}
                >
                  <Avatar
                    size={28}
                    src={currentUser.avatarUrl || undefined}
                    style={{
                      flexShrink: 0,
                      backgroundColor: '#7a7a7a',
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    {!currentUser.avatarUrl ? avatarInitial : null}
                  </Avatar>
                  <span
                    style={{
                      fontSize: 13.5,
                      fontWeight: 500,
                      color: token.colorText,
                      whiteSpace: 'nowrap',
                      maxWidth: 160,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {displayName}
                  </span>
                </button>
              </Dropdown>
            )}
          </div>
        )}
      </div>
    </header>
  );

  if (currentUser?.role !== 'admin') {
    return (
      <Layout style={{ minHeight: '100vh', background: token.colorBgLayout }}>
        {renderTopHeader()}
        <Layout.Content className="hsr-main-content">
          <Card>
            <Result
              status="403"
              title="403 — Không có quyền truy cập"
              subTitle="Chỉ tài khoản Quản trị viên (Admin) mới được phép truy cập trang Quản lý tài khoản."
              extra={
                <Button type="primary" icon={<ArrowLeftOutlined />} onClick={onBackToApp}>
                  Quay lại mô phỏng
                </Button>
              }
            />
          </Card>
        </Layout.Content>
      </Layout>
    );
  }

  return (
    <Layout style={{ minHeight: '100vh', background: token.colorBgLayout }}>
      {renderTopHeader()}

      <Layout.Content className="hsr-main-content">
        <Flex vertical gap={isMobile ? 12 : 16}>
          <Row gutter={[10, 10]} align="stretch">
            <Col xs={12} sm={12} md={6}>
              <Card size="small" style={{ height: '100%' }}>
                <Statistic
                  title="Tổng tài khoản"
                  value={summary.totalAccounts}
                  prefix={<TeamOutlined />}
                />
              </Card>
            </Col>
            <Col xs={12} sm={12} md={6}>
              <Card size="small" style={{ height: '100%' }}>
                <Statistic
                  title="Quản trị viên / Người dùng"
                  value={`${summary.adminCount} / ${summary.normalCount}`}
                  prefix={<SafetyCertificateOutlined />}
                />
              </Card>
            </Col>
            <Col xs={12} sm={12} md={6}>
              <Card size="small" style={{ height: '100%' }}>
                <Statistic
                  title="Tài khoản tạm hiệu lực / chờ"
                  value={`${summary.tempActiveCount} / ${summary.tempPendingCount}`}
                  prefix={<ClockCircleOutlined />}
                />
              </Card>
            </Col>
            <Col xs={12} sm={12} md={6}>
              <Card size="small" style={{ height: '100%' }}>
                <Statistic
                  title="Phiên đang hoạt động"
                  value={summary.totalActiveSessions}
                  prefix={<KeyOutlined />}
                />
              </Card>
            </Col>
          </Row>

          <Card styles={{ body: { padding: isMobile ? 12 : 24 } }}>
            <Tabs
              activeKey={activeTab}
              onChange={(key) => onSwitchTab(key === 'temp' ? 'temp' : 'accounts')}
              items={[
                {
                  key: 'accounts',
                  label: (
                    <span>
                      <TeamOutlined /> Tất cả tài khoản ({accounts.length})
                    </span>
                  ),
                  children: (
                    <Flex vertical gap={12}>
                      <Flex wrap="wrap" gap={8} justify={isMobile ? 'flex-start' : 'flex-end'}>
                        <Button
                          icon={<ReloadOutlined />}
                          loading={loading}
                          onClick={() => void fetchAllData()}
                        >
                          Làm mới
                        </Button>
                        <Button icon={<UsergroupAddOutlined />} onClick={openBulkRegularModal}>
                          Tạo nhiều
                        </Button>
                        <Button
                          type="primary"
                          icon={<UserAddOutlined />}
                          onClick={() => {
                            createAccountForm.setFieldsValue({
                              identifier: '',
                              fullName: '',
                              password: '',
                              role: 'normal',
                            });
                            setCreateAccountOpen(true);
                          }}
                        >
                          Tạo tài khoản
                        </Button>
                      </Flex>

                      <Row gutter={[10, 10]}>
                        <Col xs={24} md={9}>
                          <Input.Search
                            allowClear
                            placeholder="Tìm tên đăng nhập, họ tên, SĐT, email..."
                            value={accountSearch}
                            onChange={(e) => setAccountSearch(e.target.value)}
                          />
                        </Col>
                        <Col xs={24} sm={8} md={5}>
                          <Select
                            style={{ width: '100%' }}
                            value={roleFilter}
                            onChange={(v) => setRoleFilter(v)}
                            options={[
                              { label: 'Mọi vai trò', value: 'all' },
                              { label: 'Quản trị viên', value: 'admin' },
                              { label: 'Người dùng', value: 'normal' },
                            ]}
                          />
                        </Col>
                        <Col xs={24} sm={8} md={5}>
                          <Select
                            style={{ width: '100%' }}
                            value={typeFilter}
                            onChange={(v) => setTypeFilter(v)}
                            options={[
                              { label: 'Mọi loại tài khoản', value: 'all' },
                              { label: 'Tài khoản thường', value: 'permanent' },
                              { label: 'Tài khoản tạm thời', value: 'temporary' },
                            ]}
                          />
                        </Col>
                        <Col xs={24} sm={8} md={5}>
                          <Select
                            style={{ width: '100%' }}
                            value={stateFilter}
                            onChange={(v) => setStateFilter(v)}
                            options={[
                              { label: 'Mọi trạng thái', value: 'all' },
                              { label: 'Đang hoạt động', value: 'enabled' },
                              { label: 'Đã vô hiệu hóa', value: 'disabled' },
                            ]}
                          />
                        </Col>
                      </Row>

                      {selectedAccountIds.length > 0 && (
                        <Card
                          size="small"
                          style={{
                            background: token.colorInfoBg,
                            borderColor: token.colorInfoBorder,
                          }}
                        >
                          <Flex wrap="wrap" gap={8} justify="space-between" align="center">
                            <Space size={8} wrap>
                              <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                                Đã chọn {selectedAccountIds.length} tài khoản
                              </Tag>
                              <Button
                                size="small"
                                icon={<CloseOutlined />}
                                onClick={() => setSelectedAccountIds([])}
                              >
                                Bỏ chọn
                              </Button>
                            </Space>
                            <Space size={6} wrap>
                              <Popconfirm
                                title={`Đặt ${selectedAccountIds.length} tài khoản thành Quản trị viên?`}
                                okText="Xác nhận"
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkAccountsSetRole('admin')}
                              >
                                <Button
                                  size="small"
                                  icon={<SafetyCertificateOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Đặt Admin
                                </Button>
                              </Popconfirm>
                              <Popconfirm
                                title={`Đặt ${selectedAccountIds.length} tài khoản thành Người dùng thường?`}
                                okText="Xác nhận"
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkAccountsSetRole('normal')}
                              >
                                <Button
                                  size="small"
                                  icon={<UserOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Đặt Người dùng
                                </Button>
                              </Popconfirm>
                              <Popconfirm
                                title={`Thu hồi toàn bộ phiên của ${selectedAccountIds.length} tài khoản?`}
                                okText="Thu hồi"
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkAccountsRevokeSessions()}
                              >
                                <Button
                                  size="small"
                                  icon={<KeyOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Thu hồi phiên
                                </Button>
                              </Popconfirm>
                              <Popconfirm
                                title={`Vô hiệu hóa các tài khoản đã chọn?`}
                                okText="Vô hiệu hóa"
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkAccountsSetDisabled(true)}
                              >
                                <Button
                                  size="small"
                                  danger
                                  icon={<LockOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Vô hiệu hóa
                                </Button>
                              </Popconfirm>
                              <Popconfirm
                                title={`Kích hoạt lại các tài khoản đã chọn?`}
                                okText="Kích hoạt"
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkAccountsSetDisabled(false)}
                              >
                                <Button
                                  size="small"
                                  icon={<UnlockOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Kích hoạt lại
                                </Button>
                              </Popconfirm>
                              <Popconfirm
                                title={`Xóa vĩnh viễn ${selectedAccountIds.length} tài khoản đã chọn?`}
                                description="Tài khoản đang đăng nhập sẽ được giữ lại. Hành động này không thể hoàn tác."
                                okText="Xóa"
                                okButtonProps={{ danger: true }}
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkDeleteAccounts()}
                              >
                                <Button
                                  size="small"
                                  danger
                                  icon={<DeleteOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Xóa đã chọn
                                </Button>
                              </Popconfirm>
                            </Space>
                          </Flex>
                        </Card>
                      )}

                      {isMobile ? (
                        filteredAccounts.length === 0 ? (
                          <Empty description="Không có tài khoản phù hợp." />
                        ) : (
                          <Flex vertical gap={10}>
                            <Flex justify="space-between" align="center">
                              <Checkbox
                                checked={
                                  filteredAccounts.length > 0 &&
                                  filteredAccounts.every((a) => selectedAccountIds.includes(a.id))
                                }
                                indeterminate={
                                  filteredAccounts.some((a) => selectedAccountIds.includes(a.id)) &&
                                  !filteredAccounts.every((a) => selectedAccountIds.includes(a.id))
                                }
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedAccountIds(filteredAccounts.map((a) => a.id));
                                  } else {
                                    const visible = new Set(filteredAccounts.map((a) => a.id));
                                    setSelectedAccountIds((prev) =>
                                      prev.filter((id) => !visible.has(id))
                                    );
                                  }
                                }}
                              >
                                Chọn tất cả ({filteredAccounts.length})
                              </Checkbox>
                            </Flex>
                            {filteredAccounts.map((acc) => {
                              const isSelf = acc.id === currentUser?.id;
                              const init = (acc.fullName || acc.username || 'U')
                                .trim()
                                .charAt(0)
                                .toUpperCase();
                              const isChecked = selectedAccountIds.includes(acc.id);
                              return (
                                <Card
                                  key={acc.id}
                                  size="small"
                                  style={
                                    isChecked
                                      ? { borderColor: token.colorPrimary }
                                      : undefined
                                  }
                                >
                                  <Flex vertical gap={8}>
                                    <Flex justify="space-between" align="flex-start" gap={8}>
                                      <Space size={10} align="center" style={{ minWidth: 0 }}>
                                        <Checkbox
                                          checked={isChecked}
                                          onChange={(e) => {
                                            setSelectedAccountIds((prev) =>
                                              e.target.checked
                                                ? Array.from(new Set([...prev, acc.id]))
                                                : prev.filter((id) => id !== acc.id)
                                            );
                                          }}
                                        />
                                        <Avatar src={acc.avatarUrl || undefined} size={34}>
                                          {!acc.avatarUrl ? init : null}
                                        </Avatar>
                                        <div style={{ minWidth: 0 }}>
                                          <Typography.Text strong style={{ display: 'block' }}>
                                            {acc.fullName || acc.username}
                                          </Typography.Text>
                                          <Typography.Text
                                            type="secondary"
                                            style={{ fontSize: 12, wordBreak: 'break-all' }}
                                          >
                                            {acc.username}
                                          </Typography.Text>
                                        </div>
                                      </Space>
                                      {acc.role === 'admin' ? (
                                        <Tag color="geekblue">Admin</Tag>
                                      ) : (
                                        <Tag>Người dùng</Tag>
                                      )}
                                    </Flex>

                                    <Space size={4} wrap>
                                      {isSelf && <Tag color="blue">Bạn</Tag>}
                                      {acc.isTemporary ? (
                                        <>
                                          <Tag color="purple">Tạm thời</Tag>
                                          {acc.tempStatus && renderTempStatusTag(acc.tempStatus)}
                                        </>
                                      ) : (
                                        (acc.linkedProviders.length > 0
                                          ? acc.linkedProviders
                                          : [acc.authProvider]
                                        ).map((p) => (
                                          <Tag key={p} color={p === 'zalo' ? 'blue' : 'volcano'}>
                                            {p === 'zalo' ? 'Zalo' : 'Google'}
                                          </Tag>
                                        ))
                                      )}
                                      {acc.isDisabled ? (
                                        <Tag color="red" icon={<LockOutlined />}>
                                          Đã vô hiệu hóa
                                        </Tag>
                                      ) : !acc.isTemporary ? (
                                        <Tag color="green" icon={<CheckCircleOutlined />}>
                                          Hoạt động
                                        </Tag>
                                      ) : null}
                                    </Space>

                                    <div style={{ fontSize: 12, color: token.colorTextSecondary }}>
                                      ĐN gần nhất: {formatDateTime(acc.lastSignInAt)} · Tạo:{' '}
                                      {formatDateTime(acc.createdAt)}
                                    </div>

                                    <Flex wrap="wrap" gap={6} justify="space-between" align="center">
                                      <Button
                                        size="small"
                                        icon={<KeyOutlined />}
                                        onClick={() =>
                                          openSessionsDrawer({
                                            userId: acc.id,
                                            username: acc.username,
                                            fullName: acc.fullName,
                                            isTemporary: acc.isTemporary,
                                            tempStatus: acc.tempStatus,
                                          })
                                        }
                                      >
                                        {acc.activeSessionCount} phiên
                                      </Button>
                                      <Space size={6} wrap>
                                        <Button
                                          size="small"
                                          icon={<EditOutlined />}
                                          onClick={() => {
                                            setEditTarget(acc);
                                            editAccountForm.setFieldsValue({
                                              fullName: acc.fullName,
                                              role: acc.role,
                                              newPassword: '',
                                            });
                                          }}
                                        >
                                          Sửa
                                        </Button>
                                        <Popconfirm
                                          title={
                                            acc.isDisabled
                                              ? `Kích hoạt lại "${acc.username}"?`
                                              : `Vô hiệu hóa "${acc.username}"?`
                                          }
                                          okText="Xác nhận"
                                          cancelText="Hủy"
                                          disabled={isSelf}
                                          onConfirm={() => void handleToggleDisable(acc)}
                                        >
                                          <Button
                                            size="small"
                                            danger={!acc.isDisabled}
                                            disabled={isSelf}
                                            icon={
                                              acc.isDisabled ? <UnlockOutlined /> : <LockOutlined />
                                            }
                                          />
                                        </Popconfirm>
                                        <Popconfirm
                                          title={`Xóa vĩnh viễn "${acc.username}"?`}
                                          okText="Xóa"
                                          okButtonProps={{ danger: true }}
                                          cancelText="Hủy"
                                          disabled={isSelf}
                                          onConfirm={() => void handleDeleteAccount(acc.id)}
                                        >
                                          <Button
                                            size="small"
                                            danger
                                            disabled={isSelf}
                                            icon={<DeleteOutlined />}
                                          />
                                        </Popconfirm>
                                      </Space>
                                    </Flex>
                                  </Flex>
                                </Card>
                              );
                            })}
                          </Flex>
                        )
                      ) : (
                        <Table<ManagedAccountItem>
                          rowKey="id"
                          loading={loading}
                          dataSource={filteredAccounts}
                          columns={accountsColumns}
                          rowSelection={{
                            selectedRowKeys: selectedAccountIds,
                            preserveSelectedRowKeys: true,
                            onChange: (keys) => setSelectedAccountIds(keys.map(String)),
                          }}
                          scroll={{ x: 'max-content' }}
                          pagination={{ pageSize: 10, showSizeChanger: true }}
                          locale={{
                            emptyText: <Empty description="Không có tài khoản phù hợp." />,
                          }}
                        />
                      )}
                    </Flex>
                  ),
                },
                {
                  key: 'temp',
                  label: (
                    <Space size={6}>
                      <ClockCircleOutlined />
                      <span>{isMobile ? 'Tài khoản tạm' : 'Tài khoản tạm thời (/accounts/temp)'}</span>
                      <Badge count={tempAccounts.length} showZero color="#1677ff" />
                    </Space>
                  ),
                  children: (
                    <Flex vertical gap={12}>
                      <Flex wrap="wrap" gap={8} justify={isMobile ? 'flex-start' : 'flex-end'}>
                        <Button
                          icon={<ReloadOutlined />}
                          loading={loading}
                          onClick={() => void fetchAllData()}
                        >
                          Làm mới
                        </Button>
                        <Button
                          icon={<FileWordOutlined />}
                          loading={exportingDocx}
                          disabled={
                            selectedTempRecords.length === 0 && filteredTempAccounts.length === 0
                          }
                          onClick={() =>
                            void handleExportTempDocx(
                              selectedTempRecords.length > 0
                                ? selectedTempRecords
                                : filteredTempAccounts
                            )
                          }
                        >
                          {selectedTempRecords.length > 0
                            ? `Xuất DOCX (${selectedTempRecords.length})`
                            : `Xuất DOCX (${filteredTempAccounts.length})`}
                        </Button>
                        <Button icon={<FolderOutlined />} onClick={openCreateGroupModal}>
                          Tạo nhóm
                        </Button>
                        <Button icon={<UsergroupAddOutlined />} onClick={openBulkTempModal}>
                          Tạo nhiều
                        </Button>
                        <Button
                          type="primary"
                          icon={<PlusOutlined />}
                          onClick={openCreateTempModal}
                        >
                          Tạo tài khoản tạm thời
                        </Button>
                      </Flex>

                      <Alert
                        type="info"
                        showIcon
                        message="Cơ chế kích hoạt, nhóm và hết hạn tài khoản tạm thời"
                        description="Tài khoản tạm thời bắt buộc có thời gian hết hạn (nếu để trống ngày kích hoạt thì có thể kích hoạt bất kỳ lúc nào trước hạn). Khi gán vào Nhóm tài khoản tạm thời và chỉnh sửa thời gian của nhóm, mọi tài khoản trong nhóm sẽ tự động cập nhật theo."
                      />

                      <Card
                        size="small"
                        title={
                          <Space size={8}>
                            <FolderOutlined />
                            <span>Nhóm tài khoản tạm thời ({tempGroups.length})</span>
                          </Space>
                        }
                        extra={
                          <Button
                            size="small"
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={openCreateGroupModal}
                          >
                            Tạo nhóm
                          </Button>
                        }
                      >
                        {isMobile ? (
                          tempGroups.length === 0 ? (
                            <Empty
                              image={Empty.PRESENTED_IMAGE_SIMPLE}
                              description="Chưa có nhóm tài khoản tạm thời nào."
                            />
                          ) : (
                            <Flex vertical gap={8}>
                              {tempGroups.map((g) => (
                                <Card key={g.id} size="small">
                                  <Flex vertical gap={6}>
                                    <Flex justify="space-between" align="center" wrap="wrap" gap={6}>
                                      <Typography.Text strong>{g.name}</Typography.Text>
                                      {g.status === 'expired' ? (
                                        <Tag color="default">Hết hạn</Tag>
                                      ) : g.status === 'pending_activation' ? (
                                        <Tag color="gold" icon={<ClockCircleOutlined />}>
                                          Chờ kích hoạt
                                        </Tag>
                                      ) : (
                                        <Tag color="green" icon={<CheckCircleOutlined />}>
                                          Đang hiệu lực
                                        </Tag>
                                      )}
                                    </Flex>
                                    <div style={{ fontSize: 12, color: token.colorTextSecondary }}>
                                      <div>
                                        Kích hoạt:{' '}
                                        {g.activationAt
                                          ? formatDateTime(g.activationAt)
                                          : 'Bất kỳ lúc nào trước hạn'}
                                      </div>
                                      <div>Hết hạn: {formatDateTime(g.expiresAt)}</div>
                                    </div>
                                    <Flex justify="space-between" align="center" gap={8}>
                                      <Button
                                        size="small"
                                        icon={<FilterOutlined />}
                                        type={tempGroupFilter === g.id ? 'primary' : 'default'}
                                        onClick={() =>
                                          setTempGroupFilter((prev) =>
                                            prev === g.id ? 'all' : g.id
                                          )
                                        }
                                      >
                                        {g.memberCount} thành viên
                                      </Button>
                                      <Space size={6}>
                                        <Button
                                          size="small"
                                          icon={<EditOutlined />}
                                          onClick={() => openEditGroupModal(g)}
                                        >
                                          Sửa
                                        </Button>
                                        <Popconfirm
                                          title={`Xóa nhóm "${g.name}" và ${g.memberCount} thành viên?`}
                                          description="Toàn bộ tài khoản thành viên trong nhóm cũng sẽ bị xóa vĩnh viễn."
                                          okText="Xóa nhóm & thành viên"
                                          okButtonProps={{ danger: true }}
                                          cancelText="Hủy"
                                          onConfirm={() => void handleDeleteTempGroup(g.id)}
                                        >
                                          <Button size="small" danger icon={<DeleteOutlined />} />
                                        </Popconfirm>
                                      </Space>
                                    </Flex>
                                  </Flex>
                                </Card>
                              ))}
                            </Flex>
                          )
                        ) : (
                          <Table<TempAccountGroupDto>
                            rowKey="id"
                            size="small"
                            loading={loading}
                            dataSource={tempGroups}
                            scroll={{ x: 'max-content' }}
                            pagination={{ pageSize: 5, hideOnSinglePage: true }}
                            locale={{
                              emptyText: (
                                <Empty
                                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                                  description="Chưa có nhóm tài khoản tạm thời nào."
                                />
                              ),
                            }}
                            columns={[
                              {
                                title: 'Tên nhóm',
                                key: 'name',
                                render: (_, g) => (
                                  <div>
                                    <Typography.Text strong>{g.name}</Typography.Text>
                                    {g.note && (
                                      <div
                                        style={{
                                          fontSize: 12,
                                          color: token.colorTextSecondary,
                                        }}
                                      >
                                        {g.note}
                                      </div>
                                    )}
                                  </div>
                                ),
                              },
                              {
                                title: 'Trạng thái',
                                key: 'status',
                                width: 145,
                                render: (_, g) =>
                                  g.status === 'expired' ? (
                                    <Tag color="default">Hết hạn</Tag>
                                  ) : g.status === 'pending_activation' ? (
                                    <Tag color="gold" icon={<ClockCircleOutlined />}>
                                      Chờ kích hoạt
                                    </Tag>
                                  ) : (
                                    <Tag color="green" icon={<CheckCircleOutlined />}>
                                      Đang hiệu lực
                                    </Tag>
                                  ),
                              },
                              {
                                title: 'Kích hoạt',
                                key: 'activationAt',
                                width: 185,
                                render: (_, g) =>
                                  g.activationAt ? (
                                    <span>{formatDateTime(g.activationAt)}</span>
                                  ) : (
                                    <Tag color="blue">Bất kỳ lúc nào trước hạn</Tag>
                                  ),
                              },
                              {
                                title: 'Kết thúc / Hết hạn',
                                key: 'expiresAt',
                                width: 170,
                                render: (_, g) => <span>{formatDateTime(g.expiresAt)}</span>,
                              },
                              {
                                title: 'Thành viên',
                                key: 'members',
                                width: 110,
                                render: (_, g) => (
                                  <Button
                                    size="small"
                                    icon={<FilterOutlined />}
                                    type={tempGroupFilter === g.id ? 'primary' : 'default'}
                                    onClick={() =>
                                      setTempGroupFilter((prev) => (prev === g.id ? 'all' : g.id))
                                    }
                                  >
                                    {g.memberCount} TK
                                  </Button>
                                ),
                              },
                              {
                                title: 'Thao tác',
                                key: 'act',
                                width: 140,
                                render: (_, g) => (
                                  <Space size={4}>
                                    <Tooltip title="Sửa thời gian kích hoạt/kết thúc & thành viên nhóm">
                                      <Button
                                        size="small"
                                        icon={<EditOutlined />}
                                        onClick={() => openEditGroupModal(g)}
                                      />
                                    </Tooltip>
                                    <Popconfirm
                                      title={`Xóa nhóm "${g.name}" và ${g.memberCount} thành viên?`}
                                      description="Toàn bộ tài khoản thành viên trong nhóm cũng sẽ bị xóa vĩnh viễn."
                                      okText="Xóa nhóm & thành viên"
                                      okButtonProps={{ danger: true }}
                                      cancelText="Hủy"
                                      onConfirm={() => void handleDeleteTempGroup(g.id)}
                                    >
                                      <Tooltip title="Xóa nhóm & thành viên">
                                        <Button size="small" danger icon={<DeleteOutlined />} />
                                      </Tooltip>
                                    </Popconfirm>
                                  </Space>
                                ),
                              },
                            ]}
                          />
                        )}
                      </Card>

                      <Row gutter={[10, 10]}>
                        <Col xs={24} md={10}>
                          <Input.Search
                            allowClear
                            placeholder="Tìm tên đăng nhập, tên hiển thị, nhóm, ghi chú..."
                            value={tempSearch}
                            onChange={(e) => setTempSearch(e.target.value)}
                          />
                        </Col>
                        <Col xs={24} sm={12} md={7}>
                          <Select
                            style={{ width: '100%' }}
                            value={tempGroupFilter}
                            onChange={(v) => setTempGroupFilter(v)}
                            options={[
                              { label: 'Tất cả nhóm', value: 'all' },
                              { label: 'Không thuộc nhóm', value: 'ungrouped' },
                              ...tempGroups.map((g) => ({
                                label: `Nhóm: ${g.name} (${g.memberCount})`,
                                value: g.id,
                              })),
                            ]}
                          />
                        </Col>
                        <Col xs={24} sm={12} md={7}>
                          <Select
                            style={{ width: '100%' }}
                            value={tempStatusFilter}
                            onChange={(v) => setTempStatusFilter(v)}
                            options={[
                              { label: 'Tất cả trạng thái', value: 'all' },
                              { label: 'Sẵn sàng kích hoạt', value: 'ready' },
                              { label: 'Chờ kích hoạt', value: 'pending_activation' },
                              { label: 'Đã kích hoạt', value: 'active' },
                              { label: 'Hết hạn', value: 'expired' },
                              { label: 'Đã thu hồi', value: 'revoked' },
                            ]}
                          />
                        </Col>
                      </Row>

                      {selectedTempIds.length > 0 && (
                        <Card
                          size="small"
                          style={{
                            background: token.colorInfoBg,
                            borderColor: token.colorInfoBorder,
                          }}
                        >
                          <Flex wrap="wrap" gap={8} justify="space-between" align="center">
                            <Space size={8} wrap>
                              <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                                Đã chọn {selectedTempIds.length} tài khoản tạm
                              </Tag>
                              <Button
                                size="small"
                                icon={<CloseOutlined />}
                                onClick={() => setSelectedTempIds([])}
                              >
                                Bỏ chọn
                              </Button>
                            </Space>
                            <Space size={6} wrap>
                              <Button
                                size="small"
                                type="primary"
                                icon={<QrcodeOutlined />}
                                loading={quickAccessLoading}
                                onClick={() =>
                                  void openQuickAccessForTempRecords(selectedTempRecords)
                                }
                              >
                                QR & Liên kết ({selectedTempRecords.length})
                              </Button>
                              <Button
                                size="small"
                                icon={<FileWordOutlined />}
                                loading={exportingDocx}
                                onClick={() => void handleExportTempDocx(selectedTempRecords)}
                              >
                                Xuất DOCX
                              </Button>
                              <Button
                                size="small"
                                icon={<FolderOutlined />}
                                loading={bulkActionBusy}
                                onClick={() => {
                                  setBulkAssignGroupValue('none');
                                  setBulkAssignGroupOpen(true);
                                }}
                              >
                                Gán nhóm
                              </Button>
                              <Popconfirm
                                title={`Đặt ${selectedTempRecords.length} tài khoản tạm thành Admin?`}
                                okText="Xác nhận"
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkTempSetRole('admin')}
                              >
                                <Button
                                  size="small"
                                  icon={<SafetyCertificateOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Đặt Admin
                                </Button>
                              </Popconfirm>
                              <Popconfirm
                                title={`Đặt ${selectedTempRecords.length} tài khoản tạm thành Người dùng?`}
                                okText="Xác nhận"
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkTempSetRole('normal')}
                              >
                                <Button
                                  size="small"
                                  icon={<UserOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Đặt Người dùng
                                </Button>
                              </Popconfirm>
                              <Popconfirm
                                title={`Thu hồi ${selectedTempRecords.length} tài khoản tạm thời đã chọn?`}
                                okText="Thu hồi"
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkTempSetRevoked(true)}
                              >
                                <Button
                                  size="small"
                                  danger
                                  icon={<StopOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Thu hồi
                                </Button>
                              </Popconfirm>
                              <Popconfirm
                                title={`Khôi phục các tài khoản tạm thời đã chọn?`}
                                okText="Khôi phục"
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkTempSetRevoked(false)}
                              >
                                <Button
                                  size="small"
                                  icon={<CheckCircleOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Khôi phục
                                </Button>
                              </Popconfirm>
                              <Popconfirm
                                title={`Xóa vĩnh viễn ${selectedTempRecords.length} tài khoản tạm thời?`}
                                okText="Xóa"
                                okButtonProps={{ danger: true }}
                                cancelText="Hủy"
                                onConfirm={() => void handleBulkDeleteTempAccounts()}
                              >
                                <Button
                                  size="small"
                                  danger
                                  icon={<DeleteOutlined />}
                                  loading={bulkActionBusy}
                                >
                                  Xóa
                                </Button>
                              </Popconfirm>
                            </Space>
                          </Flex>
                        </Card>
                      )}

                      {isMobile ? (
                        filteredTempAccounts.length === 0 ? (
                          <Empty description="Chưa có tài khoản tạm thời nào." />
                        ) : (
                          <Flex vertical gap={10}>
                            <Flex justify="space-between" align="center">
                              <Checkbox
                                checked={
                                  filteredTempAccounts.length > 0 &&
                                  filteredTempAccounts.every((t) =>
                                    selectedTempIds.includes(t.userId)
                                  )
                                }
                                indeterminate={
                                  filteredTempAccounts.some((t) =>
                                    selectedTempIds.includes(t.userId)
                                  ) &&
                                  !filteredTempAccounts.every((t) =>
                                    selectedTempIds.includes(t.userId)
                                  )
                                }
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedTempIds(filteredTempAccounts.map((t) => t.userId));
                                  } else {
                                    const visible = new Set(
                                      filteredTempAccounts.map((t) => t.userId)
                                    );
                                    setSelectedTempIds((prev) =>
                                      prev.filter((id) => !visible.has(id))
                                    );
                                  }
                                }}
                              >
                                Chọn tất cả ({filteredTempAccounts.length})
                              </Checkbox>
                            </Flex>
                            {filteredTempAccounts.map((rec) => {
                              const isChecked = selectedTempIds.includes(rec.userId);
                              return (
                              <Card
                                key={rec.userId}
                                size="small"
                                style={
                                  isChecked ? { borderColor: token.colorPrimary } : undefined
                                }
                              >
                                <Flex vertical gap={8}>
                                  <Flex justify="space-between" align="flex-start" gap={8}>
                                    <Space size={8} align="start" style={{ minWidth: 0 }}>
                                      <Checkbox
                                        checked={isChecked}
                                        style={{ marginTop: 2 }}
                                        onChange={(e) => {
                                          setSelectedTempIds((prev) =>
                                            e.target.checked
                                              ? Array.from(new Set([...prev, rec.userId]))
                                              : prev.filter((id) => id !== rec.userId)
                                          );
                                        }}
                                      />
                                      <div style={{ minWidth: 0 }}>
                                        <Typography.Text strong>
                                          {rec.displayName || rec.username}
                                        </Typography.Text>
                                        <div style={{ fontSize: 12, color: token.colorTextSecondary }}>
                                          <Typography.Text code>{rec.username}</Typography.Text>
                                        </div>
                                      </div>
                                    </Space>
                                    {renderTempStatusTag(rec.status)}
                                  </Flex>

                                  <Space size={4} wrap>
                                    <Tag color={rec.role === 'admin' ? 'geekblue' : 'default'}>
                                      {rec.role === 'admin' ? 'Admin' : 'Người dùng'}
                                    </Tag>
                                    {rec.groupName && (
                                      <Tag color="purple" icon={<FolderOutlined />}>
                                        {rec.groupName}
                                      </Tag>
                                    )}
                                    {rec.advancedSecurity && (
                                      <Tag color="orange">Bảo mật nâng cao</Tag>
                                    )}
                                  </Space>

                                  <div style={{ fontSize: 12, color: token.colorTextSecondary }}>
                                    <div>
                                      Kích hoạt:{' '}
                                      {rec.activationAt
                                        ? formatDateTime(rec.activationAt)
                                        : 'Bất kỳ lúc nào trước hạn'}
                                    </div>
                                    <div>Hết hạn: {formatDateTime(rec.expiresAt)}</div>
                                    {rec.note && <div>Ghi chú: {rec.note}</div>}
                                  </div>

                                  <Flex wrap="wrap" gap={6} justify="space-between" align="center">
                                    <Button
                                      size="small"
                                      icon={<KeyOutlined />}
                                      onClick={() =>
                                        openSessionsDrawer({
                                          userId: rec.userId,
                                          username: rec.username,
                                          fullName: rec.displayName || rec.username,
                                          isTemporary: true,
                                          tempStatus: rec.status,
                                        })
                                      }
                                    >
                                      {rec.advancedSecurity
                                        ? `${rec.activeSessionCount || 0} / ${rec.maxSessions} phiên`
                                        : `${rec.activeSessionCount || 0} phiên`}
                                    </Button>

                                    <Space size={6} wrap>
                                      <Button
                                        size="small"
                                        icon={<QrcodeOutlined />}
                                        loading={quickAccessLoading}
                                        disabled={
                                          rec.status === 'expired' || rec.status === 'revoked'
                                        }
                                        onClick={() => void openQuickAccessForTempRecords([rec])}
                                      >
                                        QR & Link
                                      </Button>
                                      <Button
                                        size="small"
                                        icon={<EditOutlined />}
                                        onClick={() => openEditTempModal(rec)}
                                      >
                                        Sửa
                                      </Button>
                                      <Popconfirm
                                        title={
                                          rec.isRevoked
                                            ? `Khôi phục "${rec.username}"?`
                                            : `Thu hồi "${rec.username}"?`
                                        }
                                        okText="Xác nhận"
                                        cancelText="Hủy"
                                        onConfirm={() => void handleToggleTempRevoke(rec)}
                                      >
                                        <Button
                                          size="small"
                                          danger={!rec.isRevoked}
                                          icon={
                                            rec.isRevoked ? (
                                              <CheckCircleOutlined />
                                            ) : (
                                              <StopOutlined />
                                            )
                                          }
                                        />
                                      </Popconfirm>
                                      <Popconfirm
                                        title={`Xóa vĩnh viễn "${rec.username}"?`}
                                        okText="Xóa"
                                        okButtonProps={{ danger: true }}
                                        cancelText="Hủy"
                                        onConfirm={() => void handleDeleteAccount(rec.userId)}
                                      >
                                        <Button size="small" danger icon={<DeleteOutlined />} />
                                      </Popconfirm>
                                    </Space>
                                  </Flex>
                                </Flex>
                              </Card>
                              );
                            })}
                          </Flex>
                        )
                      ) : (
                        <Table<TempAccountRecordDto>
                          rowKey="userId"
                          loading={loading}
                          dataSource={filteredTempAccounts}
                          columns={tempColumns}
                          rowSelection={{
                            selectedRowKeys: selectedTempIds,
                            preserveSelectedRowKeys: true,
                            onChange: (keys) => setSelectedTempIds(keys.map(String)),
                          }}
                          scroll={{ x: 'max-content' }}
                          pagination={{ pageSize: 10, showSizeChanger: true }}
                          locale={{
                            emptyText: (
                              <Empty description="Chưa có tài khoản tạm thời nào." />
                            ),
                          }}
                        />
                      )}
                    </Flex>
                  ),
                },
              ]}
            />
          </Card>
        </Flex>
      </Layout.Content>

      {/* Modal: Create Regular Account */}
      <Modal
        open={createAccountOpen}
        title="Tạo tài khoản mới"
        onCancel={() => setCreateAccountOpen(false)}
        footer={null}
        destroyOnHidden
        width={480}
        style={{ maxWidth: 'calc(100vw - 24px)' }}
      >
        <Form
          form={createAccountForm}
          layout="vertical"
          onFinish={(v) => void handleCreateAccount(v)}
        >
          <Form.Item
            name="identifier"
            label="Email, số điện thoại hoặc tên đăng nhập"
            rules={[{ required: true, message: 'Vui lòng nhập định danh đăng nhập' }]}
          >
            <Input placeholder="vd: user@gmail.com, 0912345678 hoặc sv_01" />
          </Form.Item>
          <Form.Item name="fullName" label="Tên hiển thị">
            <Input placeholder="Nhập tên hiển thị" maxLength={80} />
          </Form.Item>
          <Form.Item
            name="password"
            label="Mật khẩu"
            rules={[
              { required: true, message: 'Vui lòng nhập mật khẩu' },
              { min: 6, message: 'Mật khẩu tối thiểu 6 ký tự' },
            ]}
          >
            <Input.Password placeholder="Ít nhất 6 ký tự" />
          </Form.Item>
          <Form.Item name="role" label="Vai trò" initialValue="normal">
            <Select
              options={[
                { label: 'Người dùng thường', value: 'normal' },
                { label: 'Quản trị viên (Admin)', value: 'admin' },
              ]}
            />
          </Form.Item>
          <Flex justify="end" gap={8}>
            <Button onClick={() => setCreateAccountOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={creatingAccount}>
              Tạo tài khoản
            </Button>
          </Flex>
        </Form>
      </Modal>

      {/* Modal: Edit Account / Role / Reset Password */}
      <Modal
        open={Boolean(editTarget)}
        title={`Chỉnh sửa tài khoản: ${editTarget?.username || ''}`}
        onCancel={() => setEditTarget(null)}
        footer={null}
        destroyOnHidden
        width={480}
        style={{ maxWidth: 'calc(100vw - 24px)' }}
      >
        <Form
          form={editAccountForm}
          layout="vertical"
          onFinish={(v) => void handleSaveEditAccount(v)}
        >
          <Form.Item
            name="fullName"
            label="Tên hiển thị"
            rules={[{ required: true, message: 'Tên hiển thị không được để trống' }]}
          >
            <Input maxLength={80} />
          </Form.Item>
          <Form.Item name="role" label="Vai trò">
            <Select
              options={[
                { label: 'Người dùng thường', value: 'normal' },
                { label: 'Quản trị viên (Admin)', value: 'admin' },
              ]}
            />
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(prev, cur) => prev.role !== cur.role}>
            {({ getFieldValue }) =>
              editTarget?.id === currentUser?.id && getFieldValue('role') !== 'admin' ? (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 14 }}
                  message="Khi tự chuyển về Người dùng thường, bạn sẽ không còn quyền truy cập trang Quản lý tài khoản cho đến khi được Admin khác cấp lại."
                />
              ) : null
            }
          </Form.Item>
          <Form.Item
            name="newPassword"
            label="Đặt lại mật khẩu mới (để trống nếu không đổi)"
            rules={[{ min: 6, message: 'Mật khẩu tối thiểu 6 ký tự' }]}
          >
            <Input.Password placeholder="Nhập mật khẩu mới nếu muốn đặt lại" />
          </Form.Item>
          <Flex justify="end" gap={8}>
            <Button onClick={() => setEditTarget(null)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={savingEdit}>
              Lưu thay đổi
            </Button>
          </Flex>
        </Form>
      </Modal>

      {/* Modal: Create / Edit Temporary Account */}
      <Modal
        open={tempModalMode !== null}
        title={
          tempModalMode === 'edit'
            ? `Cấu hình tài khoản tạm: ${editingTempTarget?.username || ''}`
            : 'Tạo tài khoản tạm thời với phiên đăng nhập'
        }
        onCancel={() => {
          setTempModalMode(null);
          setEditingTempTarget(null);
        }}
        footer={null}
        destroyOnHidden
        width={560}
        style={{ maxWidth: 'calc(100vw - 24px)' }}
      >
        <Form
          form={tempForm}
          layout="vertical"
          onFinish={(v) => void handleSaveTempAccount(v)}
        >
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item
                name="username"
                label="Tên đăng nhập tạm"
                rules={[{ required: true, message: 'Vui lòng nhập tên đăng nhập' }]}
              >
                <Input
                  disabled={tempModalMode === 'edit'}
                  addonAfter={
                    tempModalMode === 'create' ? (
                      <Button
                        type="link"
                        size="small"
                        style={{ padding: 0, height: 'auto' }}
                        onClick={() => tempForm.setFieldValue('username', generateRandomCode('temp'))}
                      >
                        Ngẫu nhiên
                      </Button>
                    ) : undefined
                  }
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="displayName" label="Tên hiển thị">
                <Input placeholder="Ví dụ: Khách mời hội đồng 01" maxLength={80} />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col xs={24} sm={12}>
              {tempModalMode === 'create' ? (
                <Form.Item
                  name="password"
                  label="Mật khẩu tạm thời"
                  rules={[
                    { required: true, message: 'Vui lòng nhập mật khẩu' },
                    { min: 6, message: 'Tối thiểu 6 ký tự' },
                  ]}
                >
                  <Input
                    addonAfter={
                      <Button
                        type="link"
                        size="small"
                        style={{ padding: 0, height: 'auto' }}
                        onClick={() => tempForm.setFieldValue('password', generateRandomPassword())}
                      >
                        Tạo mã
                      </Button>
                    }
                  />
                </Form.Item>
              ) : (
                <Form.Item
                  name="newPassword"
                  label="Đổi mật khẩu (tùy chọn)"
                  rules={[{ min: 6, message: 'Tối thiểu 6 ký tự' }]}
                >
                  <Input.Password placeholder="Để trống nếu giữ nguyên" />
                </Form.Item>
              )}
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="role" label="Vai trò">
                <Select
                  options={[
                    { label: 'Người dùng thường', value: 'normal' },
                    { label: 'Quản trị viên (Admin)', value: 'admin' },
                  ]}
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="groupSelection" label="Nhóm tài khoản tạm thời">
                <Select
                  onChange={(val) => {
                    const matched = tempGroups.find((g) => g.id === val);
                    if (matched) {
                      tempForm.setFieldsValue({
                        activationAt: matched.activationAt ? toGmt7Dayjs(matched.activationAt) : null,
                        expiresAt: toGmt7Dayjs(matched.expiresAt),
                      });
                    }
                  }}
                  options={[
                    { label: 'Không thuộc nhóm', value: 'none' },
                    { label: '+ Tạo nhóm mới với tên riêng...', value: 'new' },
                    ...tempGroups.map((g) => ({
                      label: `Nhóm: ${g.name}`,
                      value: g.id,
                    })),
                  ]}
                />
              </Form.Item>
            </Col>
            <Form.Item
              noStyle
              shouldUpdate={(prev, cur) => prev.groupSelection !== cur.groupSelection}
            >
              {({ getFieldValue }) =>
                getFieldValue('groupSelection') === 'new' ? (
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="newGroupName"
                      label="Tên nhóm mới"
                      rules={[{ required: true, message: 'Vui lòng nhập tên nhóm mới' }]}
                    >
                      <Input placeholder="Ví dụ: Hội đồng bảo vệ ĐATN" maxLength={100} />
                    </Form.Item>
                  </Col>
                ) : null
              }
            </Form.Item>
          </Row>

          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) => prev.groupSelection !== cur.groupSelection}
          >
            {({ getFieldValue }) => {
              const sel = getFieldValue('groupSelection');
              const isInExistingGroup = Boolean(sel && sel !== 'none' && sel !== 'new');
              return (
                <>
                  {isInExistingGroup && (
                    <Alert
                      type="info"
                      showIcon
                      style={{ marginBottom: 12 }}
                      message="Thời gian kích hoạt và kết thúc sẽ đồng bộ tự động theo nhóm đã chọn."
                    />
                  )}
                  <Row gutter={12}>
                    <Col xs={24} sm={12}>
                      <Form.Item
                        name="activationAt"
                        label="Ngày giờ kích hoạt (tùy chọn)"
                        extra="Để trống để có thể kích hoạt bất kỳ lúc nào trước ngày hết hạn."
                      >
                        <DatePicker
                          showTime
                          allowClear
                          disabled={isInExistingGroup}
                          format="DD/MM/YYYY HH:mm"
                          placeholder="Để trống = kích hoạt bất kỳ lúc nào"
                          style={{ width: '100%' }}
                        />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={12}>
                      <Form.Item
                        name="expiresAt"
                        label="Ngày giờ hết hạn"
                        rules={[{ required: true, message: 'Vui lòng chọn ngày hết hạn' }]}
                        extra={
                          !isInExistingGroup && (
                            <Space size={6} style={{ marginTop: 4 }} wrap>
                              <Button
                                size="small"
                                type="link"
                                style={{ padding: 0, height: 'auto' }}
                                onClick={() =>
                                  tempForm.setFieldValue('expiresAt', nowGmt7().add(1, 'hour'))
                                }
                              >
                                +1 giờ
                              </Button>
                              <Button
                                size="small"
                                type="link"
                                style={{ padding: 0, height: 'auto' }}
                                onClick={() =>
                                  tempForm.setFieldValue('expiresAt', nowGmt7().add(24, 'hour'))
                                }
                              >
                                +24 giờ
                              </Button>
                              <Button
                                size="small"
                                type="link"
                                style={{ padding: 0, height: 'auto' }}
                                onClick={() =>
                                  tempForm.setFieldValue('expiresAt', nowGmt7().add(7, 'day'))
                                }
                              >
                                +7 ngày
                              </Button>
                            </Space>
                          )
                        }
                      >
                        <DatePicker
                          showTime
                          disabled={isInExistingGroup}
                          format="DD/MM/YYYY HH:mm"
                          placeholder="Chọn thời điểm hết hạn"
                          style={{ width: '100%' }}
                        />
                      </Form.Item>
                    </Col>
                  </Row>
                </>
              );
            }}
          </Form.Item>

          <Form.Item
            name="advancedSecurity"
            valuePropName="checked"
            style={{ marginBottom: 8 }}
          >
            <Checkbox>Mở bảo mật nâng cao cho tài khoản</Checkbox>
          </Form.Item>

          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) => prev.advancedSecurity !== cur.advancedSecurity}
          >
            {({ getFieldValue }) =>
              getFieldValue('advancedSecurity') ? (
                <>
                  <Row gutter={12}>
                    <Col xs={12}>
                      <Form.Item
                        name="maxSessions"
                        label="Số phiên đồng thời tối đa"
                        initialValue={1}
                        rules={[{ required: true, message: 'Nhập số phiên tối đa' }]}
                      >
                        <InputNumber min={1} max={50} style={{ width: '100%' }} />
                      </Form.Item>
                    </Col>
                    <Col xs={12}>
                      <Form.Item
                        name="sessionTtlMinutes"
                        label="Thời lượng mỗi phiên (phút)"
                        initialValue={480}
                        rules={[{ required: true, message: 'Nhập thời lượng phiên' }]}
                      >
                        <InputNumber min={5} max={43200} style={{ width: '100%' }} />
                      </Form.Item>
                    </Col>
                  </Row>

                  {tempModalMode === 'create' && (
                    <Form.Item
                      name="preCreateSession"
                      label="Tạo sẵn phiên truy cập ngay nếu hợp lệ"
                      valuePropName="checked"
                      initialValue={false}
                    >
                      <Switch />
                    </Form.Item>
                  )}
                </>
              ) : (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 14 }}
                  message="Không giới hạn phiên — người dùng có thể đăng nhập và sử dụng ứng dụng tùy muốn cho đến thời điểm hết hạn."
                />
              )
            }
          </Form.Item>

          <Form.Item name="note" label="Ghi chú">
            <Input.TextArea rows={2} maxLength={500} placeholder="Ghi chú mục đích cấp tài khoản..." />
          </Form.Item>

          <Flex justify="end" gap={8}>
            <Button
              onClick={() => {
                setTempModalMode(null);
                setEditingTempTarget(null);
              }}
            >
              Hủy
            </Button>
            <Button type="primary" htmlType="submit" loading={savingTemp}>
              {tempModalMode === 'edit' ? 'Lưu cập nhật' : 'Tạo tài khoản tạm'}
            </Button>
          </Flex>
        </Form>
      </Modal>

      {/* Modal: Create / Edit Temporary Account Group */}
      <Modal
        open={groupModalMode !== null}
        title={
          groupModalMode === 'edit'
            ? `Chỉnh sửa nhóm: ${editingGroupTarget?.name || ''}`
            : 'Tạo nhóm tài khoản tạm thời'
        }
        onCancel={() => {
          setGroupModalMode(null);
          setEditingGroupTarget(null);
        }}
        footer={null}
        destroyOnHidden
        width={560}
        style={{ maxWidth: 'calc(100vw - 24px)' }}
      >
        <Form
          form={groupForm}
          layout="vertical"
          onFinish={(v) => void handleSaveTempGroup(v)}
        >
          {groupModalMode === 'edit' && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              message="Lưu ý khi chỉnh sửa nhóm"
              description="Thay đổi thời gian kích hoạt / kết thúc sẽ đồng bộ cho toàn bộ thành viên giữ lại. Nếu bỏ chọn (gỡ) thành viên khỏi nhóm khi lưu, tài khoản thành viên đó cũng sẽ bị xóa vĩnh viễn."
            />
          )}

          <Form.Item
            name="name"
            label="Tên nhóm tài khoản tạm thời"
            rules={[
              { required: true, message: 'Vui lòng nhập tên nhóm' },
              { min: 2, message: 'Tên nhóm ít nhất 2 ký tự' },
            ]}
          >
            <Input placeholder="Ví dụ: Lớp K64 - Ca thi sáng" maxLength={100} />
          </Form.Item>

          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item
                name="activationAt"
                label="Ngày giờ kích hoạt nhóm (tùy chọn)"
                extra="Để trống để kích hoạt bất kỳ lúc nào trước hạn."
              >
                <DatePicker
                  showTime
                  allowClear
                  format="DD/MM/YYYY HH:mm"
                  placeholder="Để trống = kích hoạt bất kỳ lúc nào"
                  style={{ width: '100%' }}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item
                name="expiresAt"
                label="Ngày giờ kết thúc / hết hạn nhóm"
                rules={[{ required: true, message: 'Vui lòng chọn ngày hết hạn' }]}
              >
                <DatePicker
                  showTime
                  format="DD/MM/YYYY HH:mm"
                  placeholder="Chọn thời điểm kết thúc"
                  style={{ width: '100%' }}
                />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            name="memberUserIds"
            label="Tài khoản tạm thời thuộc nhóm"
            extra={
              groupModalMode === 'edit'
                ? 'Thành viên giữ lại sẽ đồng bộ lịch mới; thành viên bị bỏ chọn khỏi nhóm khi chỉnh sửa sẽ bị xóa vĩnh viễn.'
                : 'Các tài khoản được chọn sẽ tự động đồng bộ thời gian kích hoạt và hết hạn của nhóm.'
            }
          >
            <Select
              mode="multiple"
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Chọn tài khoản tạm thời để đưa vào nhóm..."
              options={tempAccounts.map((t) => ({
                label: `${t.displayName || t.username} (${t.username})${
                  t.groupName && t.groupId !== editingGroupTarget?.id
                    ? ` — Hiện ở nhóm: ${t.groupName}`
                    : ''
                }`,
                value: t.userId,
              }))}
            />
          </Form.Item>

          <Form.Item name="note" label="Ghi chú nhóm">
            <Input.TextArea rows={2} maxLength={500} placeholder="Ghi chú..." />
          </Form.Item>

          <Flex justify="end" gap={8}>
            <Button
              onClick={() => {
                setGroupModalMode(null);
                setEditingGroupTarget(null);
              }}
            >
              Hủy
            </Button>
            <Button type="primary" htmlType="submit" loading={savingGroup}>
              {groupModalMode === 'edit' ? 'Lưu & đồng bộ nhóm' : 'Tạo nhóm'}
            </Button>
          </Flex>
        </Form>
      </Modal>

      {/* Modal: Bulk Create Temporary Accounts */}
      <Modal
        open={bulkTempOpen}
        title="Tạo nhiều tài khoản tạm thời (Bulk Create)"
        onCancel={() => setBulkTempOpen(false)}
        footer={null}
        destroyOnHidden
        width={620}
        style={{ maxWidth: 'calc(100vw - 24px)' }}
      >
        <Form
          form={bulkTempForm}
          layout="vertical"
          onFinish={(v) => void handleBulkCreateTemp(v)}
        >
          <Form.Item name="inputMode" label="Cách tạo danh sách">
            <Radio.Group optionType="button" buttonStyle="solid">
              <Radio.Button value="auto">Tự động theo số lượng</Radio.Button>
              <Radio.Button value="list">Dán danh sách từng dòng</Radio.Button>
            </Radio.Group>
          </Form.Item>

          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) => prev.inputMode !== cur.inputMode}
          >
            {({ getFieldValue }) =>
              getFieldValue('inputMode') === 'auto' ? (
                <Row gutter={12}>
                  <Col xs={12} sm={6}>
                    <Form.Item
                      name="prefix"
                      label="Tiền tố username"
                      rules={[{ required: true, message: 'Nhập tiền tố' }]}
                    >
                      <Input placeholder="temp-user" />
                    </Form.Item>
                  </Col>
                  <Col xs={12} sm={6}>
                    <Form.Item name="displayPrefix" label="Tiền tố tên">
                      <Input placeholder="Thí sinh" />
                    </Form.Item>
                  </Col>
                  <Col xs={12} sm={6}>
                    <Form.Item
                      name="count"
                      label="Số lượng"
                      rules={[{ required: true, message: 'Nhập số lượng' }]}
                    >
                      <InputNumber min={1} max={100} style={{ width: '100%' }} />
                    </Form.Item>
                  </Col>
                  <Col xs={12} sm={6}>
                    <Form.Item
                      name="startNumber"
                      label="Bắt đầu từ số"
                      rules={[{ required: true, message: 'Nhập số bắt đầu' }]}
                    >
                      <InputNumber min={1} max={9999} style={{ width: '100%' }} />
                    </Form.Item>
                  </Col>
                </Row>
              ) : (
                <Form.Item
                  name="rawLines"
                  label="Danh sách tài khoản (mỗi dòng 1 người)"
                  extra="Định dạng mỗi dòng: ten_dang_nhap, Tên hiển thị, mật_khẩu (có thể chỉ nhập tên đăng nhập; mật khẩu để trống sẽ tự sinh ngẫu nhiên)."
                  rules={[{ required: true, message: 'Vui lòng nhập danh sách' }]}
                >
                  <Input.TextArea
                    rows={5}
                    placeholder={'sv01, Nguyễn Văn A, MatKhau01\nsv02, Trần Thị B\nsv03'}
                  />
                </Form.Item>
              )
            }
          </Form.Item>

          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item
                name="sharedPassword"
                label="Mật khẩu dùng chung (để trống = tự sinh ngẫu nhiên riêng)"
              >
                <Input.Password placeholder="Ít nhất 6 ký tự hoặc để trống" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="role" label="Vai trò cho toàn bộ danh sách">
                <Select
                  options={[
                    { label: 'Người dùng thường', value: 'normal' },
                    { label: 'Quản trị viên (Admin)', value: 'admin' },
                  ]}
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="groupSelection" label="Gán vào nhóm tài khoản tạm thời">
                <Select
                  onChange={(val) => {
                    const matched = tempGroups.find((g) => g.id === val);
                    if (matched) {
                      bulkTempForm.setFieldsValue({
                        activationAt: matched.activationAt ? toGmt7Dayjs(matched.activationAt) : null,
                        expiresAt: toGmt7Dayjs(matched.expiresAt),
                      });
                    }
                  }}
                  options={[
                    { label: 'Không thuộc nhóm', value: 'none' },
                    { label: '+ Tạo nhóm mới cùng đợt tạo này...', value: 'new' },
                    ...tempGroups.map((g) => ({
                      label: `Nhóm: ${g.name}`,
                      value: g.id,
                    })),
                  ]}
                />
              </Form.Item>
            </Col>
            <Form.Item
              noStyle
              shouldUpdate={(prev, cur) => prev.groupSelection !== cur.groupSelection}
            >
              {({ getFieldValue }) =>
                getFieldValue('groupSelection') === 'new' ? (
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="newGroupName"
                      label="Tên nhóm mới"
                      rules={[{ required: true, message: 'Vui lòng nhập tên nhóm mới' }]}
                    >
                      <Input placeholder="Ví dụ: Đợt thực tập K65" maxLength={100} />
                    </Form.Item>
                  </Col>
                ) : null
              }
            </Form.Item>
          </Row>

          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) => prev.groupSelection !== cur.groupSelection}
          >
            {({ getFieldValue }) => {
              const sel = getFieldValue('groupSelection');
              const isExistingGrp = Boolean(sel && sel !== 'none' && sel !== 'new');
              return (
                <Row gutter={12}>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="activationAt"
                      label="Ngày giờ kích hoạt (tùy chọn)"
                      extra="Để trống để kích hoạt bất kỳ lúc nào trước hạn."
                    >
                      <DatePicker
                        showTime
                        allowClear
                        disabled={isExistingGrp}
                        format="DD/MM/YYYY HH:mm"
                        placeholder="Để trống = kích hoạt bất kỳ lúc nào"
                        style={{ width: '100%' }}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="expiresAt"
                      label="Ngày giờ hết hạn"
                      rules={[{ required: true, message: 'Vui lòng chọn ngày hết hạn' }]}
                    >
                      <DatePicker
                        showTime
                        disabled={isExistingGrp}
                        format="DD/MM/YYYY HH:mm"
                        placeholder="Chọn thời điểm hết hạn"
                        style={{ width: '100%' }}
                      />
                    </Form.Item>
                  </Col>
                </Row>
              );
            }}
          </Form.Item>

          <Form.Item
            name="advancedSecurity"
            valuePropName="checked"
            style={{ marginBottom: 8 }}
          >
            <Checkbox>Mở bảo mật nâng cao cho tài khoản</Checkbox>
          </Form.Item>

          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) => prev.advancedSecurity !== cur.advancedSecurity}
          >
            {({ getFieldValue }) =>
              getFieldValue('advancedSecurity') ? (
                <Row gutter={12}>
                  <Col xs={12} sm={8}>
                    <Form.Item name="maxSessions" label="Số phiên đồng thời tối đa">
                      <InputNumber min={1} max={50} style={{ width: '100%' }} />
                    </Form.Item>
                  </Col>
                  <Col xs={12} sm={8}>
                    <Form.Item name="sessionTtlMinutes" label="Thời lượng phiên (phút)">
                      <InputNumber min={5} max={43200} style={{ width: '100%' }} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={8}>
                    <Form.Item
                      name="preCreateSession"
                      label="Tạo sẵn phiên ngay"
                      valuePropName="checked"
                    >
                      <Switch />
                    </Form.Item>
                  </Col>
                </Row>
              ) : null
            }
          </Form.Item>

          <Form.Item name="note" label="Ghi chú chung">
            <Input.TextArea rows={2} maxLength={500} placeholder="Ghi chú cho đợt tạo..." />
          </Form.Item>

          <Flex justify="end" gap={8}>
            <Button onClick={() => setBulkTempOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={savingBulkTemp}>
              Tạo hàng loạt
            </Button>
          </Flex>
        </Form>
      </Modal>

      {/* Modal: Bulk Create Regular Accounts */}
      <Modal
        open={bulkRegularOpen}
        title="Tạo nhiều tài khoản (Bulk Create)"
        onCancel={() => setBulkRegularOpen(false)}
        footer={null}
        destroyOnHidden
        width={580}
        style={{ maxWidth: 'calc(100vw - 24px)' }}
      >
        <Form
          form={bulkRegularForm}
          layout="vertical"
          onFinish={(v) => void handleBulkCreateRegular(v)}
        >
          <Form.Item name="inputMode" label="Cách tạo danh sách">
            <Radio.Group optionType="button" buttonStyle="solid">
              <Radio.Button value="auto">Tự động theo số lượng</Radio.Button>
              <Radio.Button value="list">Dán danh sách từng dòng</Radio.Button>
            </Radio.Group>
          </Form.Item>

          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) => prev.inputMode !== cur.inputMode}
          >
            {({ getFieldValue }) =>
              getFieldValue('inputMode') === 'auto' ? (
                <Row gutter={12}>
                  <Col xs={12} sm={6}>
                    <Form.Item
                      name="prefix"
                      label="Tiền tố ĐN"
                      rules={[{ required: true, message: 'Nhập tiền tố' }]}
                    >
                      <Input placeholder="sv" />
                    </Form.Item>
                  </Col>
                  <Col xs={12} sm={6}>
                    <Form.Item name="displayPrefix" label="Tiền tố tên">
                      <Input placeholder="Sinh viên" />
                    </Form.Item>
                  </Col>
                  <Col xs={12} sm={6}>
                    <Form.Item
                      name="count"
                      label="Số lượng"
                      rules={[{ required: true, message: 'Nhập số lượng' }]}
                    >
                      <InputNumber min={1} max={100} style={{ width: '100%' }} />
                    </Form.Item>
                  </Col>
                  <Col xs={12} sm={6}>
                    <Form.Item
                      name="startNumber"
                      label="Bắt đầu từ số"
                      rules={[{ required: true, message: 'Nhập số bắt đầu' }]}
                    >
                      <InputNumber min={1} max={9999} style={{ width: '100%' }} />
                    </Form.Item>
                  </Col>
                </Row>
              ) : (
                <Form.Item
                  name="rawLines"
                  label="Danh sách tài khoản (mỗi dòng 1 người)"
                  extra="Định dạng mỗi dòng: email_hoặc_sđt_hoặc_username, Tên hiển thị, mật_khẩu"
                  rules={[{ required: true, message: 'Vui lòng nhập danh sách' }]}
                >
                  <Input.TextArea
                    rows={5}
                    placeholder={'sv01@gmail.com, Nguyễn Văn A, MatKhau01\n0912345678, Trần Thị B'}
                  />
                </Form.Item>
              )
            }
          </Form.Item>

          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item
                name="sharedPassword"
                label="Mật khẩu dùng chung (để trống = tự sinh ngẫu nhiên riêng)"
              >
                <Input.Password placeholder="Ít nhất 6 ký tự hoặc để trống" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="role" label="Vai trò">
                <Select
                  options={[
                    { label: 'Người dùng thường', value: 'normal' },
                    { label: 'Quản trị viên (Admin)', value: 'admin' },
                  ]}
                />
              </Form.Item>
            </Col>
          </Row>

          <Flex justify="end" gap={8}>
            <Button onClick={() => setBulkRegularOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={savingBulkRegular}>
              Tạo nhiều tài khoản
            </Button>
          </Flex>
        </Form>
      </Modal>

      {/* Modal: Bulk Create Result Credentials & Export */}
      <Modal
        open={Boolean(bulkResult)}
        title={bulkResult?.title || 'Kết quả tạo nhiều tài khoản'}
        onCancel={() => setBulkResult(null)}
        footer={[
          ...(bulkResultDocxItems && bulkResultDocxItems.length > 0
            ? [
                <Button
                  key="docx"
                  icon={<FileWordOutlined />}
                  loading={exportingDocx}
                  onClick={() =>
                    void handleExportTempDocx(
                      bulkResultDocxItems,
                      'tai-khoan-tam-thoi-vua-tao'
                    )
                  }
                >
                  Xuất DOCX
                </Button>,
              ]
            : []),
          <Button
            key="csv"
            icon={<DownloadOutlined />}
            onClick={handleDownloadBulkCsv}
          >
            Tải CSV (Excel)
          </Button>,
          <Button
            key="copy"
            icon={<CopyOutlined />}
            onClick={() => {
              if (!bulkResult) return;
              const txt = bulkResult.items
                .map(
                  (i) =>
                    `${i.username}\t${i.displayName}\t${i.password}${
                      i.linkPath ? `\t${window.location.origin}${i.linkPath}` : ''
                    }`
                )
                .join('\n');
              void handleCopyText(txt, 'danh sách tài khoản');
            }}
          >
            Sao chép tất cả
          </Button>,
          <Button key="close" type="primary" onClick={() => setBulkResult(null)}>
            Đóng
          </Button>,
        ]}
        width={760}
        style={{ maxWidth: 'calc(100vw - 24px)' }}
      >
        {bulkResult && (
          <Flex vertical gap={12}>
            <Alert type="success" showIcon message={bulkResult.subtitle} />

            {bulkResult.failed.length > 0 && (
              <Alert
                type="warning"
                showIcon
                message={`Có ${bulkResult.failed.length} mục không thể tạo`}
                description={bulkResult.failed
                  .slice(0, 5)
                  .map((f) => `${f.label}: ${f.error}`)
                  .join(' | ')}
              />
            )}

            <Table
              rowKey="username"
              size="small"
              dataSource={bulkResult.items}
              scroll={{ x: 'max-content', y: 320 }}
              pagination={false}
              columns={[
                {
                  title: 'Tên đăng nhập',
                  dataIndex: 'username',
                  key: 'username',
                  render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
                },
                {
                  title: 'Tên hiển thị',
                  dataIndex: 'displayName',
                  key: 'displayName',
                },
                {
                  title: 'Mật khẩu',
                  dataIndex: 'password',
                  key: 'password',
                  render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
                },
                ...(bulkResult.items.some((i) => Boolean(i.linkPath))
                  ? [
                      {
                        title: 'Liên kết nhanh',
                        key: 'link',
                        width: 120,
                        render: (_: unknown, r: { linkPath?: string }) =>
                          r.linkPath ? (
                            <Button
                              size="small"
                              icon={<CopyOutlined />}
                              onClick={() =>
                                void handleCopyText(
                                  `${window.location.origin}${r.linkPath}`,
                                  'liên kết phiên'
                                )
                              }
                            >
                              Sao chép
                            </Button>
                          ) : null,
                      },
                    ]
                  : []),
              ]}
            />
          </Flex>
        )}
      </Modal>

      {/* Modal: Newly Created Temporary Account Credentials & Session Link */}
      <Modal
        open={Boolean(createdCredentials)}
        title="Thông tin tài khoản tạm thời vừa tạo"
        onCancel={() => setCreatedCredentials(null)}
        footer={[
          <Button key="close" type="primary" onClick={() => setCreatedCredentials(null)}>
            Đã lưu
          </Button>,
        ]}
        width={520}
        style={{ maxWidth: 'calc(100vw - 24px)' }}
      >
        {createdCredentials && (
          <Flex vertical gap={12}>
            <Alert
              type="success"
              showIcon
              message="Tài khoản tạm thời đã được khởi tạo"
              description={
                createdCredentials.activationAt
                  ? `Có thể kích hoạt từ ${formatDateTime(createdCredentials.activationAt)} đến ${formatDateTime(createdCredentials.expiresAt)}.`
                  : `Có thể kích hoạt bất kỳ lúc nào trước ${formatDateTime(createdCredentials.expiresAt)}.`
              }
            />

            <Card size="small">
              <Flex vertical gap={8}>
                <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
                  <span>
                    <strong>Tên đăng nhập:</strong>{' '}
                    <Typography.Text code>{createdCredentials.username}</Typography.Text>
                  </span>
                  <Button
                    size="small"
                    icon={<CopyOutlined />}
                    onClick={() =>
                      void handleCopyText(createdCredentials.username, 'tên đăng nhập')
                    }
                  >
                    Sao chép
                  </Button>
                </Flex>

                <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
                  <span>
                    <strong>Mật khẩu:</strong>{' '}
                    <Typography.Text code>{createdCredentials.password}</Typography.Text>
                  </span>
                  <Button
                    size="small"
                    icon={<CopyOutlined />}
                    onClick={() => void handleCopyText(createdCredentials.password, 'mật khẩu')}
                  >
                    Sao chép
                  </Button>
                </Flex>

                <Divider style={{ margin: '4px 0' }} />

                <div>
                  <div style={{ marginBottom: 4 }}>
                    <strong>Liên kết kích hoạt phiên nhanh:</strong>
                  </div>
                  <Space.Compact style={{ width: '100%' }}>
                    <Input
                      readOnly
                      value={`${window.location.origin}${createdCredentials.accessTokenLinkPath}`}
                    />
                    <Button
                      icon={<CopyOutlined />}
                      onClick={() =>
                        void handleCopyText(
                          `${window.location.origin}${createdCredentials.accessTokenLinkPath}`,
                          'liên kết phiên'
                        )
                      }
                    >
                      Sao chép
                    </Button>
                  </Space.Compact>
                </div>
              </Flex>
            </Card>
          </Flex>
        )}
      </Modal>

      {/* Drawer: Account Sessions Management */}
      <Drawer
        open={Boolean(sessionsTarget)}
        title={`Quản lý phiên: ${sessionsTarget?.fullName || sessionsTarget?.username || ''}`}
        onClose={() => setSessionsTarget(null)}
        width={isMobile ? '100%' : 560}
        styles={{ body: { padding: isMobile ? 12 : 24 } }}
        extra={
          sessionsTarget && (
            <Space size={8} wrap>
              {sessionsTarget.isTemporary && (
                <Button
                  size="small"
                  type="primary"
                  icon={<PlusOutlined />}
                  loading={sessionBusyId === 'create'}
                  disabled={
                    sessionsTarget.tempStatus === 'expired' ||
                    sessionsTarget.tempStatus === 'revoked' ||
                    sessionsTarget.tempStatus === 'pending_activation'
                  }
                  onClick={() => void handleIssueTempSession(sessionsTarget.userId, true)}
                >
                  Tạo phiên mới
                </Button>
              )}
              <Popconfirm
                title="Thu hồi toàn bộ phiên đang hoạt động của tài khoản này?"
                okText="Thu hồi hết"
                cancelText="Hủy"
                onConfirm={() => void handleRevokeAllSessions(sessionsTarget.userId)}
              >
                <Button size="small" danger loading={sessionBusyId === 'all'}>
                  Thu hồi tất cả
                </Button>
              </Popconfirm>
            </Space>
          )
        }
      >
        {sessionsTarget?.isTemporary && (
          <Alert
            style={{ marginBottom: 12 }}
            type="info"
            showIcon
            message="Phiên của tài khoản tạm thời"
            description="Bạn có thể tạo sẵn phiên hoặc sao chép liên kết phiên truy cập nhanh, và thu hồi từng phiên bất kỳ lúc nào."
            action={
              <Button
                size="small"
                icon={<LinkOutlined />}
                loading={sessionBusyId === 'create'}
                onClick={() => void handleIssueTempSession(sessionsTarget.userId, false)}
              >
                Sao chép link
              </Button>
            }
          />
        )}

        <Table<SessionItem>
          rowKey="id"
          loading={sessionsLoading}
          dataSource={sessionsList}
          size="small"
          scroll={{ x: 'max-content' }}
          pagination={{ pageSize: 8 }}
          locale={{
            emptyText: <Empty description="Chưa có phiên đăng nhập nào." />,
          }}
          columns={[
            {
              title: 'Trạng thái',
              dataIndex: 'status',
              key: 'status',
              width: 110,
              render: (st: SessionItem['status']) =>
                st === 'active' ? (
                  <Tag color="green">Đang mở</Tag>
                ) : st === 'revoked' ? (
                  <Tag color="red">Đã thu hồi</Tag>
                ) : (
                  <Tag>Hết hạn</Tag>
                ),
            },
            {
              title: 'Nguồn',
              dataIndex: 'provider',
              key: 'provider',
              width: 100,
              render: (p: string) => <Tag>{p || 'password'}</Tag>,
            },
            {
              title: 'Thời gian',
              key: 'time',
              render: (_, s) => (
                <div style={{ fontSize: 12 }}>
                  <div>Tạo: {formatDateTime(s.createdAt)}</div>
                  <div>Hạn: {formatDateTime(s.expiresAt)}</div>
                  {s.revokedAt && (
                    <div style={{ color: token.colorError }}>
                      Thu hồi: {formatDateTime(s.revokedAt)}
                    </div>
                  )}
                </div>
              ),
            },
            {
              title: '',
              key: 'act',
              width: 90,
              render: (_, s) =>
                s.status === 'active' ? (
                  <Button
                    size="small"
                    danger
                    loading={sessionBusyId === s.id}
                    onClick={() => void handleRevokeSession(s.id)}
                  >
                    Thu hồi
                  </Button>
                ) : null,
            },
          ]}
        />
      </Drawer>

      {/* Modal: Quick Access QR Code & Copy Link (with Carousel for multiple selected accounts) */}
      <Modal
        open={quickAccessItems.length > 0}
        title={
          <Space size={8}>
            <QrcodeOutlined />
            <span>
              QR & Liên kết truy cập nhanh
              {quickAccessItems.length > 1
                ? ` (${quickAccessSlide + 1}/${quickAccessItems.length})`
                : ''}
            </span>
          </Space>
        }
        onCancel={() => {
          setQuickAccessItems([]);
          setQuickAccessSlide(0);
        }}
        width={520}
        style={{ maxWidth: 'calc(100vw - 24px)' }}
        footer={
          quickAccessItems.length > 1
            ? [
                <Button
                  key="docx"
                  icon={<FileWordOutlined />}
                  loading={exportingDocx}
                  onClick={() => void handleExportTempDocx(quickAccessItems)}
                >
                  Xuất DOCX
                </Button>,
                <Button
                  key="copyAll"
                  icon={<CopyOutlined />}
                  onClick={() => {
                    const txt = quickAccessItems
                      .map(
                        (item) =>
                          `${item.displayName || item.username} (${item.username}): ${window.location.origin}${item.accessTokenLinkPath || ''}`
                      )
                      .join('\n');
                    void handleCopyText(txt, 'tất cả liên kết');
                  }}
                >
                  Sao chép tất cả
                </Button>,
                <Button
                  key="close"
                  type="primary"
                  onClick={() => {
                    setQuickAccessItems([]);
                    setQuickAccessSlide(0);
                  }}
                >
                  Đóng
                </Button>,
              ]
            : [
                <Button
                  key="close"
                  type="primary"
                  onClick={() => {
                    setQuickAccessItems([]);
                    setQuickAccessSlide(0);
                  }}
                >
                  Đóng
                </Button>,
              ]
        }
      >
        {quickAccessItems.length === 1 &&
          (() => {
            const item = quickAccessItems[0];
            const fullUrl = `${window.location.origin}${item.accessTokenLinkPath || ''}`;
            return (
              <Flex vertical gap={12} align="center">
                <div style={{ textAlign: 'center' }}>
                  <Space size={6} wrap style={{ justifyContent: 'center' }}>
                    <Typography.Text strong style={{ fontSize: 15 }}>
                      {item.displayName || item.username}
                    </Typography.Text>
                    <Typography.Text code>{item.username}</Typography.Text>
                    {renderTempStatusTag(item.status)}
                  </Space>
                  <div style={{ fontSize: 12, color: token.colorTextSecondary, marginTop: 4 }}>
                    {item.activationAt
                      ? `Kích hoạt: ${formatDateTime(item.activationAt)} · `
                      : 'Kích hoạt bất kỳ lúc nào · '}
                    Hết hạn: {formatDateTime(item.expiresAt)}
                  </div>
                </div>

                {item.status === 'pending_activation' && (
                  <Alert
                    style={{ width: '100%' }}
                    type="info"
                    showIcon
                    message={`Tài khoản sẽ mở khóa từ ${formatDateTime(item.activationAt)} (GMT+7).`}
                  />
                )}

                <div
                  style={{
                    background: '#ffffff',
                    padding: 14,
                    borderRadius: 12,
                    border: `1px solid ${token.colorBorderSecondary}`,
                    display: 'inline-flex',
                  }}
                >
                  <QRCode value={fullUrl} size={200} bordered={false} />
                </div>

                <div style={{ width: '100%' }}>
                  <div style={{ marginBottom: 4, fontSize: 13 }}>
                    <strong>Liên kết truy cập nhanh:</strong>
                  </div>
                  <Space.Compact style={{ width: '100%' }}>
                    <Input readOnly value={fullUrl} />
                    <Button
                      type="primary"
                      icon={<CopyOutlined />}
                      onClick={() => void handleCopyText(fullUrl, 'liên kết truy cập nhanh')}
                    >
                      Sao chép liên kết
                    </Button>
                  </Space.Compact>
                </div>
              </Flex>
            );
          })()}

        {quickAccessItems.length > 1 && (
          <Flex vertical gap={12}>
            <Flex justify="space-between" align="center" gap={8}>
              <Button
                size="small"
                icon={<LeftOutlined />}
                onClick={() => quickCarouselRef.current?.prev()}
              >
                Trước
              </Button>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                Tài khoản {quickAccessSlide + 1} / {quickAccessItems.length}
              </Typography.Text>
              <Button
                size="small"
                icon={<RightOutlined />}
                iconPlacement="end"
                onClick={() => quickCarouselRef.current?.next()}
              >
                Tiếp
              </Button>
            </Flex>

            <Carousel
              ref={quickCarouselRef}
              dots={false}
              afterChange={(idx) => setQuickAccessSlide(idx)}
            >
              {quickAccessItems.map((item) => {
                const fullUrl = `${window.location.origin}${item.accessTokenLinkPath || ''}`;
                return (
                  <div key={item.userId}>
                    <Flex
                      vertical
                      gap={12}
                      align="center"
                      style={{ padding: '4px 4px 8px 4px' }}
                    >
                      <div style={{ textAlign: 'center' }}>
                        <Space size={6} wrap style={{ justifyContent: 'center' }}>
                          <Typography.Text strong style={{ fontSize: 15 }}>
                            {item.displayName || item.username}
                          </Typography.Text>
                          <Typography.Text code>{item.username}</Typography.Text>
                          {item.groupName && (
                            <Tag color="purple" icon={<FolderOutlined />}>
                              {item.groupName}
                            </Tag>
                          )}
                          {renderTempStatusTag(item.status)}
                        </Space>
                        <div
                          style={{
                            fontSize: 12,
                            color: token.colorTextSecondary,
                            marginTop: 4,
                          }}
                        >
                          {item.activationAt
                            ? `Kích hoạt: ${formatDateTime(item.activationAt)} · `
                            : 'Kích hoạt bất kỳ lúc nào · '}
                          Hết hạn: {formatDateTime(item.expiresAt)}
                        </div>
                      </div>

                      <div
                        style={{
                          background: '#ffffff',
                          padding: 14,
                          borderRadius: 12,
                          border: `1px solid ${token.colorBorderSecondary}`,
                          display: 'inline-flex',
                        }}
                      >
                        <QRCode value={fullUrl} size={196} bordered={false} />
                      </div>

                      <div style={{ width: '100%' }}>
                        <Space.Compact style={{ width: '100%' }}>
                          <Input readOnly value={fullUrl} />
                          <Button
                            type="primary"
                            icon={<CopyOutlined />}
                            onClick={() =>
                              void handleCopyText(fullUrl, `liên kết của ${item.username}`)
                            }
                          >
                            Sao chép liên kết
                          </Button>
                        </Space.Compact>
                      </div>
                    </Flex>
                  </div>
                );
              })}
            </Carousel>
            <Flex justify="center" gap={6} wrap="wrap">
              {quickAccessItems.map((item, idx) => (
                <Tooltip key={item.userId} title={item.displayName || item.username}>
                  <button
                    type="button"
                    aria-label={`Xem QR của ${item.username}`}
                    onClick={() => {
                      quickCarouselRef.current?.goTo(idx);
                      setQuickAccessSlide(idx);
                    }}
                    style={{
                      width: idx === quickAccessSlide ? 22 : 8,
                      height: 8,
                      borderRadius: 999,
                      border: 0,
                      padding: 0,
                      cursor: 'pointer',
                      background:
                        idx === quickAccessSlide ? token.colorPrimary : token.colorBorderSecondary,
                      transition: 'all 0.2s ease',
                    }}
                  />
                </Tooltip>
              ))}
            </Flex>
          </Flex>
        )}
      </Modal>

      {/* Modal: Bulk Assign Temporary Accounts to Group */}
      <Modal
        open={bulkAssignGroupOpen}
        title={`Gán nhóm cho ${selectedTempRecords.length} tài khoản tạm thời`}
        onCancel={() => setBulkAssignGroupOpen(false)}
        okText="Áp dụng"
        cancelText="Hủy"
        confirmLoading={bulkActionBusy}
        onOk={() => void handleBulkAssignTempGroup()}
        width={440}
        style={{ maxWidth: 'calc(100vw - 24px)' }}
      >
        <Flex vertical gap={10}>
          <Typography.Text type="secondary">
            Khi gán vào một nhóm, các tài khoản sẽ tự động đồng bộ lịch kích hoạt và hết hạn của nhóm đó.
          </Typography.Text>
          <Select
            style={{ width: '100%' }}
            value={bulkAssignGroupValue}
            onChange={(val) => setBulkAssignGroupValue(val)}
            options={[
              { label: 'Gỡ khỏi nhóm (Không thuộc nhóm)', value: 'none' },
              ...tempGroups.map((g) => ({
                label: `Nhóm: ${g.name}`,
                value: g.id,
              })),
            ]}
          />
        </Flex>
      </Modal>
    </Layout>
  );
};
