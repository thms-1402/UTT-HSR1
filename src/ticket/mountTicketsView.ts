import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Spin } from 'antd';
import {
  CaretLeftFilled,
  ClockCircleFilled,
  CloseCircleFilled,
  ContactsFilled,
  DeleteFilled,
  EditFilled,
  ExclamationCircleFilled,
  IdcardFilled,
  LockFilled,
  MailFilled,
  MessageFilled,
  MoonFilled,
  PlusCircleFilled,
  RightCircleFilled,
  SunFilled,
  UnlockFilled,
  WarningFilled,
} from '@ant-design/icons';
import logoColourised from '../../logo_utt/colourised.webp';
import logoWhite from '../../logo_utt/White.webp';
import googleLogo from '../../images/logo_auth/Google.webp';
import zaloLogo from '../../images/logo_auth/Zalo.png';
import {
  compressImageFileToDataUrl,
  saveUserProfile,
  startUserAccountLink,
  unlinkUserProvider,
} from '../lib/profileHelpers';
import type { AuthenticatedUserProfile, UserRole } from '../lib/supabase';
import { formatDateGmt7, formatDateTimeGmt7 } from '../lib/timezone';
import './tickets.css';

export type TicketStatus = 'open' | 'in_progress' | 'answered' | 'closed';
export type TicketCategory = 'technical' | 'simulation' | 'account' | 'other';
export type TicketLogActionType =
  | 'ticket_created'
  | 'ticket_edited'
  | 'status_changed'
  | 'status_locked'
  | 'status_unlocked'
  | 'reply_created'
  | 'reply_edited'
  | 'reply_deleted';

export interface TicketActionLogItem {
  id: string;
  ticket_id: string;
  actor_id: string;
  actor_name: string;
  actor_role: UserRole;
  action: TicketLogActionType;
  detail: string;
  target_id?: string | null;
  created_at: string;
}

export interface TicketCreatorProfile {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string;
  phone: string;
  email: string;
  role: UserRole;
  authProvider: 'google' | 'zalo';
  linkedProviders?: Array<'google' | 'zalo'>;
  createdAt?: string;
  lastActiveAt?: string;
  lastPostedAt?: string;
}

export interface TicketReplyItem {
  id: string;
  ticket_id: string;
  author_id: string;
  author_name: string;
  author_role: UserRole;
  message: string;
  created_at: string;
  updated_at?: string;
}

type DeleteTarget =
  | { kind: 'ticket'; ticket: SupportTicketItem }
  | { kind: 'reply'; ticketId: string; reply: TicketReplyItem };

export interface SupportTicketItem {
  id: string;
  ticket_code: string;
  user_id: string;
  username: string;
  user_name: string;
  subject: string;
  category: TicketCategory;
  description: string;
  status: TicketStatus;
  adminTouched?: boolean;
  statusLocked?: boolean;
  created_at: string;
  updated_at: string;
  replies: TicketReplyItem[];
  creator?: TicketCreatorProfile;
}

export interface MountTicketsViewOptions {
  container: HTMLElement;
  currentUser: AuthenticatedUserProfile | null;
  isDark?: boolean;
  signingOut: boolean;
  onThemeChange?: (dark: boolean) => void;
  onProfileUpdated?: (user: AuthenticatedUserProfile) => void;
  onSignOut: () => void;
  onBackToApp: () => void;
  onOpenAccounts?: () => void;
  onUnauthorized?: () => void;
}

const STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Đang chờ',
  in_progress: 'Đang xử lý',
  answered: 'Đã trả lời',
  closed: 'Đã đóng',
};

const CATEGORY_LABEL: Record<TicketCategory, string> = {
  technical: 'Hỗ trợ kỹ thuật',
  simulation: 'Vấn đề mô phỏng',
  account: 'Góp ý sản phẩm',
  other: 'Khác',
};

const LOG_ACTION_LABEL: Record<TicketLogActionType, string> = {
  ticket_created: 'Tạo yêu cầu',
  ticket_edited: 'Chỉnh sửa yêu cầu',
  status_changed: 'Đổi trạng thái',
  status_locked: 'Khóa tình trạng',
  status_unlocked: 'Mở khóa tình trạng',
  reply_created: 'Gửi phản hồi',
  reply_edited: 'Sửa phản hồi',
  reply_deleted: 'Xóa phản hồi',
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (typeof text === 'string') node.textContent = text;
  return node;
}

function formatDateTime(iso?: string): string {
  return formatDateTimeGmt7(iso, { emptyValue: '', fallbackRaw: true });
}

function formatJoinedDate(iso?: string): string {
  return formatDateGmt7(iso, { emptyValue: '', fallbackRaw: true });
}

function formatRelativeTime(iso?: string): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} ngày trước`;
  const diffMon = Math.floor(diffDay / 30);
  if (diffMon < 12) return `${diffMon} tháng trước`;
  return formatJoinedDate(iso);
}

function resolveCreatorFromCurrentUser(
  user: AuthenticatedUserProfile,
  fallbackCreatedAt?: string
): TicketCreatorProfile {
  const linkedProviders: Array<'google' | 'zalo'> = [];
  if (user.googleId) linkedProviders.push('google');
  if (user.zaloId) linkedProviders.push('zalo');
  if (linkedProviders.length === 0) linkedProviders.push('google');

  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName || user.username,
    avatarUrl: user.avatarUrl || '',
    phone: user.phone || '',
    email:
      user.googleEmail && !user.googleEmail.toLowerCase().endsWith('@utt-hsr1.vercel.app')
        ? user.googleEmail
        : '',
    role: user.role,
    authProvider: user.zaloId && !user.googleId ? 'zalo' : 'google',
    linkedProviders,
    createdAt: user.createdAt || fallbackCreatedAt || '',
    lastActiveAt: user.lastActiveAt || '',
  };
}

function resolveCreatorFromTicket(
  ticket: SupportTicketItem,
  currentUser: AuthenticatedUserProfile | null
): TicketCreatorProfile {
  if (ticket.creator) return ticket.creator;
  if (currentUser && currentUser.id === ticket.user_id) {
    return resolveCreatorFromCurrentUser(currentUser, ticket.created_at);
  }
  return {
    id: ticket.user_id,
    username: ticket.username,
    fullName: ticket.user_name || ticket.username || 'Người dùng',
    avatarUrl: '',
    phone: '',
    email: '',
    role: 'normal',
    authProvider: 'google',
    linkedProviders: ['google'],
    createdAt: ticket.created_at,
    lastPostedAt: ticket.created_at,
    lastActiveAt: ticket.updated_at,
  };
}

export function mountTicketsView(options: MountTicketsViewOptions): () => void {
  const {
    container,
    currentUser,
    isDark = false,
    signingOut,
    onThemeChange,
    onProfileUpdated,
    onSignOut,
    onBackToApp,
    onOpenAccounts,
    onUnauthorized,
  } = options;

  const activeRoots: Root[] = [];
  let destroyed = false;

  const unmountWidgets = () => {
    while (activeRoots.length > 0) {
      activeRoots.pop()?.unmount();
    }
  };

  const mountNode = (slot: HTMLElement, element: React.ReactElement) => {
    const r = createRoot(slot);
    r.render(element);
    activeRoots.push(r);
  };

  const mountSpin = (slot: HTMLElement, size: 'small' | 'medium' | 'large' = 'small') => {
    slot.className = 'hsr-vtkt-spin-slot';
    mountNode(slot, React.createElement(Spin, { size }));
  };

  const mountFilledIcon = (slot: HTMLElement, name: string) => {
    if (name === 'google' || name === 'zalo') {
      slot.style.display = 'inline-flex';
      slot.style.alignItems = 'center';
      slot.style.justifyContent = 'center';
      const img = el('img');
      img.src = name === 'google' ? googleLogo : zaloLogo;
      img.alt = '';
      img.setAttribute('aria-hidden', 'true');
      img.style.width = '16px';
      img.style.height = '16px';
      img.style.display = 'block';
      img.style.objectFit = 'contain';
      img.style.borderRadius = '3px';
      slot.appendChild(img);
      return;
    }

    const map: Record<string, React.ReactElement> = {
      mail: React.createElement(MailFilled),
      contacts: React.createElement(ContactsFilled),
      back: React.createElement(CaretLeftFilled),
      plus: React.createElement(PlusCircleFilled),
      close: React.createElement(CloseCircleFilled),
      message: React.createElement(MessageFilled),
      idcard: React.createElement(IdcardFilled),
      edit: React.createElement(EditFilled),
      delete: React.createElement(DeleteFilled),
      lock: React.createElement(LockFilled),
      unlock: React.createElement(UnlockFilled),
      history: React.createElement(ClockCircleFilled),
      sun: React.createElement(SunFilled),
      moon: React.createElement(MoonFilled),
      logout: React.createElement(RightCircleFilled),
      warning: React.createElement(WarningFilled),
      error: React.createElement(ExclamationCircleFilled),
    };
    const icon = map[name];
    if (icon) mountNode(slot, icon);
  };

  let activeUser = currentUser;
  let localIsDark = Boolean(isDark);
  let loading = true;
  let isSigningOut = Boolean(signingOut);
  let errorBanner: string | null = null;
  let schemaMissing: string | null = null;
  let role: UserRole = activeUser?.role || 'normal';
  let tickets: SupportTicketItem[] = [];
  let statusFilter: 'all' | TicketStatus = 'all';
  let selectedId: string | null = null;

  let headerMenuOpen = false;
  let editProfileOpen = false;
  let savingProfile = false;
  let busyLinkProvider: 'google' | 'zalo' | null = null;
  let editFullName = activeUser?.fullName || '';
  let editAvatarUrl = activeUser?.avatarUrl || '';
  let linkZaloPhone = '';
  let editError: string | null = null;

  let ticketModalMode: 'create' | 'edit' | null = null;
  let editingTicketId: string | null = null;
  let submittingTicket = false;
  let formSubject = '';
  let formCategory: TicketCategory = 'technical';
  let formDesc = '';
  let ticketFormError: string | null = null;

  let deleteConfirmTarget: DeleteTarget | null = null;
  let deletingTarget = false;
  let deleteTargetError: string | null = null;

  let activeKebabKey: string | null = null;
  let editingReplyId: string | null = null;
  let editReplyText = '';
  let savingReplyEdit = false;
  let editReplyError: string | null = null;

  let replyText = '';
  let replying = false;
  let updatingStatus = false;
  let updatingLock = false;
  let logsModalTicket: SupportTicketItem | null = null;
  let ticketLogs: TicketActionLogItem[] = [];
  let loadingLogs = false;
  let logsError: string | null = null;
  let lastSyncVersion = '';
  let syncInFlight = false;
  let scrollRepliesToBottom = false;

  let activeProfilePopup: {
    profile: TicketCreatorProfile;
    anchorRect: { top: number; bottom: number; left: number; right: number };
  } | null = null;

  document.title = 'Hộp thư';

  const renderAvatarVisual = (
    host: HTMLElement,
    avatarUrl: string,
    displayName: string
  ) => {
    if (avatarUrl) {
      const img = el('img');
      img.src = avatarUrl;
      img.alt = displayName;
      img.addEventListener('error', () => {
        host.innerHTML = '';
        const initial = (displayName || 'U').trim().charAt(0).toUpperCase();
        host.textContent = initial || 'U';
      });
      host.appendChild(img);
    } else {
      const initial = (displayName || 'U').trim().charAt(0).toUpperCase();
      host.textContent = initial || 'U';
    }
  };

  const createCreatorBubbleButton = (
    profile: TicketCreatorProfile,
    ariaLabel: string
  ): HTMLButtonElement => {
    const btn = el('button', 'hsr-vtkt-avatar-btn is-sm');
    btn.type = 'button';
    btn.title = `Xem thông tin ${profile.fullName || profile.username}`;
    btn.setAttribute('aria-label', ariaLabel);
    renderAvatarVisual(btn, profile.avatarUrl, profile.fullName || profile.username);

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      headerMenuOpen = false;
      activeKebabKey = null;
      const rect = btn.getBoundingClientRect();
      if (
        activeProfilePopup &&
        activeProfilePopup.profile.id === profile.id &&
        Math.abs(activeProfilePopup.anchorRect.top - rect.top) < 4
      ) {
        activeProfilePopup = null;
      } else {
        activeProfilePopup = {
          profile,
          anchorRect: {
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            right: rect.right,
          },
        };
      }
      render();
    });

    return btn;
  };

  const computeTicketsFingerprint = (list: SupportTicketItem[]): string =>
    list
      .map(
        (t) =>
          `${t.id}:${t.status}:${t.subject}:${t.category}:${t.description}:${Boolean(
            t.adminTouched
          )}:${Boolean(t.statusLocked)}:${t.updated_at}[${t.replies
            .map((r) => `${r.id}:${r.updated_at || r.created_at}:${r.message}`)
            .join(',')}]`
      )
      .join('|');

  const mergeSyncedTickets = (
    incoming: SupportTicketItem[],
    previous: SupportTicketItem[]
  ): SupportTicketItem[] => {
    const cachedCreators = new Map<string, TicketCreatorProfile>();
    for (const prev of previous) {
      if (prev.creator?.id) {
        cachedCreators.set(prev.creator.id, prev.creator);
      }
    }
    return incoming.map((item) => {
      const uid = item.creator?.id || item.user_id;
      const cached = uid ? cachedCreators.get(uid) : undefined;
      if (!cached || !item.creator) return item;
      return {
        ...item,
        creator: {
          ...cached,
          ...item.creator,
          linkedProviders:
            item.creator.linkedProviders && item.creator.linkedProviders.length >= (cached.linkedProviders?.length || 0)
              ? item.creator.linkedProviders
              : cached.linkedProviders,
          createdAt: cached.createdAt || item.creator.createdAt,
          lastActiveAt: item.creator.lastActiveAt || cached.lastActiveAt,
        },
      };
    });
  };

  const loadTickets = async () => {
    loading = true;
    errorBanner = null;
    schemaMissing = null;
    render();

    try {
      const res = await fetch('/api/tickets', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as {
        v?: string;
        code?: string;
        error?: string;
        role?: UserRole;
        tickets?: SupportTicketItem[];
      };

      if (!res.ok) {
        if (data.code === 'SCHEMA_NOT_INITIALIZED') {
          schemaMissing = data.error || 'Dịch vụ hòm thư hỗ trợ hiện chưa sẵn sàng.';
          tickets = [];
          return;
        }
        throw new Error(data.error || 'Không thể tải danh sách yêu cầu.');
      }

      if (data.v) {
        lastSyncVersion = data.v;
      }
      if (data.role === 'admin' || data.role === 'normal') {
        role = data.role;
      }
      const nextTickets = Array.isArray(data.tickets) ? data.tickets : [];
      tickets = nextTickets;
      if (!selectedId || !nextTickets.some((t) => t.id === selectedId)) {
        selectedId = nextTickets[0]?.id ?? null;
      }
    } catch (err) {
      errorBanner = err instanceof Error ? err.message : 'Lỗi tải hòm thư.';
    } finally {
      loading = false;
      if (!destroyed) render();
    }
  };

  const syncTicketsLive = async () => {
    if (
      destroyed ||
      syncInFlight ||
      loading ||
      submittingTicket ||
      deletingTarget ||
      savingReplyEdit ||
      replying ||
      updatingStatus
    ) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }

    syncInFlight = true;
    try {
      const qs = lastSyncVersion
        ? `?sync=1&v=${encodeURIComponent(lastSyncVersion)}`
        : '?sync=1';
      const res = await fetch(`/api/tickets${qs}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (!res.ok) return;

      const data = (await res.json()) as {
        unchanged?: boolean;
        v?: string;
        role?: UserRole;
        tickets?: SupportTicketItem[];
      };

      if (data.v) {
        lastSyncVersion = data.v;
      }
      if (data.unchanged || !Array.isArray(data.tickets)) {
        return;
      }

      const roleChanged =
        (data.role === 'admin' || data.role === 'normal') && data.role !== role;
      if (data.role === 'admin' || data.role === 'normal') {
        role = data.role;
      }

      const merged = mergeSyncedTickets(data.tickets, tickets);
      const prevFingerprint = computeTicketsFingerprint(tickets);
      const nextFingerprint = computeTicketsFingerprint(merged);
      if (!roleChanged && prevFingerprint === nextFingerprint) {
        return;
      }

      const prevSelected = tickets.find((t) => t.id === selectedId);
      const nextSelected = merged.find((t) => t.id === selectedId);
      if (
        prevSelected &&
        nextSelected &&
        nextSelected.replies.length > prevSelected.replies.length
      ) {
        scrollRepliesToBottom = true;
      }

      tickets = merged;
      schemaMissing = null;
      if (!selectedId || !merged.some((t) => t.id === selectedId)) {
        selectedId = merged[0]?.id ?? null;
      }
      if (!destroyed) render();
    } catch {
      // Transient background sync failures are silently retried on next tick
    } finally {
      syncInFlight = false;
    }
  };

  const handleEditProfileSubmit = async (e: Event) => {
    e.preventDefault();
    if (savingProfile || busyLinkProvider) return;

    const fullName = editFullName.trim();
    if (!fullName || fullName.length > 80) {
      editError = 'Tên hiển thị phải từ 1 đến 80 ký tự.';
      render();
      return;
    }

    savingProfile = true;
    editError = null;
    render();

    try {
      const updatedUser = await saveUserProfile({
        fullName,
        avatarUrl: editAvatarUrl.trim(),
      });
      activeUser = updatedUser;
      onProfileUpdated?.(updatedUser);
      editProfileOpen = false;
      void loadTickets();
    } catch (err) {
      editError = err instanceof Error ? err.message : 'Lỗi cập nhật hồ sơ.';
    } finally {
      savingProfile = false;
      if (!destroyed) render();
    }
  };

  const handleUnlinkAccount = async (provider: 'google' | 'zalo') => {
    if (savingProfile || busyLinkProvider) return;
    busyLinkProvider = provider;
    editError = null;
    render();
    try {
      const updatedUser = await unlinkUserProvider(provider);
      activeUser = updatedUser;
      onProfileUpdated?.(updatedUser);
      void loadTickets();
    } catch (err) {
      editError = err instanceof Error ? err.message : 'Không thể hủy liên kết.';
    } finally {
      busyLinkProvider = null;
      if (!destroyed) render();
    }
  };

  const handleStartLinkAccount = async (provider: 'google' | 'zalo') => {
    if (savingProfile || busyLinkProvider) return;
    if (provider === 'zalo' && !linkZaloPhone.trim()) {
      editError = 'Vui lòng nhập số điện thoại trước khi tích hợp Zalo.';
      render();
      return;
    }
    busyLinkProvider = provider;
    editError = null;
    render();
    try {
      const url = await startUserAccountLink(provider, {
        phone: provider === 'zalo' ? linkZaloPhone.trim() : undefined,
        returnTo: '/tickets',
      });
      window.location.assign(url);
    } catch (err) {
      busyLinkProvider = null;
      editError = err instanceof Error ? err.message : 'Không thể tích hợp tài khoản.';
      if (!destroyed) render();
    }
  };

  const openCreateTicketModal = () => {
    ticketModalMode = 'create';
    editingTicketId = null;
    formSubject = '';
    formCategory = 'technical';
    formDesc = '';
    ticketFormError = null;
    render();
  };

  const openEditTicketModal = (ticket: SupportTicketItem) => {
    ticketModalMode = 'edit';
    editingTicketId = ticket.id;
    formSubject = ticket.subject;
    formCategory = ticket.category;
    formDesc = ticket.description;
    ticketFormError = null;
    render();
  };

  const handleTicketFormSubmit = async (e: Event) => {
    e.preventDefault();
    if (submittingTicket || !ticketModalMode) return;

    const subject = formSubject.trim();
    const description = formDesc.trim();
    if (subject.length < 3 || subject.length > 140) {
      ticketFormError = 'Tiêu đề yêu cầu phải từ 3 đến 140 ký tự.';
      render();
      return;
    }
    if (description.length < 5 || description.length > 4000) {
      ticketFormError = 'Nội dung chi tiết phải từ 5 đến 4000 ký tự.';
      render();
      return;
    }

    const isEdit = ticketModalMode === 'edit' && Boolean(editingTicketId);
    if (isEdit && editingTicketId) {
      const targetId = editingTicketId;
      const orig = tickets.find((t) => t.id === targetId);
      const patchPayload: Record<string, unknown> = { ticketId: targetId };
      if (!orig || subject !== orig.subject) patchPayload.subject = subject;
      if (!orig || formCategory !== orig.category) patchPayload.category = formCategory;
      if (!orig || description !== orig.description) patchPayload.description = description;

      if (orig && Object.keys(patchPayload).length === 1) {
        ticketModalMode = null;
        editingTicketId = null;
        formSubject = '';
        formCategory = 'technical';
        formDesc = '';
        render();
        return;
      }

      const snapshotTickets = tickets;
      const optimisticNow = new Date().toISOString();
      tickets = tickets.map((t) =>
        t.id === targetId
          ? {
              ...t,
              subject,
              category: formCategory,
              description,
              updated_at: optimisticNow,
            }
          : t
      );
      ticketModalMode = null;
      editingTicketId = null;
      formSubject = '';
      formCategory = 'technical';
      formDesc = '';
      ticketFormError = null;
      errorBanner = null;
      render();

      try {
        const res = await fetch('/api/tickets', {
          method: 'PATCH',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patchPayload),
        });
        if (res.status === 401) {
          onUnauthorized?.();
          return;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          code?: string;
          error?: string;
          id?: string;
          updated_at?: string;
          adminTouched?: boolean;
        };
        if (!res.ok) {
          if (data.code === 'SCHEMA_NOT_INITIALIZED') {
            schemaMissing = data.error || 'Dịch vụ hòm thư hỗ trợ hiện chưa sẵn sàng.';
          }
          throw new Error(data.error || 'Không thể cập nhật yêu cầu hỗ trợ.');
        }

        tickets = tickets.map((t) =>
          t.id === targetId
            ? {
                ...t,
                updated_at: data.updated_at || t.updated_at,
                adminTouched:
                  data.adminTouched !== undefined ? data.adminTouched : t.adminTouched,
              }
            : t
        );
      } catch (err) {
        tickets = snapshotTickets;
        errorBanner = err instanceof Error ? err.message : 'Không thể cập nhật yêu cầu hỗ trợ.';
      } finally {
        if (!destroyed) render();
      }
      return;
    }

    submittingTicket = true;
    ticketFormError = null;
    render();

    try {
      const res = await fetch('/api/tickets', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          category: formCategory,
          description,
        }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as {
        code?: string;
        error?: string;
        ticket?: SupportTicketItem;
      };
      if (!res.ok || !data.ticket) {
        if (data.code === 'SCHEMA_NOT_INITIALIZED') {
          schemaMissing = data.error || 'Dịch vụ hòm thư hỗ trợ hiện chưa sẵn sàng.';
        }
        throw new Error(data.error || 'Không thể tạo yêu cầu hỗ trợ.');
      }

      tickets = [data.ticket, ...tickets];
      selectedId = data.ticket.id;
      statusFilter = 'all';

      ticketModalMode = null;
      editingTicketId = null;
      formSubject = '';
      formCategory = 'technical';
      formDesc = '';
      errorBanner = null;
    } catch (err) {
      ticketFormError = err instanceof Error ? err.message : 'Lỗi xử lý yêu cầu.';
    } finally {
      submittingTicket = false;
      if (!destroyed) render();
    }
  };

  const handleConfirmDeleteTarget = async () => {
    if (!deleteConfirmTarget || deletingTarget) return;
    const target = deleteConfirmTarget;
    const snapshotTickets = tickets;
    const snapshotSelectedId = selectedId;

    // Optimistic delete on UI before waiting for DB
    if (target.kind === 'ticket') {
      tickets = tickets.filter((t) => t.id !== target.ticket.id);
      if (selectedId === target.ticket.id) {
        const remaining =
          statusFilter === 'all' ? tickets : tickets.filter((t) => t.status === statusFilter);
        selectedId = remaining[0]?.id ?? tickets[0]?.id ?? null;
      }
    } else {
      tickets = tickets.map((t) =>
        t.id === target.ticketId
          ? {
              ...t,
              updated_at: new Date().toISOString(),
              replies: t.replies.filter((r) => r.id !== target.reply.id),
            }
          : t
      );
      if (editingReplyId === target.reply.id) {
        editingReplyId = null;
        editReplyText = '';
        editReplyError = null;
      }
    }

    deleteConfirmTarget = null;
    deleteTargetError = null;
    errorBanner = null;
    render();

    try {
      if (target.kind === 'ticket') {
        const res = await fetch('/api/tickets', {
          method: 'DELETE',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ticketId: target.ticket.id }),
        });
        if (res.status === 401) {
          onUnauthorized?.();
          return;
        }
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Không thể xóa yêu cầu.');
        }
      } else {
        const res = await fetch('/api/tickets/reply', {
          method: 'DELETE',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ replyId: target.reply.id }),
        });
        if (res.status === 401) {
          onUnauthorized?.();
          return;
        }
        const data = (await res.json()) as { error?: string; adminTouched?: boolean };
        if (!res.ok) {
          throw new Error(data.error || 'Không thể xóa phản hồi.');
        }
        if (data.adminTouched) {
          tickets = tickets.map((t) =>
            t.id === target.ticketId ? { ...t, adminTouched: true } : t
          );
        }
      }
    } catch (err) {
      tickets = snapshotTickets;
      selectedId = snapshotSelectedId;
      errorBanner =
        err instanceof Error
          ? err.message
          : target.kind === 'ticket'
            ? 'Không thể xóa yêu cầu.'
            : 'Không thể xóa phản hồi.';
    } finally {
      deletingTarget = false;
      if (!destroyed) render();
    }
  };

  const handleSaveReplyEdit = async (ticketId: string, replyId: string) => {
    if (savingReplyEdit) return;
    const trimmed = editReplyText.trim();
    if (!trimmed || trimmed.length > 4000) {
      editReplyError = 'Nội dung phản hồi phải từ 1 đến 4000 ký tự.';
      render();
      return;
    }

    const parentTicket = tickets.find((t) => t.id === ticketId);
    const prevReply = parentTicket?.replies.find((r) => r.id === replyId);
    if (prevReply && prevReply.message === trimmed) {
      editingReplyId = null;
      editReplyText = '';
      editReplyError = null;
      render();
      return;
    }

    const snapshotTickets = tickets;
    const optimisticNow = new Date().toISOString();
    tickets = tickets.map((t) =>
      t.id === ticketId
        ? {
            ...t,
            updated_at: optimisticNow,
            replies: t.replies.map((r) =>
              r.id === replyId ? { ...r, message: trimmed, updated_at: optimisticNow } : r
            ),
          }
        : t
    );

    editingReplyId = null;
    editReplyText = '';
    editReplyError = null;
    errorBanner = null;
    render();

    try {
      const res = await fetch('/api/tickets/reply', {
        method: 'PATCH',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ replyId, message: trimmed }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        updated_at?: string;
        adminTouched?: boolean;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể cập nhật phản hồi.');
      }

      tickets = tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              adminTouched: Boolean(data.adminTouched || t.adminTouched),
              updated_at: data.updated_at || t.updated_at,
              replies: t.replies.map((r) =>
                r.id === replyId ? { ...r, updated_at: data.updated_at || r.updated_at } : r
              ),
            }
          : t
      );
    } catch (err) {
      tickets = snapshotTickets;
      editingReplyId = replyId;
      editReplyText = trimmed;
      editReplyError = err instanceof Error ? err.message : 'Cập nhật phản hồi thất bại.';
    } finally {
      savingReplyEdit = false;
      if (!destroyed) render();
    }
  };

  const handleSendReply = async () => {
    const selectedTicket = tickets.find((t) => t.id === selectedId);
    if (!selectedTicket || !replyText.trim() || replying) return;

    replying = true;
    errorBanner = null;
    render();

    try {
      const res = await fetch('/api/tickets/reply', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketId: selectedTicket.id,
          message: replyText.trim(),
        }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as {
        error?: string;
        reply?: TicketReplyItem;
        status?: TicketStatus;
        adminTouched?: boolean;
      };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'Không thể gửi phản hồi.');
      }

      const newReply = data.reply;
      const nextStatus = data.status || selectedTicket.status;
      tickets = tickets.map((t) =>
        t.id === selectedTicket.id
          ? {
            ...t,
            status: nextStatus,
            adminTouched: Boolean(data.adminTouched || t.adminTouched),
            updated_at: newReply.created_at,
            replies: [...t.replies, newReply],
          }
          : t
      );
      replyText = '';
    } catch (err) {
      errorBanner = err instanceof Error ? err.message : 'Gửi phản hồi thất bại.';
    } finally {
      replying = false;
      if (!destroyed) render();
    }
  };

  const handleStatusChange = async (ticketId: string, nextStatus: TicketStatus) => {
    const current = tickets.find((t) => t.id === ticketId);
    if (!current || current.status === nextStatus || updatingStatus) return;

    const snapshotTickets = tickets;
    tickets = tickets.map((t) =>
      t.id === ticketId
        ? {
            ...t,
            status: nextStatus,
            updated_at: new Date().toISOString(),
          }
        : t
    );
    errorBanner = null;
    render();

    try {
      const res = await fetch('/api/tickets/status', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketId, status: nextStatus }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as { error?: string; adminTouched?: boolean };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể cập nhật trạng thái.');
      }
      if (data.adminTouched) {
        tickets = tickets.map((t) => (t.id === ticketId ? { ...t, adminTouched: true } : t));
      }
    } catch (err) {
      tickets = snapshotTickets;
      errorBanner = err instanceof Error ? err.message : 'Cập nhật trạng thái thất bại.';
    } finally {
      updatingStatus = false;
      if (!destroyed) render();
    }
  };

  const handleToggleStatusLock = async (ticketId: string, nextLocked: boolean) => {
    const current = tickets.find((t) => t.id === ticketId);
    if (!current || Boolean(current.statusLocked) === nextLocked || updatingLock) return;

    updatingLock = true;
    const snapshotTickets = tickets;
    tickets = tickets.map((t) =>
      t.id === ticketId
        ? {
            ...t,
            statusLocked: nextLocked,
            updated_at: new Date().toISOString(),
          }
        : t
    );
    errorBanner = null;
    render();

    try {
      const res = await fetch('/api/tickets/status', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketId, statusLocked: nextLocked }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as {
        error?: string;
        statusLocked?: boolean;
        adminTouched?: boolean;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể cập nhật khóa tình trạng.');
      }
      tickets = tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              statusLocked:
                typeof data.statusLocked === 'boolean' ? data.statusLocked : nextLocked,
              adminTouched: Boolean(data.adminTouched || t.adminTouched),
            }
          : t
      );
    } catch (err) {
      tickets = snapshotTickets;
      errorBanner =
        err instanceof Error ? err.message : 'Cập nhật khóa tình trạng thất bại.';
    } finally {
      updatingLock = false;
      if (!destroyed) render();
    }
  };

  const fetchTicketLogs = async (ticketId: string) => {
    loadingLogs = true;
    logsError = null;
    render();

    try {
      const res = await fetch(
        `/api/tickets/logs?ticketId=${encodeURIComponent(ticketId)}`,
        {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json()) as {
        error?: string;
        logs?: TicketActionLogItem[];
      };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể tải lịch sử trò chuyện.');
      }
      if (logsModalTicket?.id === ticketId) {
        ticketLogs = Array.isArray(data.logs) ? data.logs : [];
      }
    } catch (err) {
      if (logsModalTicket?.id === ticketId) {
        logsError = err instanceof Error ? err.message : 'Tải lịch sử thất bại.';
      }
    } finally {
      loadingLogs = false;
      if (!destroyed) render();
    }
  };

  const openTicketLogsModal = (ticket: SupportTicketItem) => {
    logsModalTicket = ticket;
    ticketLogs = [];
    logsError = null;
    void fetchTicketLogs(ticket.id);
  };

  const renderProfilePopup = (rootEl: HTMLElement) => {
    if (!activeProfilePopup) return;
    const { profile, anchorRect } = activeProfilePopup;

    const popup = el('div', 'hsr-vtkt-profile-popup');
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-label', 'Thông tin người dùng');
    popup.addEventListener('click', (e) => e.stopPropagation());

    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const popupWidth = Math.min(460, viewportW - 24);
    let left = anchorRect.left - 8;
    if (left + popupWidth > viewportW - 12) {
      left = Math.max(12, anchorRect.right - popupWidth);
    }
    left = Math.max(12, left);

    let top = anchorRect.bottom + 28;
    if (top + 220 > viewportH - 12 && anchorRect.top > 250) {
      top = Math.max(52, anchorRect.top - 220);
    }
    top = Math.max(52, top);
    popup.style.left = `${left}px`;
    popup.style.top = `${top}px`;

    const topRow = el('div', 'hsr-vtkt-ucard-top');
    const lgAvatar = el('div', 'hsr-vtkt-ucard-avatar');
    renderAvatarVisual(lgAvatar, profile.avatarUrl, profile.fullName || profile.username);
    topRow.appendChild(lgAvatar);

    const namesCol = el('div', 'hsr-vtkt-ucard-names');
    namesCol.appendChild(
      el('div', 'hsr-vtkt-ucard-fullname', profile.fullName || profile.username)
    );
    namesCol.appendChild(
      el(
        'div',
        'hsr-vtkt-ucard-role',
        profile.role === 'admin' ? 'Quản trị viên' : 'Người dùng'
      )
    );
    topRow.appendChild(namesCol);
    popup.appendChild(topRow);

    const bio = el('div', 'hsr-vtkt-ucard-bio');
    const providersList =
      profile.linkedProviders && profile.linkedProviders.length > 0
        ? profile.linkedProviders
        : [profile.authProvider];
    const providerStr = providersList
      .map((p) => (p === 'zalo' ? 'Zalo' : 'Google'))
      .join(', ');

    const identityParts: string[] = [];
    if (profile.username) identityParts.push(`Tên đăng nhập: ${profile.username}`);
    if (providerStr) identityParts.push(`Liên kết: ${providerStr}`);
    if (identityParts.length > 0) {
      bio.appendChild(el('div', undefined, identityParts.join(' - ')));
    }

    const contactParts: string[] = [];
    if (profile.phone) {
      contactParts.push(`SĐT: ${profile.phone}`);
    }
    if (profile.email) {
      contactParts.push(`Email: ${profile.email}`);
    }
    if (contactParts.length > 0) {
      bio.appendChild(el('div', undefined, contactParts.join(' - ')));
    }

    if (bio.childElementCount > 0) {
      popup.appendChild(bio);
    }

    const statsRow = el('div', 'hsr-vtkt-ucard-stats');
    const addStat = (label: string, val: string) => {
      if (!val) return;
      const item = el('span');
      item.appendChild(el('span', 'hsr-vtkt-ucard-stat-label', `${label} `));
      item.appendChild(el('span', 'hsr-vtkt-ucard-stat-val', val));
      statsRow.appendChild(item);
    };

    addStat('Gửi bài', formatRelativeTime(profile.lastPostedAt));
    addStat('Tham gia', formatJoinedDate(profile.createdAt));
    addStat('Hoạt động', formatRelativeTime(profile.lastActiveAt));

    if (statsRow.childElementCount > 0) {
      popup.appendChild(statsRow);
    }

    rootEl.appendChild(popup);
  };

  const renderEditProfileModal = (rootEl: HTMLElement) => {
    if (!editProfileOpen || !activeUser) return;

    const isModalBusy = savingProfile || busyLinkProvider !== null;
    const hasGoogle = Boolean(activeUser.googleId);
    const hasZalo = Boolean(activeUser.zaloId);
    const bothLinked = hasGoogle && hasZalo;

    const backdrop = el('div', 'hsr-vtkt-modal-backdrop');
    backdrop.addEventListener('click', () => {
      if (!isModalBusy) {
        editProfileOpen = false;
        editError = null;
        render();
      }
    });

    const modal = el('div', 'hsr-vtkt-modal');
    modal.addEventListener('click', (e) => e.stopPropagation());

    const head = el('div', 'hsr-vtkt-modal-head');
    head.appendChild(el('h3', 'hsr-vtkt-modal-title', 'Chỉnh sửa hồ sơ'));

    const closeBtn = el('button', 'hsr-vtkt-icon-btn');
    closeBtn.type = 'button';
    closeBtn.disabled = isModalBusy;
    closeBtn.setAttribute('aria-label', 'Đóng');
    const closeSlot = el('span');
    mountFilledIcon(closeSlot, 'close');
    closeBtn.appendChild(closeSlot);
    closeBtn.addEventListener('click', () => {
      editProfileOpen = false;
      editError = null;
      render();
    });
    head.appendChild(closeBtn);
    modal.appendChild(head);

    const form = el('form', 'hsr-vtkt-modal-body');
    form.addEventListener('submit', (e) => {
      void handleEditProfileSubmit(e);
    });

    if (editError) {
      const errBox = el('div', 'hsr-vtkt-banner');
      errBox.style.marginBottom = '0';
      const left = el('div', 'hsr-vtkt-banner-left');
      const iconSlot = el('span');
      mountFilledIcon(iconSlot, 'error');
      left.appendChild(iconSlot);
      left.appendChild(el('span', undefined, editError));
      errBox.appendChild(left);
      form.appendChild(errBox);
    }

    const nameField = el('div', 'hsr-vtkt-field');
    const nameLabel = el('label', 'hsr-vtkt-label', 'Tên hiển thị');
    nameLabel.htmlFor = 'hsr-vtkt-edit-name';
    const nameInput = el('input', 'hsr-vtkt-input');
    nameInput.id = 'hsr-vtkt-edit-name';
    nameInput.type = 'text';
    nameInput.maxLength = 80;
    nameInput.placeholder = 'Nhập tên hiển thị';
    nameInput.value = editFullName;
    nameInput.disabled = isModalBusy;
    nameInput.required = true;
    nameInput.addEventListener('input', () => {
      editFullName = nameInput.value;
    });
    nameField.appendChild(nameLabel);
    nameField.appendChild(nameInput);
    form.appendChild(nameField);

    const avatarField = el('div', 'hsr-vtkt-field');
    avatarField.appendChild(el('label', 'hsr-vtkt-label', 'Ảnh đại diện'));
    const avatarRow = el('div', 'hsr-vtkt-avatar-edit-row');
    const avPreview = el('div', 'hsr-vtkt-avatar-preview');
    renderAvatarVisual(
      avPreview,
      editAvatarUrl,
      editFullName || activeUser.fullName || activeUser.username
    );
    avatarRow.appendChild(avPreview);

    const avControls = el('div', 'hsr-vtkt-avatar-controls');
    const avBtnRow = el('div', 'hsr-vtkt-actions');
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      try {
        editAvatarUrl = await compressImageFileToDataUrl(file);
        editError = null;
      } catch (err) {
        editError = err instanceof Error ? err.message : 'Không thể đọc tệp ảnh.';
      }
      render();
    });
    avBtnRow.appendChild(fileInput);

    const pickBtn = el('button', 'hsr-vtkt-btn is-sm', 'Chọn ảnh');
    pickBtn.type = 'button';
    pickBtn.disabled = isModalBusy;
    pickBtn.addEventListener('click', () => fileInput.click());
    avBtnRow.appendChild(pickBtn);

    if (editAvatarUrl) {
      const clearAvBtn = el('button', 'hsr-vtkt-btn is-sm', 'Xóa ảnh');
      clearAvBtn.type = 'button';
      clearAvBtn.disabled = isModalBusy;
      clearAvBtn.addEventListener('click', () => {
        editAvatarUrl = '';
        render();
      });
      avBtnRow.appendChild(clearAvBtn);
    }
    avControls.appendChild(avBtnRow);

    const avUrlInput = el('input', 'hsr-vtkt-input');
    avUrlInput.type = 'text';
    avUrlInput.placeholder = 'Hoặc dán URL ảnh (https://...)';
    avUrlInput.value = editAvatarUrl.startsWith('data:') ? '' : editAvatarUrl;
    avUrlInput.disabled = isModalBusy;
    avUrlInput.style.height = '30px';
    avUrlInput.style.fontSize = '12.5px';
    avUrlInput.addEventListener('input', () => {
      editAvatarUrl = avUrlInput.value;
    });
    avControls.appendChild(avUrlInput);

    avatarRow.appendChild(avControls);
    avatarField.appendChild(avatarRow);
    form.appendChild(avatarField);

    if (!activeUser.isTemporary) {
      form.appendChild(el('div', 'hsr-vtkt-divider'));

      const linkSection = el('div', 'hsr-vtkt-field');
      linkSection.appendChild(el('label', 'hsr-vtkt-label', 'Liên kết tài khoản'));

      // Google row
      const gBox = el('div', 'hsr-vtkt-link-box');
      const gInfo = el('div');
      const gTitle = el('div', 'hsr-vtkt-link-title');
      const gIc = el('span');
      mountFilledIcon(gIc, 'google');
      gTitle.appendChild(gIc);
      gTitle.appendChild(el('span', undefined, 'Google'));
      gInfo.appendChild(gTitle);
      gInfo.appendChild(
        el(
          'div',
          'hsr-vtkt-code',
          hasGoogle ? activeUser.googleEmail || 'Đã liên kết' : 'Chưa tích hợp'
        )
      );
      gBox.appendChild(gInfo);

      if (hasGoogle) {
        if (bothLinked) {
          const unlinkGBtn = el(
            'button',
            'hsr-vtkt-btn is-sm is-danger',
            busyLinkProvider === 'google' ? 'Đang xử lý...' : 'Hủy liên kết'
          );
          unlinkGBtn.type = 'button';
          unlinkGBtn.disabled = isModalBusy;
          unlinkGBtn.addEventListener('click', () => void handleUnlinkAccount('google'));
          gBox.appendChild(unlinkGBtn);
        } else {
          gBox.appendChild(el('span', 'hsr-vtkt-code', 'Cần giữ ít nhất 1 liên kết'));
        }
      } else {
        const linkGBtn = el(
          'button',
          'hsr-vtkt-btn is-sm',
          busyLinkProvider === 'google' ? 'Đang chuyển...' : 'Tích hợp Google'
        );
        linkGBtn.type = 'button';
        linkGBtn.disabled = isModalBusy;
        linkGBtn.addEventListener('click', () => void handleStartLinkAccount('google'));
        gBox.appendChild(linkGBtn);
      }
      linkSection.appendChild(gBox);

      // Zalo row
      const zBox = el('div', 'hsr-vtkt-link-box');
      const zInfo = el('div');
      const zTitle = el('div', 'hsr-vtkt-link-title');
      const zIc = el('span');
      mountFilledIcon(zIc, 'zalo');
      zTitle.appendChild(zIc);
      zTitle.appendChild(el('span', undefined, 'Zalo'));
      zInfo.appendChild(zTitle);
      zInfo.appendChild(
        el(
          'div',
          'hsr-vtkt-code',
          hasZalo ? activeUser.phone || 'Đã liên kết' : 'Chưa tích hợp'
        )
      );
      zBox.appendChild(zInfo);

      if (hasZalo) {
        if (bothLinked) {
          const unlinkZBtn = el(
            'button',
            'hsr-vtkt-btn is-sm is-danger',
            busyLinkProvider === 'zalo' ? 'Đang xử lý...' : 'Hủy liên kết'
          );
          unlinkZBtn.type = 'button';
          unlinkZBtn.disabled = isModalBusy;
          unlinkZBtn.addEventListener('click', () => void handleUnlinkAccount('zalo'));
          zBox.appendChild(unlinkZBtn);
        } else {
          zBox.appendChild(el('span', 'hsr-vtkt-code', 'Cần giữ ít nhất 1 liên kết'));
        }
      } else {
        const zActionWrap = el('div', 'hsr-vtkt-actions');
        const zPhoneIn = el('input', 'hsr-vtkt-input');
        zPhoneIn.type = 'tel';
        zPhoneIn.placeholder = 'Số điện thoại';
        zPhoneIn.value = linkZaloPhone;
        zPhoneIn.disabled = isModalBusy;
        zPhoneIn.style.width = '140px';
        zPhoneIn.style.height = '28px';
        zPhoneIn.style.fontSize = '12.5px';
        zPhoneIn.addEventListener('input', () => {
          linkZaloPhone = zPhoneIn.value;
        });
        zActionWrap.appendChild(zPhoneIn);

        const linkZBtn = el(
          'button',
          'hsr-vtkt-btn is-sm',
          busyLinkProvider === 'zalo' ? 'Đang chuyển...' : 'Tích hợp Zalo'
        );
        linkZBtn.type = 'button';
        linkZBtn.disabled = isModalBusy;
        linkZBtn.addEventListener('click', () => void handleStartLinkAccount('zalo'));
        zActionWrap.appendChild(linkZBtn);
        zBox.appendChild(zActionWrap);
      }
      linkSection.appendChild(zBox);
      form.appendChild(linkSection);
    }

    const foot = el('div', 'hsr-vtkt-modal-foot');
    const cancelBtn = el('button', 'hsr-vtkt-btn', 'Hủy');
    cancelBtn.type = 'button';
    cancelBtn.disabled = isModalBusy;
    cancelBtn.addEventListener('click', () => {
      editProfileOpen = false;
      editError = null;
      render();
    });

    const saveBtn = el('button', 'hsr-vtkt-btn is-active');
    saveBtn.type = 'submit';
    saveBtn.disabled = isModalBusy;
    if (savingProfile) {
      const spinSlot = el('span');
      mountSpin(spinSlot, 'small');
      saveBtn.appendChild(spinSlot);
      saveBtn.appendChild(el('span', undefined, 'Đang lưu...'));
    } else {
      saveBtn.textContent = 'Lưu thay đổi';
    }
    foot.appendChild(cancelBtn);
    foot.appendChild(saveBtn);
    form.appendChild(foot);

    modal.appendChild(form);
    backdrop.appendChild(modal);
    rootEl.appendChild(backdrop);
  };

  const renderTicketFormModal = (
    rootEl: HTMLElement,
    opts: {
      isOpen: boolean;
      title: string;
      submitLabel: string;
      loadingLabel: string;
      isBusy: boolean;
      errorMsg: string | null;
      subjectValue: string;
      categoryValue: TicketCategory;
      descValue: string;
      onSubjectInput: (v: string) => void;
      onCategoryChange: (v: TicketCategory) => void;
      onDescInput: (v: string) => void;
      onClose: () => void;
      onSubmit: (e: Event) => void;
    }
  ) => {
    if (!opts.isOpen) return;

    const backdrop = el('div', 'hsr-vtkt-modal-backdrop');
    backdrop.addEventListener('click', () => {
      if (!opts.isBusy) opts.onClose();
    });

    const modal = el('div', 'hsr-vtkt-modal');
    modal.addEventListener('click', (e) => e.stopPropagation());

    const head = el('div', 'hsr-vtkt-modal-head');
    head.appendChild(el('h3', 'hsr-vtkt-modal-title', opts.title));

    const closeBtn = el('button', 'hsr-vtkt-icon-btn');
    closeBtn.type = 'button';
    closeBtn.disabled = opts.isBusy;
    closeBtn.setAttribute('aria-label', 'Đóng');
    const closeSlot = el('span');
    mountFilledIcon(closeSlot, 'close');
    closeBtn.appendChild(closeSlot);
    closeBtn.addEventListener('click', opts.onClose);
    head.appendChild(closeBtn);
    modal.appendChild(head);

    const form = el('form', 'hsr-vtkt-modal-body');
    form.addEventListener('submit', opts.onSubmit);

    if (opts.errorMsg) {
      const errBox = el('div', 'hsr-vtkt-banner');
      errBox.style.marginBottom = '0';
      const left = el('div', 'hsr-vtkt-banner-left');
      const iconSlot = el('span');
      mountFilledIcon(iconSlot, 'error');
      left.appendChild(iconSlot);
      left.appendChild(el('span', undefined, opts.errorMsg));
      errBox.appendChild(left);
      form.appendChild(errBox);
    }

    const subjField = el('div', 'hsr-vtkt-field');
    const subjLabel = el('label', 'hsr-vtkt-label', 'Tiêu đề');
    subjLabel.htmlFor = 'hsr-tkt-subject';
    const subjInput = el('input', 'hsr-vtkt-input');
    subjInput.id = 'hsr-tkt-subject';
    subjInput.type = 'text';
    subjInput.maxLength = 140;
    subjInput.placeholder = 'Ví dụ: Lỗi không kết nối được phần cứng ESP32';
    subjInput.value = opts.subjectValue;
    subjInput.disabled = opts.isBusy;
    subjInput.required = true;
    subjInput.addEventListener('input', () => opts.onSubjectInput(subjInput.value));
    subjField.appendChild(subjLabel);
    subjField.appendChild(subjInput);
    form.appendChild(subjField);

    const catField = el('div', 'hsr-vtkt-field');
    const catLabel = el('label', 'hsr-vtkt-label', 'Phân loại');
    catLabel.htmlFor = 'hsr-tkt-category';
    const catSelect = el('select', 'hsr-vtkt-select');
    catSelect.id = 'hsr-tkt-category';
    catSelect.disabled = opts.isBusy;
    for (const [val, lbl] of Object.entries(CATEGORY_LABEL) as Array<[TicketCategory, string]>) {
      const opt = el('option', undefined, lbl);
      opt.value = val;
      opt.selected = opts.categoryValue === val;
      catSelect.appendChild(opt);
    }
    catSelect.addEventListener('change', () =>
      opts.onCategoryChange(catSelect.value as TicketCategory)
    );
    catField.appendChild(catLabel);
    catField.appendChild(catSelect);
    form.appendChild(catField);

    const descField = el('div', 'hsr-vtkt-field');
    const descLabel = el('label', 'hsr-vtkt-label', 'Nội dung chi tiết');
    descLabel.htmlFor = 'hsr-tkt-desc';
    const descArea = el('textarea', 'hsr-vtkt-textarea');
    descArea.id = 'hsr-tkt-desc';
    descArea.rows = 4;
    descArea.maxLength = 4000;
    descArea.placeholder = 'Mô tả chi tiết tình trạng bạn đang gặp...';
    descArea.value = opts.descValue;
    descArea.disabled = opts.isBusy;
    descArea.required = true;
    descArea.addEventListener('input', () => opts.onDescInput(descArea.value));
    descField.appendChild(descLabel);
    descField.appendChild(descArea);
    form.appendChild(descField);

    const foot = el('div', 'hsr-vtkt-modal-foot');
    const cancelBtn = el('button', 'hsr-vtkt-btn', 'Hủy');
    cancelBtn.type = 'button';
    cancelBtn.disabled = opts.isBusy;
    cancelBtn.addEventListener('click', opts.onClose);

    const submitBtn = el('button', 'hsr-vtkt-btn is-active');
    submitBtn.type = 'submit';
    submitBtn.disabled = opts.isBusy;
    if (opts.isBusy) {
      const spinSlot = el('span');
      mountSpin(spinSlot, 'small');
      submitBtn.appendChild(spinSlot);
      submitBtn.appendChild(el('span', undefined, opts.loadingLabel));
    } else {
      submitBtn.textContent = opts.submitLabel;
    }
    foot.appendChild(cancelBtn);
    foot.appendChild(submitBtn);
    form.appendChild(foot);

    modal.appendChild(form);
    backdrop.appendChild(modal);
    rootEl.appendChild(backdrop);
  };

  const renderDeleteTargetModal = (rootEl: HTMLElement) => {
    if (!deleteConfirmTarget) return;
    const target = deleteConfirmTarget;
    const isTicket = target.kind === 'ticket';

    const backdrop = el('div', 'hsr-vtkt-modal-backdrop');
    backdrop.addEventListener('click', () => {
      if (!deletingTarget) {
        deleteConfirmTarget = null;
        deleteTargetError = null;
        render();
      }
    });

    const modal = el('div', 'hsr-vtkt-modal');
    modal.addEventListener('click', (e) => e.stopPropagation());

    const head = el('div', 'hsr-vtkt-modal-head');
    head.appendChild(
      el(
        'h3',
        'hsr-vtkt-modal-title',
        isTicket ? 'Xác nhận xóa yêu cầu' : 'Xác nhận xóa phản hồi'
      )
    );

    const closeBtn = el('button', 'hsr-vtkt-icon-btn');
    closeBtn.type = 'button';
    closeBtn.disabled = deletingTarget;
    closeBtn.setAttribute('aria-label', 'Đóng');
    const closeSlot = el('span');
    mountFilledIcon(closeSlot, 'close');
    closeBtn.appendChild(closeSlot);
    closeBtn.addEventListener('click', () => {
      deleteConfirmTarget = null;
      deleteTargetError = null;
      render();
    });
    head.appendChild(closeBtn);
    modal.appendChild(head);

    const body = el('div', 'hsr-vtkt-modal-body');
    if (deleteTargetError) {
      const errBox = el('div', 'hsr-vtkt-banner');
      errBox.style.marginBottom = '0';
      const left = el('div', 'hsr-vtkt-banner-left');
      const iconSlot = el('span');
      mountFilledIcon(iconSlot, 'error');
      left.appendChild(iconSlot);
      left.appendChild(el('span', undefined, deleteTargetError));
      errBox.appendChild(left);
      body.appendChild(errBox);
    }

    const confirmText = isTicket
      ? `Bạn có chắc chắn muốn xóa yêu cầu "${target.ticket.subject}" (${target.ticket.ticket_code}) không? Hành động này không thể hoàn tác.`
      : 'Bạn có chắc chắn muốn xóa phản hồi này không? Hành động này không thể hoàn tác.';
    body.appendChild(el('p', undefined, confirmText));

    const foot = el('div', 'hsr-vtkt-modal-foot');
    const cancelBtn = el('button', 'hsr-vtkt-btn', 'Hủy');
    cancelBtn.type = 'button';
    cancelBtn.disabled = deletingTarget;
    cancelBtn.addEventListener('click', () => {
      deleteConfirmTarget = null;
      deleteTargetError = null;
      render();
    });

    const delBtn = el('button', 'hsr-vtkt-btn is-danger');
    delBtn.type = 'button';
    delBtn.disabled = deletingTarget;
    if (deletingTarget) {
      const spinSlot = el('span');
      mountSpin(spinSlot, 'small');
      delBtn.appendChild(spinSlot);
      delBtn.appendChild(el('span', undefined, 'Đang xóa...'));
    } else {
      delBtn.textContent = isTicket ? 'Xóa yêu cầu' : 'Xóa phản hồi';
    }
    delBtn.addEventListener('click', () => void handleConfirmDeleteTarget());

    foot.appendChild(cancelBtn);
    foot.appendChild(delBtn);
    body.appendChild(foot);
    modal.appendChild(body);
    backdrop.appendChild(modal);
    rootEl.appendChild(backdrop);
  };

  const renderTicketLogsModal = (rootEl: HTMLElement) => {
    if (!logsModalTicket) return;
    const currentTicket = logsModalTicket;

    const backdrop = el('div', 'hsr-vtkt-modal-backdrop');
    backdrop.addEventListener('click', () => {
      logsModalTicket = null;
      ticketLogs = [];
      logsError = null;
      render();
    });

    const modal = el('div', 'hsr-vtkt-modal hsr-vtkt-logs-modal');
    modal.addEventListener('click', (e) => e.stopPropagation());

    const head = el('div', 'hsr-vtkt-modal-head');
    head.appendChild(
      el('h3', 'hsr-vtkt-modal-title', `Lịch sử trò chuyện - ${currentTicket.ticket_code}`)
    );

    const closeBtn = el('button', 'hsr-vtkt-icon-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Đóng');
    const closeSlot = el('span');
    mountFilledIcon(closeSlot, 'close');
    closeBtn.appendChild(closeSlot);
    closeBtn.addEventListener('click', () => {
      logsModalTicket = null;
      ticketLogs = [];
      logsError = null;
      render();
    });
    head.appendChild(closeBtn);
    modal.appendChild(head);

    const body = el('div', 'hsr-vtkt-modal-body');
    body.appendChild(el('p', 'hsr-vtkt-logs-subtitle', currentTicket.subject));

    if (logsError) {
      const errBox = el('div', 'hsr-vtkt-banner');
      errBox.style.marginBottom = '0';
      const left = el('div', 'hsr-vtkt-banner-left');
      const iconSlot = el('span');
      mountFilledIcon(iconSlot, 'error');
      left.appendChild(iconSlot);
      left.appendChild(el('span', undefined, logsError));
      errBox.appendChild(left);
      body.appendChild(errBox);
    }

    if (loadingLogs) {
      const loadingBox = el('div', 'hsr-vtkt-empty');
      loadingBox.style.minHeight = '140px';
      const spinSlot = el('span');
      mountSpin(spinSlot, 'medium');
      loadingBox.appendChild(spinSlot);
      loadingBox.appendChild(el('span', undefined, 'Đang tải lịch sử thao tác...'));
      body.appendChild(loadingBox);
    } else if (ticketLogs.length === 0) {
      const emptyBox = el('div', 'hsr-vtkt-empty');
      emptyBox.style.minHeight = '120px';
      emptyBox.appendChild(el('span', undefined, 'Chưa có lịch sử thao tác nào.'));
      body.appendChild(emptyBox);
    } else {
      const list = el('div', 'hsr-vtkt-logs-list');
      for (const entry of ticketLogs) {
        const isAdminEntry = entry.actor_role === 'admin';
        const row = el('div', `hsr-vtkt-reply${isAdminEntry ? ' is-admin' : ''}`);
        const rowHead = el('div', 'hsr-vtkt-reply-head');

        const actorWrap = el('div', 'hsr-vtkt-reply-author');
        actorWrap.appendChild(
          el('strong', undefined, entry.actor_name || (isAdminEntry ? 'Quản trị viên' : 'Người dùng'))
        );
        actorWrap.appendChild(
          el('span', 'hsr-vtkt-role-inline', isAdminEntry ? '(Admin)' : '(Người dùng)')
        );
        actorWrap.appendChild(
          el(
            'span',
            'hsr-vtkt-log-action',
            LOG_ACTION_LABEL[entry.action] || entry.action
          )
        );
        rowHead.appendChild(actorWrap);

        rowHead.appendChild(el('span', undefined, formatDateTime(entry.created_at)));
        row.appendChild(rowHead);

        if (entry.detail) {
          row.appendChild(el('div', 'hsr-vtkt-reply-body', entry.detail));
        }
        list.appendChild(row);
      }
      body.appendChild(list);
    }

    const foot = el('div', 'hsr-vtkt-modal-foot');
    const refreshBtn = el('button', 'hsr-vtkt-btn', loadingLogs ? 'Đang tải...' : 'Làm mới');
    refreshBtn.type = 'button';
    refreshBtn.disabled = loadingLogs;
    refreshBtn.addEventListener('click', () => {
      void fetchTicketLogs(currentTicket.id);
    });

    const closeFooterBtn = el('button', 'hsr-vtkt-btn is-active', 'Đóng');
    closeFooterBtn.type = 'button';
    closeFooterBtn.addEventListener('click', () => {
      logsModalTicket = null;
      ticketLogs = [];
      logsError = null;
      render();
    });

    foot.appendChild(refreshBtn);
    foot.appendChild(closeFooterBtn);
    body.appendChild(foot);
    modal.appendChild(body);
    backdrop.appendChild(modal);
    rootEl.appendChild(backdrop);
  };

  const createKebabMenu = (opts: {
    menuKey: string;
    ariaLabel: string;
    onEdit: () => void;
    onDelete: () => void;
    extraItems?: Array<{
      icon: string;
      label: string;
      disabled?: boolean;
      title?: string;
      danger?: boolean;
      onClick: () => void;
    }>;
  }): HTMLElement => {
    const isOpen = activeKebabKey === opts.menuKey;
    const wrap = el('div', 'hsr-vtkt-kebab-wrap');

    const trigger = el('button', 'hsr-vtkt-kebab-btn');
    trigger.type = 'button';
    trigger.title = opts.ariaLabel;
    trigger.setAttribute('aria-label', opts.ariaLabel);
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', String(isOpen));

    const dots = el('span', 'hsr-vtkt-kebab-dots');
    dots.setAttribute('aria-hidden', 'true');
    dots.appendChild(el('span'));
    dots.appendChild(el('span'));
    dots.appendChild(el('span'));
    trigger.appendChild(dots);

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      activeProfilePopup = null;
      headerMenuOpen = false;
      activeKebabKey = isOpen ? null : opts.menuKey;
      render();
    });
    wrap.appendChild(trigger);

    if (isOpen) {
      const menu = el('div', 'hsr-vtkt-kebab-menu');
      menu.setAttribute('role', 'menu');
      menu.addEventListener('click', (e) => e.stopPropagation());

      const editItem = el('button', 'hsr-vtkt-menu-item');
      editItem.type = 'button';
      editItem.setAttribute('role', 'menuitem');
      const editSlot = el('span', 'hsr-vtkt-menu-icon');
      mountFilledIcon(editSlot, 'edit');
      editItem.appendChild(editSlot);
      editItem.appendChild(el('span', undefined, 'Chỉnh sửa'));
      editItem.addEventListener('click', () => {
        activeKebabKey = null;
        opts.onEdit();
      });
      menu.appendChild(editItem);

      if (opts.extraItems && opts.extraItems.length > 0) {
        for (const extra of opts.extraItems) {
          const itemBtn = el(
            'button',
            `hsr-vtkt-menu-item${extra.danger ? ' is-danger' : ''}`
          );
          itemBtn.type = 'button';
          itemBtn.setAttribute('role', 'menuitem');
          itemBtn.disabled = Boolean(extra.disabled);
          if (extra.title) itemBtn.title = extra.title;
          const icSlot = el('span', 'hsr-vtkt-menu-icon');
          mountFilledIcon(icSlot, extra.icon);
          itemBtn.appendChild(icSlot);
          itemBtn.appendChild(el('span', undefined, extra.label));
          itemBtn.addEventListener('click', () => {
            activeKebabKey = null;
            extra.onClick();
          });
          menu.appendChild(itemBtn);
        }
      }

      const delItem = el('button', 'hsr-vtkt-menu-item is-danger');
      delItem.type = 'button';
      delItem.setAttribute('role', 'menuitem');
      const delSlot = el('span', 'hsr-vtkt-menu-icon');
      mountFilledIcon(delSlot, 'delete');
      delItem.appendChild(delSlot);
      delItem.appendChild(el('span', undefined, 'Xóa'));
      delItem.addEventListener('click', () => {
        activeKebabKey = null;
        opts.onDelete();
      });
      menu.appendChild(delItem);

      wrap.appendChild(menu);
    }

    return wrap;
  };

  const renderHeaderMenu = (accountWrap: HTMLElement) => {
    if (!headerMenuOpen || !activeUser) return;

    const menu = el('div', 'hsr-vtkt-account-menu');
    menu.setAttribute('role', 'menu');
    menu.addEventListener('click', (e) => e.stopPropagation());

    const displayName = activeUser.fullName || activeUser.username || 'Người dùng';
    const identRow = el('div', 'hsr-vtkt-menu-identity');
    const identIcon = el('span', 'hsr-vtkt-menu-icon');
    mountFilledIcon(identIcon, 'idcard');
    identRow.appendChild(identIcon);
    identRow.appendChild(el('span', undefined, displayName));
    menu.appendChild(identRow);

    const addMenuItem = (
      iconName: string,
      labelText: string,
      onClick: () => void,
      opts?: { danger?: boolean; disabled?: boolean }
    ) => {
      const btn = el(
        'button',
        `hsr-vtkt-menu-item${opts?.danger ? ' is-danger' : ''}`
      );
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.disabled = Boolean(opts?.disabled);
      const icSlot = el('span', 'hsr-vtkt-menu-icon');
      mountFilledIcon(icSlot, iconName);
      btn.appendChild(icSlot);
      btn.appendChild(el('span', undefined, labelText));
      btn.addEventListener('click', () => {
        headerMenuOpen = false;
        onClick();
      });
      menu.appendChild(btn);
    };

    addMenuItem('mail', 'Hòm thư hỗ trợ', () => {
      render();
    });

    if (role === 'admin' && onOpenAccounts) {
      addMenuItem('contacts', 'Quản lý tài khoản', () => {
        onOpenAccounts();
      });
    }

    addMenuItem('edit', 'Chỉnh sửa hồ sơ', () => {
      editFullName = activeUser?.fullName || '';
      editAvatarUrl = activeUser?.avatarUrl || '';
      linkZaloPhone = '';
      editError = null;
      editProfileOpen = true;
      render();
    });

    addMenuItem(
      localIsDark ? 'sun' : 'moon',
      localIsDark ? 'Chế độ sáng/ tối (Tối)' : 'Chế độ sáng/ tối (Sáng)',
      () => {
        localIsDark = !localIsDark;
        onThemeChange?.(localIsDark);
        render();
      }
    );

    addMenuItem(
      'logout',
      isSigningOut ? 'Đang đăng xuất...' : 'Đăng xuất',
      () => {
        isSigningOut = true;
        render();
        onSignOut();
      },
      { danger: true, disabled: isSigningOut }
    );

    accountWrap.appendChild(menu);
  };

  const render = () => {
    if (destroyed) return;

    // Preserve active input focus/selection and panel scroll positions across live updates
    const prevPanelScrolls = Array.from(
      container.querySelectorAll<HTMLElement>('.hsr-vtkt-panel-body')
    ).map((panel) => panel.scrollTop);
    const activeEl = document.activeElement as
      | (HTMLElement & { selectionStart?: number | null; selectionEnd?: number | null })
      | null;
    const focusedState =
      activeEl && activeEl.id && container.contains(activeEl)
        ? {
            id: activeEl.id,
            selectionStart:
              typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null,
            selectionEnd:
              typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null,
          }
        : null;

    unmountWidgets();
    container.innerHTML = '';

    const rootEl = el('div', `hsr-vtkt-root${localIsDark ? ' is-dark' : ''}`);

    // 1. PDF.js style Header with Ticket Filters + Account Avatar Dropdown
    const header = el('header', 'hsr-vtkt-header');
    const headerInner = el('div', 'hsr-vtkt-header-inner');

    const headerLeft = el('div', 'hsr-vtkt-header-left');
    const logoImg = el('img', 'hsr-vtkt-logo');
    logoImg.src = localIsDark ? logoWhite : logoColourised;
    logoImg.alt = 'Logo UTT';
    headerLeft.appendChild(logoImg);

    const headerFilters = el('div', 'hsr-vtkt-header-filters');
    headerFilters.setAttribute('role', 'tablist');
    headerFilters.setAttribute('aria-label', 'Bộ lọc yêu cầu');
    const filterOpts: Array<{ label: string; value: 'all' | TicketStatus }> = [
      { label: 'Tất cả', value: 'all' },
      { label: 'Đang chờ', value: 'open' },
      { label: 'Xử lý', value: 'in_progress' },
      { label: 'Đã trả lời', value: 'answered' },
      { label: 'Đã đóng', value: 'closed' },
    ];
    for (const opt of filterOpts) {
      const fBtn = el(
        'button',
        `hsr-vtkt-pdf-btn${statusFilter === opt.value ? ' is-active' : ''}`,
        opt.label
      );
      fBtn.type = 'button';
      fBtn.setAttribute('role', 'tab');
      fBtn.setAttribute('aria-selected', String(statusFilter === opt.value));
      fBtn.addEventListener('click', () => {
        statusFilter = opt.value;
        activeProfilePopup = null;
        activeKebabKey = null;
        render();
      });
      headerFilters.appendChild(fBtn);
    }
    headerLeft.appendChild(headerFilters);
    headerInner.appendChild(headerLeft);

    if (activeUser) {
      const accountWrap = el('div', 'hsr-vtkt-account-wrap');
      const displayName = activeUser.fullName || activeUser.username || 'Người dùng';
      const trigger = el('button', 'hsr-vtkt-account-trigger');
      trigger.type = 'button';
      trigger.setAttribute('aria-expanded', String(headerMenuOpen));
      trigger.setAttribute('aria-label', 'Mở menu tài khoản');

      const avCircle = el('span', 'hsr-vtkt-avatar-circle');
      renderAvatarVisual(avCircle, activeUser.avatarUrl, displayName);
      trigger.appendChild(avCircle);
      trigger.appendChild(el('span', undefined, displayName));

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        activeProfilePopup = null;
        activeKebabKey = null;
        headerMenuOpen = !headerMenuOpen;
        render();
      });

      accountWrap.appendChild(trigger);
      renderHeaderMenu(accountWrap);
      headerInner.appendChild(accountWrap);
    }

    header.appendChild(headerInner);
    rootEl.appendChild(header);

    // 2. Main Body
    const main = el('main', 'hsr-vtkt-main');

    // Body toolbar: "Hòm thư hỗ trợ" + "Quay lại mô phỏng" + "Tạo yêu cầu mới"
    const bodyBar = el('div', 'hsr-vtkt-body-toolbar');
    const brand = el('div', 'hsr-vtkt-brand');
    const brandTitle = el('span', 'hsr-vtkt-brand-title');
    const mailSlot = el('span');
    mountFilledIcon(mailSlot, 'mail');
    brandTitle.appendChild(mailSlot);
    brandTitle.appendChild(el('span', undefined, 'Hòm thư hỗ trợ'));
    brand.appendChild(brandTitle);
    brand.appendChild(
      el('span', 'hsr-vtkt-role-inline', `(${role === 'admin' ? 'Admin' : 'Người dùng'})`)
    );
    bodyBar.appendChild(brand);

    const actions = el('div', 'hsr-vtkt-actions');
    const backBtn = el('button', 'hsr-vtkt-btn');
    backBtn.type = 'button';
    const backSlot = el('span');
    mountFilledIcon(backSlot, 'back');
    backBtn.appendChild(backSlot);
    backBtn.appendChild(el('span', undefined, 'Quay lại mô phỏng'));
    backBtn.addEventListener('click', onBackToApp);
    actions.appendChild(backBtn);

    const newBtn = el('button', 'hsr-vtkt-btn is-active');
    newBtn.type = 'button';
    newBtn.disabled = Boolean(schemaMissing);
    const plusSlot = el('span');
    mountFilledIcon(plusSlot, 'plus');
    newBtn.appendChild(plusSlot);
    newBtn.appendChild(el('span', undefined, 'Tạo yêu cầu mới'));
    newBtn.addEventListener('click', openCreateTicketModal);
    actions.appendChild(newBtn);

    bodyBar.appendChild(actions);
    main.appendChild(bodyBar);

    if (schemaMissing) {
      const warnBox = el('div', 'hsr-vtkt-banner');
      const left = el('div', 'hsr-vtkt-banner-left');
      const wSlot = el('span');
      mountFilledIcon(wSlot, 'warning');
      left.appendChild(wSlot);
      const textWrap = el('div');
      textWrap.appendChild(el('strong', undefined, 'Dịch vụ hòm thư hỗ trợ tạm thời gián đoạn: '));
      textWrap.appendChild(
        el(
          'span',
          undefined,
          `${schemaMissing} Vui lòng liên hệ quản trị viên hệ thống hoặc thử tải lại sau.`
        )
      );
      left.appendChild(textWrap);
      warnBox.appendChild(left);

      const retryBtn = el('button', 'hsr-vtkt-btn is-sm', 'Kiểm tra lại');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => void loadTickets());
      warnBox.appendChild(retryBtn);
      main.appendChild(warnBox);
    }

    if (errorBanner) {
      const errBox = el('div', 'hsr-vtkt-banner');
      const left = el('div', 'hsr-vtkt-banner-left');
      const eSlot = el('span');
      mountFilledIcon(eSlot, 'error');
      left.appendChild(eSlot);
      left.appendChild(el('span', undefined, errorBanner));
      errBox.appendChild(left);
      main.appendChild(errBox);
    }

    const filteredTickets =
      statusFilter === 'all' ? tickets : tickets.filter((t) => t.status === statusFilter);
    const selectedTicket =
      filteredTickets.find((t) => t.id === selectedId) ||
      tickets.find((t) => t.id === selectedId) ||
      null;

    const grid = el('div', 'hsr-vtkt-grid');

    // Left panel: Ticket list
    const leftPanel = el('section', 'hsr-vtkt-panel');
    const leftHead = el('div', 'hsr-vtkt-panel-head');
    leftHead.appendChild(
      el(
        'h2',
        'hsr-vtkt-panel-title',
        `${role === 'admin' ? 'Tất cả yêu cầu' : 'Yêu cầu của tôi'} (${filteredTickets.length})`
      )
    );
    const refreshBtn = el('button', 'hsr-vtkt-btn is-sm', loading ? 'Đang tải...' : 'Làm mới');
    refreshBtn.type = 'button';
    refreshBtn.disabled = loading;
    refreshBtn.addEventListener('click', () => void loadTickets());
    leftHead.appendChild(refreshBtn);
    leftPanel.appendChild(leftHead);

    const leftBody = el('div', 'hsr-vtkt-panel-body');

    if (loading) {
      const spinWrap = el('div', 'hsr-vtkt-empty');
      const spinSlot = el('div');
      mountSpin(spinSlot, 'medium');
      spinWrap.appendChild(spinSlot);
      leftBody.appendChild(spinWrap);
    } else if (filteredTickets.length === 0) {
      const emptyBox = el('div', 'hsr-vtkt-empty');
      emptyBox.appendChild(el('span', undefined, 'Chưa có yêu cầu hỗ trợ nào.'));
      if (!schemaMissing) {
        const firstBtn = el('button', 'hsr-vtkt-btn');
        firstBtn.type = 'button';
        const pSlot = el('span');
        mountFilledIcon(pSlot, 'plus');
        firstBtn.appendChild(pSlot);
        firstBtn.appendChild(el('span', undefined, 'Tạo yêu cầu đầu tiên'));
        firstBtn.addEventListener('click', openCreateTicketModal);
        emptyBox.appendChild(firstBtn);
      }
      leftBody.appendChild(emptyBox);
    } else {
      const list = el('div', 'hsr-vtkt-list');
      for (const item of filteredTickets) {
        const isSelected = selectedTicket?.id === item.id;
        const card = el('div', `hsr-vtkt-item${isSelected ? ' is-selected' : ''}`);
        card.setAttribute('role', 'button');
        card.tabIndex = 0;
        card.addEventListener('click', () => {
          selectedId = item.id;
          activeProfilePopup = null;
          headerMenuOpen = false;
          activeKebabKey = null;
          editingReplyId = null;
          editReplyError = null;
          render();
        });
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectedId = item.id;
            activeProfilePopup = null;
            headerMenuOpen = false;
            activeKebabKey = null;
            editingReplyId = null;
            editReplyError = null;
            render();
          }
        });

        const topRow = el('div', 'hsr-vtkt-item-top');
        topRow.appendChild(el('span', 'hsr-vtkt-code', item.ticket_code));
        const itemBadgeWrap = el('div', 'hsr-vtkt-detail-badges');
        if (item.statusLocked) {
          const lockIconSlot = el('span', 'hsr-vtkt-badge');
          lockIconSlot.title = 'Đã khóa tình trạng';
          mountFilledIcon(lockIconSlot, 'lock');
          itemBadgeWrap.appendChild(lockIconSlot);
        }
        itemBadgeWrap.appendChild(
          el('span', `hsr-vtkt-badge is-status-${item.status}`, STATUS_LABEL[item.status])
        );
        topRow.appendChild(itemBadgeWrap);
        card.appendChild(topRow);

        card.appendChild(el('div', 'hsr-vtkt-subject', item.subject));

        const metaRow = el('div', 'hsr-vtkt-meta');
        metaRow.appendChild(
          el('span', undefined, `${CATEGORY_LABEL[item.category]} - ${item.replies.length} phản hồi`)
        );
        metaRow.appendChild(el('span', undefined, formatDateTime(item.updated_at)));
        card.appendChild(metaRow);

        const creatorProfile = resolveCreatorFromTicket(item, activeUser);
        const creatorRow = el('div', 'hsr-vtkt-creator-row');
        creatorRow.appendChild(el('span', undefined, 'Người gửi:'));
        creatorRow.appendChild(
          createCreatorBubbleButton(
            creatorProfile,
            `Thông tin của ${creatorProfile.fullName || creatorProfile.username}`
          )
        );
        creatorRow.appendChild(
          el(
            'span',
            undefined,
            `${creatorProfile.fullName || creatorProfile.username} (${creatorProfile.username})`
          )
        );
        card.appendChild(creatorRow);

        list.appendChild(card);
      }
      leftBody.appendChild(list);
    }

    leftPanel.appendChild(leftBody);
    grid.appendChild(leftPanel);

    // Right panel: Ticket detail
    const rightPanel = el('section', 'hsr-vtkt-panel');
    const rightBody = el('div', 'hsr-vtkt-panel-body');

    if (!selectedTicket) {
      const emptyRight = el('div', 'hsr-vtkt-empty');
      emptyRight.appendChild(
        el('span', undefined, 'Chọn một yêu cầu bên trái để xem chi tiết và phản hồi.')
      );
      rightBody.appendChild(emptyRight);
    } else {
      const detailHead = el('div', 'hsr-vtkt-detail-head');
      const detailLeft = el('div');

      const badgeRow = el('div', 'hsr-vtkt-detail-badges');
      badgeRow.appendChild(
        el(
          'span',
          'hsr-vtkt-code',
          `${selectedTicket.ticket_code} - ${CATEGORY_LABEL[selectedTicket.category]} - `
        )
      );
      badgeRow.appendChild(
        el(
          'span',
          `hsr-vtkt-badge is-status-${selectedTicket.status}`,
          STATUS_LABEL[selectedTicket.status]
        )
      );
      detailLeft.appendChild(badgeRow);
      detailLeft.appendChild(el('h2', 'hsr-vtkt-detail-title', selectedTicket.subject));

      const creatorProfile = resolveCreatorFromTicket(selectedTicket, activeUser);
      const senderLine = el('div', 'hsr-vtkt-creator-row');
      senderLine.appendChild(el('span', undefined, 'Người gửi:'));
      senderLine.appendChild(
        createCreatorBubbleButton(
          creatorProfile,
          `Xem chi tiết ${creatorProfile.fullName || creatorProfile.username}`
        )
      );
      senderLine.appendChild(
        el(
          'span',
          undefined,
          `${creatorProfile.fullName || creatorProfile.username} (${creatorProfile.username})`
        )
      );
      detailLeft.appendChild(senderLine);

      const hasAdminReply = selectedTicket.replies.some((r) => r.author_role === 'admin');
      const isAdminTouched =
        Boolean(selectedTicket.adminTouched) ||
        selectedTicket.status === 'in_progress' ||
        selectedTicket.status === 'answered' ||
        hasAdminReply;
      const canModifyTicket =
        role === 'admin' || (selectedTicket.user_id === activeUser?.id && !isAdminTouched);

      if (role === 'normal' && isAdminTouched) {
        const lockNote = el(
          'div',
          'hsr-vtkt-code',
          'Quản trị viên đã thao tác trên yêu cầu này — không thể sửa hoặc xóa.'
        );
        lockNote.style.marginTop = '4px';
        detailLeft.appendChild(lockNote);
      }

      detailHead.appendChild(detailLeft);

      const detailActions = el('div', 'hsr-vtkt-actions');

      if (role === 'admin') {
        if (selectedTicket.statusLocked) {
          const lockIcon = el('span', 'hsr-vtkt-badge');
          lockIcon.title = 'Đã khóa tình trạng';
          lockIcon.setAttribute('aria-label', 'Đã khóa tình trạng');
          lockIcon.style.fontSize = '14px';
          mountFilledIcon(lockIcon, 'lock');
          detailActions.appendChild(lockIcon);
        }

        const statusSel = el('select', 'hsr-vtkt-select');
        statusSel.disabled = updatingStatus;
        statusSel.setAttribute('aria-label', 'Trạng thái yêu cầu');
        for (const [val, lbl] of Object.entries(STATUS_LABEL) as Array<[TicketStatus, string]>) {
          const opt = el('option', undefined, lbl);
          opt.value = val;
          opt.selected = selectedTicket.status === val;
          statusSel.appendChild(opt);
        }
        statusSel.addEventListener('change', () => {
          void handleStatusChange(selectedTicket.id, statusSel.value as TicketStatus);
        });
        detailActions.appendChild(statusSel);
      } else if (selectedTicket.statusLocked) {
        const lockedBtn = el('button', 'hsr-vtkt-btn is-sm');
        lockedBtn.type = 'button';
        lockedBtn.disabled = true;
        const lockSlot = el('span');
        mountFilledIcon(lockSlot, 'lock');
        lockedBtn.appendChild(lockSlot);
        lockedBtn.appendChild(el('span', undefined, 'Đã khóa tình trạng'));
        detailActions.appendChild(lockedBtn);
      } else if (selectedTicket.status !== 'closed') {
        const closeTicketBtn = el(
          'button',
          'hsr-vtkt-btn is-sm',
          updatingStatus ? 'Đang cập nhật...' : 'Đóng yêu cầu'
        );
        closeTicketBtn.type = 'button';
        closeTicketBtn.disabled = updatingStatus;
        closeTicketBtn.addEventListener('click', () => {
          void handleStatusChange(selectedTicket.id, 'closed');
        });
        detailActions.appendChild(closeTicketBtn);
      } else {
        const reopenBtn = el(
          'button',
          'hsr-vtkt-btn is-sm',
          updatingStatus ? 'Đang cập nhật...' : 'Mở lại yêu cầu'
        );
        reopenBtn.type = 'button';
        reopenBtn.disabled = updatingStatus;
        reopenBtn.addEventListener('click', () => {
          void handleStatusChange(selectedTicket.id, 'open');
        });
        detailActions.appendChild(reopenBtn);
      }

      if (canModifyTicket) {
        const isLocked = Boolean(selectedTicket.statusLocked);
        detailActions.appendChild(
          createKebabMenu({
            menuKey: `ticket:${selectedTicket.id}`,
            ariaLabel: 'Tùy chọn yêu cầu',
            onEdit: () => openEditTicketModal(selectedTicket),
            extraItems:
              role === 'admin'
                ? [
                    {
                      icon: isLocked ? 'unlock' : 'lock',
                      label: updatingLock
                        ? 'Đang cập nhật...'
                        : isLocked
                          ? 'Mở khóa tình trạng'
                          : 'Khóa tình trạng',
                      disabled: updatingLock,
                      title: isLocked
                        ? 'Mở khóa để người dùng có thể thay đổi hoặc mở lại tình trạng yêu cầu'
                        : 'Khóa tình trạng để người dùng không thể tự đóng hoặc mở lại yêu cầu',
                      onClick: () => {
                        void handleToggleStatusLock(selectedTicket.id, !isLocked);
                      },
                    },
                    {
                      icon: 'history',
                      label: 'Lịch sử trò chuyện',
                      title: 'Xem nhật ký thao tác và trao đổi giữa người dùng và quản trị viên',
                      onClick: () => {
                        openTicketLogsModal(selectedTicket);
                      },
                    },
                  ]
                : undefined,
            onDelete: () => {
              deleteConfirmTarget = { kind: 'ticket', ticket: selectedTicket };
              deleteTargetError = null;
              render();
            },
          })
        );
      }
      detailHead.appendChild(detailActions);

      rightBody.appendChild(detailHead);
      rightBody.appendChild(el('div', 'hsr-vtkt-desc', selectedTicket.description));
      rightBody.appendChild(el('div', 'hsr-vtkt-divider'));
      rightBody.appendChild(
        el(
          'h3',
          'hsr-vtkt-section-title',
          `Trao đổi & Phản hồi (${selectedTicket.replies.length})`
        )
      );

      if (selectedTicket.replies.length === 0) {
        const noRep = el('p', 'hsr-vtkt-code', 'Chưa có phản hồi nào.');
        noRep.style.margin = '0 0 12px';
        rightBody.appendChild(noRep);
      } else {
        const repList = el('div', 'hsr-vtkt-replies');
        for (const rep of selectedTicket.replies) {
          const isAdminReply = rep.author_role === 'admin';
          const repCard = el('div', `hsr-vtkt-reply${isAdminReply ? ' is-admin' : ''}`);
          const repHead = el('div', 'hsr-vtkt-reply-head');

          const authorWrap = el('div', 'hsr-vtkt-reply-author');
          if (rep.author_id === creatorProfile.id) {
            authorWrap.appendChild(
              createCreatorBubbleButton(
                creatorProfile,
                `Thông tin của ${creatorProfile.fullName || rep.author_name}`
              )
            );
          }
          authorWrap.appendChild(el('span', undefined, rep.author_name));
          authorWrap.appendChild(
            el('span', 'hsr-vtkt-role-inline', `(${isAdminReply ? 'Admin' : 'Người dùng'})`)
          );
          repHead.appendChild(authorWrap);
          const canModifyReply =
            role === 'admin' ||
            (rep.author_id === activeUser?.id && selectedTicket.status !== 'closed');
          const wasEdited =
            Boolean(rep.updated_at && rep.created_at) &&
            Math.abs(
              new Date(rep.updated_at as string).getTime() - new Date(rep.created_at).getTime()
            ) > 2000;

          const repRight = el('div', 'hsr-vtkt-reply-head-right');
          repRight.appendChild(
            el(
              'span',
              'hsr-vtkt-code',
              `${formatDateTime(rep.created_at)}${wasEdited ? ' - Đã chỉnh sửa' : ''}`
            )
          );
          if (canModifyReply) {
            repRight.appendChild(
              createKebabMenu({
                menuKey: `reply:${rep.id}`,
                ariaLabel: 'Tùy chọn phản hồi',
                onEdit: () => {
                  editingReplyId = rep.id;
                  editReplyText = rep.message;
                  editReplyError = null;
                  render();
                },
                onDelete: () => {
                  deleteConfirmTarget = {
                    kind: 'reply',
                    ticketId: selectedTicket.id,
                    reply: rep,
                  };
                  deleteTargetError = null;
                  render();
                },
              })
            );
          }
          repHead.appendChild(repRight);
          repCard.appendChild(repHead);

          if (editingReplyId === rep.id) {
            const editForm = el('form', 'hsr-vtkt-reply-edit-form');
            const editArea = el('textarea', 'hsr-vtkt-textarea');
            editArea.id = 'hsr-tkt-reply-edit-input';
            editArea.rows = 3;
            editArea.maxLength = 4000;
            editArea.value = editReplyText;
            editArea.disabled = savingReplyEdit;
            editArea.addEventListener('input', () => {
              editReplyText = editArea.value;
            });
            editForm.appendChild(editArea);

            if (editReplyError) {
              editForm.appendChild(el('div', 'hsr-vtkt-reply-edit-error', editReplyError));
            }

            const editFoot = el('div', 'hsr-vtkt-reply-edit-actions');
            const cancelEditBtn = el('button', 'hsr-vtkt-btn is-sm', 'Hủy');
            cancelEditBtn.type = 'button';
            cancelEditBtn.disabled = savingReplyEdit;
            cancelEditBtn.addEventListener('click', () => {
              editingReplyId = null;
              editReplyText = '';
              editReplyError = null;
              render();
            });

            const saveEditBtn = el('button', 'hsr-vtkt-btn is-sm is-active');
            saveEditBtn.type = 'submit';
            saveEditBtn.disabled = savingReplyEdit;
            if (savingReplyEdit) {
              const spinSlot = el('span');
              mountSpin(spinSlot, 'small');
              saveEditBtn.appendChild(spinSlot);
              saveEditBtn.appendChild(el('span', undefined, 'Đang lưu...'));
            } else {
              saveEditBtn.textContent = 'Lưu thay đổi';
            }

            editForm.addEventListener('submit', (e) => {
              e.preventDefault();
              void handleSaveReplyEdit(selectedTicket.id, rep.id);
            });

            editFoot.appendChild(cancelEditBtn);
            editFoot.appendChild(saveEditBtn);
            editForm.appendChild(editFoot);
            repCard.appendChild(editForm);
          } else {
            repCard.appendChild(el('div', 'hsr-vtkt-reply-body', rep.message));
          }
          repList.appendChild(repCard);
        }
        rightBody.appendChild(repList);
      }

      if (role === 'admin' || selectedTicket.status !== 'closed') {
        const repForm = el('form', 'hsr-vtkt-reply-form');
        const repArea = el('textarea', 'hsr-vtkt-textarea');
        repArea.id = 'hsr-tkt-reply-input';
        repArea.rows = 3;
        repArea.maxLength = 4000;
        repArea.placeholder = 'Nhập nội dung phản hồi...';
        repArea.value = replyText;
        repArea.disabled = replying;
        repArea.addEventListener('input', () => {
          replyText = repArea.value;
          sendBtn.disabled = replying || !replyText.trim();
        });

        const sendRow = el('div', 'hsr-vtkt-reply-actions');
        const sendBtn = el('button', 'hsr-vtkt-btn');
        sendBtn.type = 'submit';
        sendBtn.disabled = replying || !replyText.trim();
        if (replying) {
          const spinSlot = el('span');
          mountSpin(spinSlot, 'small');
          sendBtn.appendChild(spinSlot);
          sendBtn.appendChild(el('span', undefined, 'Đang gửi...'));
        } else {
          const msgSlot = el('span');
          mountFilledIcon(msgSlot, 'message');
          sendBtn.appendChild(msgSlot);
          sendBtn.appendChild(el('span', undefined, 'Gửi phản hồi'));
        }
        sendRow.appendChild(sendBtn);

        repForm.addEventListener('submit', (e) => {
          e.preventDefault();
          void handleSendReply();
        });

        repForm.appendChild(repArea);
        repForm.appendChild(sendRow);
        rightBody.appendChild(repForm);
      } else {
        const closedHint = el(
          'p',
          'hsr-vtkt-code',
          selectedTicket.statusLocked
            ? 'Yêu cầu đã được đóng và khóa tình trạng bởi quản trị viên.'
            : 'Yêu cầu đã được đóng. Nhấn "Mở lại yêu cầu" ở góc trên để tiếp tục trao đổi.'
        );
        closedHint.style.margin = '10px 0 0';
        rightBody.appendChild(closedHint);
      }
    }

    rightPanel.appendChild(rightBody);
    grid.appendChild(rightPanel);
    main.appendChild(grid);
    rootEl.appendChild(main);

    renderTicketFormModal(rootEl, {
      isOpen: ticketModalMode !== null,
      title:
        ticketModalMode === 'edit' ? 'Chỉnh sửa yêu cầu hỗ trợ' : 'Tạo yêu cầu hỗ trợ mới',
      submitLabel: ticketModalMode === 'edit' ? 'Lưu thay đổi' : 'Gửi yêu cầu',
      loadingLabel: ticketModalMode === 'edit' ? 'Đang lưu...' : 'Đang gửi...',
      isBusy: submittingTicket,
      errorMsg: ticketFormError,
      subjectValue: formSubject,
      categoryValue: formCategory,
      descValue: formDesc,
      onSubjectInput: (v) => {
        formSubject = v;
      },
      onCategoryChange: (v) => {
        formCategory = v;
      },
      onDescInput: (v) => {
        formDesc = v;
      },
      onClose: () => {
        ticketModalMode = null;
        editingTicketId = null;
        ticketFormError = null;
        render();
      },
      onSubmit: (e) => void handleTicketFormSubmit(e),
    });

    renderDeleteTargetModal(rootEl);
    renderTicketLogsModal(rootEl);
    renderEditProfileModal(rootEl);
    renderProfilePopup(rootEl);

    container.appendChild(rootEl);

    const nextPanels = Array.from(
      container.querySelectorAll<HTMLElement>('.hsr-vtkt-panel-body')
    );
    nextPanels.forEach((panel, idx) => {
      if (idx === 1 && scrollRepliesToBottom) {
        panel.scrollTop = panel.scrollHeight;
      } else if (typeof prevPanelScrolls[idx] === 'number') {
        panel.scrollTop = prevPanelScrolls[idx];
      }
    });
    scrollRepliesToBottom = false;

    if (focusedState) {
      const nextFocused = document.getElementById(focusedState.id) as
        | (HTMLElement & {
            setSelectionRange?: (start: number, end: number) => void;
            value?: string;
          })
        | null;
      if (nextFocused) {
        nextFocused.focus({ preventScroll: true });
        if (
          typeof focusedState.selectionStart === 'number' &&
          typeof focusedState.selectionEnd === 'number' &&
          typeof nextFocused.setSelectionRange === 'function'
        ) {
          try {
            nextFocused.setSelectionRange(
              focusedState.selectionStart,
              focusedState.selectionEnd
            );
          } catch {
            // Ignore elements without text selection support
          }
        }
      }
    }
  };

  const handleGlobalClick = () => {
    if (activeProfilePopup || headerMenuOpen || activeKebabKey) {
      activeProfilePopup = null;
      headerMenuOpen = false;
      activeKebabKey = null;
      render();
    }
  };
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (activeKebabKey) {
        activeKebabKey = null;
        render();
      } else if (headerMenuOpen) {
        headerMenuOpen = false;
        render();
      } else if (activeProfilePopup) {
        activeProfilePopup = null;
        render();
      } else if (deleteConfirmTarget && !deletingTarget) {
        deleteConfirmTarget = null;
        deleteTargetError = null;
        render();
      } else if (editingReplyId && !savingReplyEdit) {
        editingReplyId = null;
        editReplyText = '';
        editReplyError = null;
        render();
      } else if (editProfileOpen && !savingProfile) {
        editProfileOpen = false;
        editError = null;
        render();
      } else if (ticketModalMode && !submittingTicket) {
        ticketModalMode = null;
        editingTicketId = null;
        ticketFormError = null;
        render();
      }
    }
  };

  const handleVisibilitySync = () => {
    if (document.visibilityState === 'visible') {
      void syncTicketsLive();
    }
  };
  const handleWindowFocusSync = () => {
    void syncTicketsLive();
  };

  window.addEventListener('click', handleGlobalClick);
  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('focus', handleWindowFocusSync);
  window.addEventListener('online', handleWindowFocusSync);
  document.addEventListener('visibilitychange', handleVisibilitySync);

  render();
  void loadTickets();
  const syncTimerId = window.setInterval(() => {
    void syncTicketsLive();
  }, 1500);

  return () => {
    destroyed = true;
    window.clearInterval(syncTimerId);
    window.removeEventListener('click', handleGlobalClick);
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('focus', handleWindowFocusSync);
    window.removeEventListener('online', handleWindowFocusSync);
    document.removeEventListener('visibilitychange', handleVisibilitySync);
    unmountWidgets();
    container.innerHTML = '';
  };
}
