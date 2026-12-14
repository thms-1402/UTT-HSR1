import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  App as AntdApp,
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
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
import type { ColumnsType } from 'antd/es/table';
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  FilterOutlined,
  FolderOutlined,
  KeyOutlined,
  LinkOutlined,
  LockOutlined,
  LogoutOutlined,
  MailOutlined,
  MoonOutlined,
  PlusOutlined,
  ReloadOutlined,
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
  const [summary, setSummary] = useState<AccountsSummary>({
    totalAccounts: 0,
    adminCount: 0,
    normalCount: 0,
    disabledCount: 0,
    tempActiveCount: 0,
    tempPendingCount: 0,
    tempExpiredCount: 0,
    totalActiveSessions: 0,
  });

  // Filters for /accounts tab
  const [accountSearch, setAccountSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'permanent' | 'temporary'>('all');
  const [stateFilter, setStateFilter] = useState<'all' | 'enabled' | 'disabled'>('all');

  // Filters for /accounts/temp tab
  const [tempSearch, setTempSearch] = useState('');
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
      if (accJson.summary) setSummary(accJson.summary);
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
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể tạo tài khoản.');
      }
      message.success('Đã tạo tài khoản mới.');
      setCreateAccountOpen(false);
      createAccountForm.resetFields();
      await fetchAllData();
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
    setSavingEdit(true);
    try {
      const res = await fetch('/api/accounts', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: editTarget.id,
          fullName: values.fullName,
          role: values.role,
          newPassword: values.newPassword?.trim() || undefined,
        }),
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
      const editedSelf = editTarget.id === currentUser?.id;
      setEditTarget(null);
      if (editedSelf) {
        await onSelfUpdated?.();
      }
      if (!editedSelf || values.role === 'admin') {
        await fetchAllData();
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Cập nhật thất bại.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleDisable = async (acc: ManagedAccountItem) => {
    try {
      const nextDisabled = !acc.isDisabled;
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
      await fetchAllData();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Thao tác thất bại.');
    }
  };

  const handleDeleteAccount = async (userId: string) => {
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
      if (sessionsTarget?.userId === userId) {
        setSessionsTarget(null);
      }
      await fetchAllData();
    } catch (err) {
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

        setTempModalMode(null);
        setCreatedCredentials({
          ...data.credentials,
          activationAt: data.tempAccount?.activationAt ?? null,
          expiresAt: data.tempAccount?.expiresAt || toGmt7Iso(values.expiresAt),
        });
        message.success('Đã tạo tài khoản tạm thời thành công.');
        await fetchAllData();
      } else if (tempModalMode === 'edit' && editingTempTarget) {
        const res = await fetch('/api/accounts/temp', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: editingTempTarget.userId,
            displayName: values.displayName,
            role: values.role,
            groupId,
            newGroupName: newGroupName || undefined,
            activationAt: values.activationAt ? toGmt7Iso(values.activationAt) : null,
            expiresAt: toGmt7Iso(values.expiresAt),
            advancedSecurity: useAdvanced,
            maxSessions: useAdvanced ? values.maxSessions : editingTempTarget.maxSessions,
            sessionTtlMinutes: useAdvanced
              ? values.sessionTtlMinutes
              : editingTempTarget.sessionTtlMinutes,
            note: values.note || '',
            newPassword: values.newPassword?.trim() || undefined,
          }),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Không thể cập nhật tài khoản tạm thời.');
        }
        message.success('Đã cập nhật cấu hình tài khoản tạm thời.');
        setTempModalMode(null);
        setEditingTempTarget(null);
        await fetchAllData();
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

    setSavingGroup(true);
    try {
      const isEdit = groupModalMode === 'edit' && editingGroupTarget;
      const res = await fetch('/api/accounts/temp-groups', {
        method: isEdit ? 'PATCH' : 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(isEdit ? { groupId: editingGroupTarget.id } : {}),
          name: values.name,
          activationAt: values.activationAt ? toGmt7Iso(values.activationAt) : null,
          expiresAt: toGmt7Iso(values.expiresAt),
          note: values.note || '',
          memberUserIds: values.memberUserIds || [],
        }),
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
        isEdit
          ? `Đã cập nhật nhóm (${data.syncedCount ?? 0} thành viên)${
              data.deletedMemberCount
                ? ` và xóa ${data.deletedMemberCount} thành viên bị gỡ`
                : ''
            }.`
          : 'Đã tạo nhóm tài khoản tạm thời mới.'
      );
      setGroupModalMode(null);
      setEditingGroupTarget(null);
      await fetchAllData();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Thao tác nhóm thất bại.');
    } finally {
      setSavingGroup(false);
    }
  };

  const handleDeleteTempGroup = async (groupId: string) => {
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
      if (tempGroupFilter === groupId) {
        setTempGroupFilter('all');
      }
      await fetchAllData();
    } catch (err) {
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
        groupName?: string;
        activationAt?: string | null;
        expiresAt?: string;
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
      await fetchAllData();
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
        accounts?: Array<{
          username: string;
          fullName: string;
          password?: string;
        }>;
        failed?: Array<{ identifier: string; error: string }>;
      };
      if (!res.ok || !data.accounts) {
        throw new Error(data.error || 'Tạo nhiều tài khoản thất bại.');
      }

      setBulkRegularOpen(false);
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
      await fetchAllData();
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
    try {
      const nextRevoked = !rec.isRevoked;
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
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể cập nhật trạng thái.');
      }
      message.success(
        nextRevoked
          ? `Đã thu hồi tài khoản tạm thời ${rec.username}.`
          : `Đã mở lại tài khoản tạm thời ${rec.username}.`
      );
      await fetchAllData();
    } catch (err) {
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
        await Promise.all([loadUserSessions(userId), fetchAllData()]);
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Lỗi tạo phiên.');
    } finally {
      setSessionBusyId(null);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    if (!sessionsTarget) return;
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
      await Promise.all([loadUserSessions(sessionsTarget.userId), fetchAllData()]);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Thu hồi phiên thất bại.');
    } finally {
      setSessionBusyId(null);
    }
  };

  const handleRevokeAllSessions = async (userId: string) => {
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
      await Promise.all([loadUserSessions(userId), fetchAllData()]);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Thu hồi phiên thất bại.');
    } finally {
      setSessionBusyId(null);
    }
  };

  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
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
  }, [accountSearch, accounts, roleFilter, stateFilter, typeFilter]);

  const filteredTempAccounts = useMemo(() => {
    const q = tempSearch.trim().toLowerCase();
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
  }, [tempAccounts, tempGroupFilter, tempSearch, tempStatusFilter]);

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
          <Tooltip title="Sao chép liên kết truy cập phiên nhanh">
            <Button
              size="small"
              icon={<LinkOutlined />}
              disabled={rec.status === 'expired' || rec.status === 'revoked'}
              onClick={() => {
                if (rec.accessTokenLinkPath) {
                  void handleCopyText(
                    `${window.location.origin}${rec.accessTokenLinkPath}`,
                    'liên kết phiên tạm thời'
                  );
                } else {
                  void handleIssueTempSession(rec.userId, false);
                }
              }}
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

                      {isMobile ? (
                        filteredAccounts.length === 0 ? (
                          <Empty description="Không có tài khoản phù hợp." />
                        ) : (
                          <Flex vertical gap={10}>
                            {filteredAccounts.map((acc) => {
                              const isSelf = acc.id === currentUser?.id;
                              const init = (acc.fullName || acc.username || 'U')
                                .trim()
                                .charAt(0)
                                .toUpperCase();
                              return (
                                <Card key={acc.id} size="small">
                                  <Flex vertical gap={8}>
                                    <Flex justify="space-between" align="flex-start" gap={8}>
                                      <Space size={10} align="center" style={{ minWidth: 0 }}>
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

                      {isMobile ? (
                        filteredTempAccounts.length === 0 ? (
                          <Empty description="Chưa có tài khoản tạm thời nào." />
                        ) : (
                          <Flex vertical gap={10}>
                            {filteredTempAccounts.map((rec) => (
                              <Card key={rec.userId} size="small">
                                <Flex vertical gap={8}>
                                  <Flex justify="space-between" align="flex-start" gap={8}>
                                    <div style={{ minWidth: 0 }}>
                                      <Typography.Text strong>
                                        {rec.displayName || rec.username}
                                      </Typography.Text>
                                      <div style={{ fontSize: 12, color: token.colorTextSecondary }}>
                                        <Typography.Text code>{rec.username}</Typography.Text>
                                      </div>
                                    </div>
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
                                        icon={<LinkOutlined />}
                                        disabled={
                                          rec.status === 'expired' || rec.status === 'revoked'
                                        }
                                        onClick={() => {
                                          if (rec.accessTokenLinkPath) {
                                            void handleCopyText(
                                              `${window.location.origin}${rec.accessTokenLinkPath}`,
                                              'liên kết phiên'
                                            );
                                          } else {
                                            void handleIssueTempSession(rec.userId, false);
                                          }
                                        }}
                                      />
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
                            ))}
                          </Flex>
                        )
                      ) : (
                        <Table<TempAccountRecordDto>
                          rowKey="userId"
                          loading={loading}
                          dataSource={filteredTempAccounts}
                          columns={tempColumns}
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
    </Layout>
  );
};
