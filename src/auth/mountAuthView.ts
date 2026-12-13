import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Spin } from 'antd';
import {
  CheckCircleFilled,
  CloseCircleFilled,
  ExclamationCircleFilled,
  EyeFilled,
  EyeInvisibleFilled,
  InfoCircleFilled,
  LockFilled,
  MessageFilled,
  PhoneFilled,
  SafetyCertificateFilled,
} from '@ant-design/icons';
import logoColourised from '../../logo_utt/colourised.webp';
import {
  completeSupabaseOtpSession,
  setSupabaseSessionTokens,
  signOutAll,
} from '../lib/supabase';
import './auth.css';

export interface MountAuthViewOptions {
  container: HTMLElement;
  mode: 'auth' | 'callback';
  onAuthenticated: () => void;
}

type AuthTab = 'signin' | 'signup';
type SignupStep = 'zalo' | 'create-password';
type NoticeKind = 'info' | 'warning' | 'error' | 'success';

interface NoticeState {
  kind: NoticeKind;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface PendingZaloProfile {
  zaloName: string;
  zaloAvatar: string;
}

interface CallbackResult {
  status?: 'authenticated' | 'needs_password' | 'no_account' | 'already_registered';
  tokenHash?: string;
  profile?: PendingZaloProfile;
  error?: string;
}

const inflightCallbackRequests = new Map<string, Promise<CallbackResult>>();

async function callCallbackOnce(code: string, state: string): Promise<CallbackResult> {
  const key = `${code}:${state}`;
  const existing = inflightCallbackRequests.get(key);
  if (existing) {
    return existing;
  }

  const requestPromise = fetch('/api/auth/zalo/callback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ code, state }),
  })
    .then(async (res) => {
      const data = (await res.json().catch(() => ({}))) as CallbackResult;
      if (!res.ok && !data.error) {
        data.error = 'Không thể hoàn tất xác thực Zalo.';
      }
      return data;
    })
    .finally(() => {
      window.setTimeout(() => {
        inflightCallbackRequests.delete(key);
      }, 15000);
    });

  inflightCallbackRequests.set(key, requestPromise);
  return requestPromise;
}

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

export function mountAuthView(options: MountAuthViewOptions): () => void {
  const { container, mode, onAuthenticated } = options;
  const activeRoots: Root[] = [];
  let destroyed = false;

  const unmountWidgetRoots = () => {
    while (activeRoots.length > 0) {
      const r = activeRoots.pop();
      r?.unmount();
    }
  };

  const mountNode = (slot: HTMLElement, element: React.ReactElement) => {
    const r = createRoot(slot);
    r.render(element);
    activeRoots.push(r);
  };

  const mountSpin = (slot: HTMLElement, size: 'small' | 'medium' | 'large' = 'small') => {
    slot.className = 'hsr-vauth-spin-slot';
    mountNode(slot, React.createElement(Spin, { size }));
  };

  const mountFilledIcon = (slot: HTMLElement, iconName: string) => {
    const iconMap: Record<string, React.ReactElement> = {
      phone: React.createElement(PhoneFilled),
      lock: React.createElement(LockFilled),
      safety: React.createElement(SafetyCertificateFilled),
      check: React.createElement(CheckCircleFilled),
      close: React.createElement(CloseCircleFilled),
      exclamation: React.createElement(ExclamationCircleFilled),
      info: React.createElement(InfoCircleFilled),
      eye: React.createElement(EyeFilled),
      eyeOff: React.createElement(EyeInvisibleFilled),
      message: React.createElement(MessageFilled),
    };
    const iconEl = iconMap[iconName];
    if (iconEl) {
      mountNode(slot, iconEl);
    }
  };

  const search = new URLSearchParams(window.location.search);
  let activeTab: AuthTab = search.get('tab') === 'signup' ? 'signup' : 'signin';
  let signupStep: SignupStep =
    search.get('step') === 'create-password' ? 'create-password' : 'zalo';
  let pendingProfile: PendingZaloProfile | null = null;
  let notice: NoticeState | null = null;
  let loadingAction: 'none' | 'password' | 'zalo' | 'signup-complete' | 'callback' =
    mode === 'callback' ? 'callback' : 'none';

  // Read initial redirect notice if navigated from callback
  const queryError = search.get('error');
  const queryNotice = search.get('notice');
  if (mode === 'auth') {
    if (queryError === 'no_account') {
      notice = {
        kind: 'error',
        text: 'Tài khoản Zalo này chưa được đăng ký. Hệ thống không cho phép đăng nhập bằng Zalo khi chưa có tài khoản.',
        actionLabel: 'Chuyển sang Đăng ký',
        onAction: () => {
          void switchTab('signup');
        },
      };
    } else if (queryError === 'expired') {
      notice = {
        kind: 'warning',
        text: 'Phiên xác thực Zalo đã hết hạn. Vui lòng thực hiện lại.',
      };
    } else if (queryNotice === 'already_registered') {
      notice = {
        kind: 'info',
        text: 'Tài khoản Zalo này đã được đăng ký trước đó. Vui lòng đăng nhập bên dưới.',
      };
    }
  }

  let phoneSignInVal = '';
  let passwordSignInVal = '';
  let phoneSignUpVal = '';
  let passwordSignUpVal = '';
  let confirmPasswordVal = '';

  const updateAuthUrl = (tab: AuthTab, step?: SignupStep) => {
    const params = new URLSearchParams();
    params.set('tab', tab);
    if (tab === 'signup' && step === 'create-password') {
      params.set('step', 'create-password');
    }
    window.history.replaceState(null, '', `/auth?${params.toString()}`);
  };

  const checkPendingSignup = async (silent = false) => {
    try {
      const res = await fetch('/api/auth/zalo/pending', {
        method: 'GET',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as {
        pending?: boolean;
        profile?: PendingZaloProfile;
      };
      if (destroyed) return;
      if (data.pending && data.profile) {
        pendingProfile = data.profile;
        signupStep = 'create-password';
      } else {
        pendingProfile = null;
        if (signupStep === 'create-password' && !silent) {
          notice = {
            kind: 'warning',
            text: 'Phiên xác thực Zalo đã hết hạn. Vui lòng xác thực lại với Zalo để tiếp tục đăng ký.',
          };
        }
        signupStep = 'zalo';
      }
      render();
    } catch {
      if (!destroyed && !silent) {
        signupStep = 'zalo';
        render();
      }
    }
  };

  const switchTab = async (tab: AuthTab) => {
    if (loadingAction !== 'none') return;
    activeTab = tab;
    notice = null;
    if (tab === 'signup') {
      await checkPendingSignup(true);
      updateAuthUrl('signup', signupStep);
    } else {
      updateAuthUrl('signin');
      render();
    }
  };

  const startZaloOAuth = async (intent: 'signin' | 'signup') => {
    if (loadingAction !== 'none') return;
    loadingAction = 'zalo';
    notice = null;
    render();

    try {
      const res = await fetch('/api/auth/zalo/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ intent }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Không thể khởi tạo liên kết Zalo OAuth.');
      }
      window.location.assign(data.url);
    } catch (err) {
      if (destroyed) return;
      loadingAction = 'none';
      notice = {
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không thể kết nối Zalo OAuth.',
      };
      render();
    }
  };

  const createInputRow = (opts: {
    id: string;
    label: string;
    type: 'text' | 'tel' | 'password';
    value: string;
    placeholder: string;
    autoComplete: string;
    iconName: string;
    disabled: boolean;
    onInput: (val: string) => void;
  }): HTMLElement => {
    const field = el('div', 'hsr-vauth-field');
    const labelEl = el('label', 'hsr-vauth-label', opts.label);
    labelEl.htmlFor = opts.id;

    const wrap = el('div', 'hsr-vauth-input-wrap');
    const iconSlot = el('span', 'hsr-vauth-input-icon');
    mountFilledIcon(iconSlot, opts.iconName);

    const input = el('input', 'hsr-vauth-input');
    input.id = opts.id;
    input.type = opts.type;
    input.value = opts.value;
    input.placeholder = opts.placeholder;
    input.autocomplete = opts.autoComplete as AutoFill;
    input.disabled = opts.disabled;
    input.required = true;
    input.addEventListener('input', () => {
      opts.onInput(input.value);
    });

    wrap.appendChild(iconSlot);
    wrap.appendChild(input);

    if (opts.type === 'password') {
      let visible = false;
      const eyeBtn = el('button', 'hsr-vauth-eye-btn');
      eyeBtn.type = 'button';
      eyeBtn.setAttribute('aria-label', 'Hiện hoặc ẩn mật khẩu');
      eyeBtn.disabled = opts.disabled;

      const eyeRoots: Root[] = [];
      const syncEye = () => {
        while (eyeRoots.length > 0) eyeRoots.pop()?.unmount();
        eyeBtn.innerHTML = '';
        const r = createRoot(eyeBtn);
        r.render(
          React.createElement(visible ? EyeInvisibleFilled : EyeFilled)
        );
        eyeRoots.push(r);
        activeRoots.push(r);
      };
      syncEye();

      eyeBtn.addEventListener('click', () => {
        visible = !visible;
        input.type = visible ? 'text' : 'password';
        syncEye();
      });

      wrap.appendChild(eyeBtn);
    }

    field.appendChild(labelEl);
    field.appendChild(wrap);
    return field;
  };

  const renderNotice = (n: NoticeState): HTMLElement => {
    const box = el('div', `hsr-vauth-notice is-${n.kind}`);
    box.setAttribute('role', n.kind === 'error' ? 'alert' : 'status');

    const iconSlot = el('span', 'hsr-vauth-notice-icon');
    const iconName =
      n.kind === 'error'
        ? 'close'
        : n.kind === 'success'
          ? 'check'
          : n.kind === 'warning'
            ? 'exclamation'
            : 'info';
    mountFilledIcon(iconSlot, iconName);

    const body = el('div', 'hsr-vauth-notice-body');
    const textSpan = el('span', undefined, n.text);
    body.appendChild(textSpan);

    if (n.actionLabel && n.onAction) {
      body.appendChild(document.createTextNode(' '));
      const actionBtn = el('button', 'hsr-vauth-link-btn', n.actionLabel);
      actionBtn.type = 'button';
      actionBtn.addEventListener('click', n.onAction);
      body.appendChild(actionBtn);
    }

    box.appendChild(iconSlot);
    box.appendChild(body);
    return box;
  };

  const renderHeader = (isCallbackMode: boolean): HTMLElement => {
    const header = el('header', 'hsr-vauth-header');
    const inner = el('div', 'hsr-vauth-header-inner');

    const brand = el('a', 'hsr-vauth-brand');
    brand.href = '/auth';
    brand.addEventListener('click', (e) => {
      e.preventDefault();
      if (!isCallbackMode) {
        void switchTab('signin');
      } else {
        window.location.assign('/auth');
      }
    });

    const img = el('img', 'hsr-vauth-logo');
    img.src = logoColourised;
    img.alt = 'Logo UTT';
    brand.appendChild(img);
    brand.appendChild(el('span', undefined, 'UTT HSR'));
    inner.appendChild(brand);

    header.appendChild(inner);
    return header;
  };

  const renderTabsRow = (): HTMLElement => {
    const isBusy = loadingAction !== 'none';
    const row = el('div', 'hsr-vauth-tabs-row');
    row.setAttribute('role', 'tablist');
    row.setAttribute('aria-label', 'Chuyển chế độ xác thực');

    const signInTabBtn = el(
      'button',
      `hsr-vauth-tab-btn${activeTab === 'signin' ? ' is-active' : ''}`,
      'Đăng nhập'
    );
    signInTabBtn.type = 'button';
    signInTabBtn.disabled = isBusy;
    signInTabBtn.setAttribute('role', 'tab');
    signInTabBtn.setAttribute('aria-selected', String(activeTab === 'signin'));
    signInTabBtn.addEventListener('click', () => {
      void switchTab('signin');
    });

    const signUpTabBtn = el(
      'button',
      `hsr-vauth-tab-btn${activeTab === 'signup' ? ' is-active' : ''}`,
      'Đăng ký'
    );
    signUpTabBtn.type = 'button';
    signUpTabBtn.disabled = isBusy;
    signUpTabBtn.setAttribute('role', 'tab');
    signUpTabBtn.setAttribute('aria-selected', String(activeTab === 'signup'));
    signUpTabBtn.addEventListener('click', () => {
      void switchTab('signup');
    });

    row.appendChild(signInTabBtn);
    row.appendChild(signUpTabBtn);
    return row;
  };

  const renderFooter = (): HTMLElement => {
    const footer = el('footer', 'hsr-vauth-footer');
    const line1 = el('p', undefined, '© Trường Đại học Công nghệ Giao thông Vận tải (UTT)');
    const line2 = el('p');
    line2.appendChild(
      document.createTextNode('Hệ thống Mô phỏng Cảnh báo An toàn Đường sắt — Xác thực qua ')
    );

    const zaloLink = el('a', undefined, 'Zalo OAuth v4');
    zaloLink.href = 'https://developers.zalo.me/docs/social-api/tham-khao/user-access-token-v4';
    zaloLink.target = '_blank';
    zaloLink.rel = 'noreferrer';

    line2.appendChild(zaloLink);
    line2.appendChild(document.createTextNode(' & '));

    const sbText = el('span', undefined, 'Supabase');
    line2.appendChild(sbText);
    line2.appendChild(document.createTextNode('.'));

    footer.appendChild(line1);
    footer.appendChild(line2);
    return footer;
  };

  const renderSignInPanel = (panel: HTMLElement) => {
    const isBusy = loadingAction !== 'none';

    const form = el('form', 'hsr-vauth-form');
    form.noValidate = false;

    form.appendChild(
      createInputRow({
        id: 'hsr-signin-phone',
        label: 'Số điện thoại (Tên đăng nhập)',
        type: 'tel',
        value: phoneSignInVal,
        placeholder: 'Ví dụ: 0912345678',
        autoComplete: 'tel',
        iconName: 'phone',
        disabled: isBusy,
        onInput: (val) => {
          phoneSignInVal = val;
        },
      })
    );

    form.appendChild(
      createInputRow({
        id: 'hsr-signin-password',
        label: 'Mật khẩu',
        type: 'password',
        value: passwordSignInVal,
        placeholder: 'Nhập mật khẩu',
        autoComplete: 'current-password',
        iconName: 'lock',
        disabled: isBusy,
        onInput: (val) => {
          passwordSignInVal = val;
        },
      })
    );

    const submitBtn = el('button', 'hsr-vauth-btn');
    submitBtn.type = 'submit';
    submitBtn.disabled = isBusy;
    if (loadingAction === 'password') {
      const spinSlot = el('span');
      mountSpin(spinSlot, 'small');
      submitBtn.appendChild(spinSlot);
      submitBtn.appendChild(el('span', undefined, 'Đang đăng nhập...'));
    } else {
      submitBtn.textContent = 'Đăng nhập';
    }
    form.appendChild(submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (loadingAction !== 'none') return;

      loadingAction = 'password';
      notice = null;
      render();

      try {
        const res = await fetch('/api/auth/login-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            phone: phoneSignInVal,
            password: passwordSignInVal,
          }),
        });
        const data = (await res.json()) as {
          error?: string;
          session?: { access_token: string; refresh_token: string };
        };
        if (!res.ok || !data.session) {
          throw new Error(data.error || 'Số điện thoại hoặc mật khẩu không chính xác.');
        }

        await setSupabaseSessionTokens(
          data.session.access_token,
          data.session.refresh_token
        );
        if (!destroyed) {
          onAuthenticated();
        }
      } catch (err) {
        if (destroyed) return;
        loadingAction = 'none';
        notice = {
          kind: 'error',
          text: err instanceof Error ? err.message : 'Đăng nhập thất bại.',
        };
        render();
      }
    });

    panel.appendChild(form);

    const divider = el('div', 'hsr-vauth-divider');
    divider.appendChild(el('span', undefined, 'hoặc'));
    panel.appendChild(divider);

    const zaloBtn = el('button', 'hsr-vauth-btn');
    zaloBtn.type = 'button';
    zaloBtn.disabled = isBusy;
    if (loadingAction === 'zalo') {
      const spinSlot = el('span');
      mountSpin(spinSlot, 'small');
      zaloBtn.appendChild(spinSlot);
      zaloBtn.appendChild(el('span', undefined, 'Đang chuyển tới Zalo...'));
    } else {
      const iconSlot = el('span');
      mountFilledIcon(iconSlot, 'message');
      zaloBtn.appendChild(iconSlot);
      zaloBtn.appendChild(el('span', undefined, 'Đăng nhập bằng Zalo'));
    }
    zaloBtn.addEventListener('click', () => {
      void startZaloOAuth('signin');
    });
    panel.appendChild(zaloBtn);

    const hint = el('p', 'hsr-vauth-hint');
    hint.appendChild(
      document.createTextNode('Chỉ áp dụng cho tài khoản Zalo đã đăng ký. Chưa có tài khoản? ')
    );
    const goSignup = el('button', 'hsr-vauth-link-btn', 'Đăng ký ngay');
    goSignup.type = 'button';
    goSignup.addEventListener('click', () => {
      void switchTab('signup');
    });
    hint.appendChild(goSignup);
    panel.appendChild(hint);
  };

  const renderSignUpZaloStep = (panel: HTMLElement) => {
    const isBusy = loadingAction !== 'none';

    const stepsBox = el('div', 'hsr-vauth-steps');
    const ol = el('ol');
    ol.appendChild(el('li', undefined, 'Xác thực danh tính qua Zalo OAuth.'));
    ol.appendChild(el('li', undefined, 'Nhập số điện thoại (tên đăng nhập) và tạo mật khẩu mới.'));
    stepsBox.appendChild(ol);
    panel.appendChild(stepsBox);

    const zaloBtn = el('button', 'hsr-vauth-btn');
    zaloBtn.type = 'button';
    zaloBtn.disabled = isBusy;
    if (loadingAction === 'zalo') {
      const spinSlot = el('span');
      mountSpin(spinSlot, 'small');
      zaloBtn.appendChild(spinSlot);
      zaloBtn.appendChild(el('span', undefined, 'Đang chuyển tới Zalo...'));
    } else {
      const iconSlot = el('span');
      mountFilledIcon(iconSlot, 'message');
      zaloBtn.appendChild(iconSlot);
      zaloBtn.appendChild(el('span', undefined, 'Tiếp tục với Zalo'));
    }
    zaloBtn.addEventListener('click', () => {
      void startZaloOAuth('signup');
    });
    panel.appendChild(zaloBtn);

    const hint = el('p', 'hsr-vauth-hint');
    hint.appendChild(document.createTextNode('Đã có tài khoản? '));
    const goSignin = el('button', 'hsr-vauth-link-btn', 'Đăng nhập');
    goSignin.type = 'button';
    goSignin.addEventListener('click', () => {
      void switchTab('signin');
    });
    hint.appendChild(goSignin);
    panel.appendChild(hint);
  };

  const renderCreatePasswordStep = (panel: HTMLElement) => {
    const isBusy = loadingAction !== 'none';

    if (pendingProfile) {
      const zaloCard = el('div', 'hsr-vauth-zalo-card');
      if (pendingProfile.zaloAvatar) {
        const avatar = el('img', 'hsr-vauth-zalo-avatar');
        avatar.src = pendingProfile.zaloAvatar;
        avatar.alt = pendingProfile.zaloName;
        zaloCard.appendChild(avatar);
      }
      const meta = el('div', 'hsr-vauth-zalo-meta');
      meta.appendChild(el('div', 'hsr-vauth-zalo-name', pendingProfile.zaloName));
      const badge = el('div', 'hsr-vauth-zalo-badge');
      const checkSlot = el('span');
      mountFilledIcon(checkSlot, 'check');
      badge.appendChild(checkSlot);
      badge.appendChild(el('span', undefined, 'Đã xác thực Zalo'));
      meta.appendChild(badge);
      zaloCard.appendChild(meta);
      panel.appendChild(zaloCard);
    }

    const form = el('form', 'hsr-vauth-form');

    form.appendChild(
      createInputRow({
        id: 'hsr-signup-phone',
        label: 'Số điện thoại (Tên đăng nhập)',
        type: 'tel',
        value: phoneSignUpVal,
        placeholder: 'Ví dụ: 0912345678',
        autoComplete: 'tel',
        iconName: 'phone',
        disabled: isBusy,
        onInput: (val) => {
          phoneSignUpVal = val;
        },
      })
    );

    form.appendChild(
      createInputRow({
        id: 'hsr-signup-password',
        label: 'Tạo mật khẩu mới',
        type: 'password',
        value: passwordSignUpVal,
        placeholder: 'Tối thiểu 6 ký tự',
        autoComplete: 'new-password',
        iconName: 'lock',
        disabled: isBusy,
        onInput: (val) => {
          passwordSignUpVal = val;
        },
      })
    );

    form.appendChild(
      createInputRow({
        id: 'hsr-signup-confirm',
        label: 'Xác nhận mật khẩu',
        type: 'password',
        value: confirmPasswordVal,
        placeholder: 'Nhập lại mật khẩu',
        autoComplete: 'new-password',
        iconName: 'safety',
        disabled: isBusy,
        onInput: (val) => {
          confirmPasswordVal = val;
        },
      })
    );

    const submitBtn = el('button', 'hsr-vauth-btn');
    submitBtn.type = 'submit';
    submitBtn.disabled = isBusy;
    if (loadingAction === 'signup-complete') {
      const spinSlot = el('span');
      mountSpin(spinSlot, 'small');
      submitBtn.appendChild(spinSlot);
      submitBtn.appendChild(el('span', undefined, 'Đang tạo tài khoản...'));
    } else {
      submitBtn.textContent = 'Hoàn tất tạo tài khoản';
    }
    form.appendChild(submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (loadingAction !== 'none') return;

      if (passwordSignUpVal.length < 6) {
        notice = { kind: 'error', text: 'Mật khẩu phải có ít nhất 6 ký tự.' };
        render();
        return;
      }
      if (passwordSignUpVal !== confirmPasswordVal) {
        notice = { kind: 'error', text: 'Mật khẩu nhập lại không khớp.' };
        render();
        return;
      }

      loadingAction = 'signup-complete';
      notice = null;
      render();

      try {
        const res = await fetch('/api/auth/signup-complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            phone: phoneSignUpVal,
            password: passwordSignUpVal,
            confirmPassword: confirmPasswordVal,
          }),
        });
        const data = (await res.json()) as {
          status?: string;
          phone?: string;
          tokenHash?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Không thể hoàn tất đăng ký tài khoản.');
        }

        if (data.tokenHash) {
          await completeSupabaseOtpSession(data.tokenHash);
          if (!destroyed) {
            onAuthenticated();
          }
          return;
        }

        // Fallback if tokenHash wasn't returned: send user to sign-in tab with success message
        loadingAction = 'none';
        activeTab = 'signin';
        phoneSignInVal = data.phone || phoneSignUpVal;
        notice = {
          kind: 'success',
          text: `Đã tạo tài khoản thành công với tên đăng nhập ${phoneSignInVal}. Vui lòng đăng nhập.`,
        };
        updateAuthUrl('signin');
        render();
      } catch (err) {
        if (destroyed) return;
        loadingAction = 'none';
        notice = {
          kind: 'error',
          text: err instanceof Error ? err.message : 'Lỗi tạo tài khoản.',
        };
        render();
      }
    });

    panel.appendChild(form);

    const hint = el('p', 'hsr-vauth-hint');
    const resetLink = el('button', 'hsr-vauth-link-btn', 'Hủy và dùng tài khoản Zalo khác');
    resetLink.type = 'button';
    resetLink.disabled = isBusy;
    resetLink.addEventListener('click', async () => {
      await signOutAll();
      if (destroyed) return;
      pendingProfile = null;
      signupStep = 'zalo';
      notice = null;
      updateAuthUrl('signup', 'zalo');
      render();
    });
    hint.appendChild(resetLink);
    panel.appendChild(hint);
  };

  const renderCallbackView = (main: HTMLElement) => {
    const title = el('h1', 'hsr-vauth-title', 'Xác thực Zalo');
    const subtitle = el(
      'p',
      'hsr-vauth-subtitle',
      'Mô hình Cảnh báo An toàn Chạy tàu Đường sắt Tốc độ cao'
    );
    main.appendChild(title);
    main.appendChild(subtitle);

    const panel = el('div', 'hsr-vauth-panel');
    if (notice) {
      panel.appendChild(renderNotice(notice));
      const row = el('div', 'hsr-vauth-btn-row');
      const backSignin = el('button', 'hsr-vauth-btn', 'Về trang Đăng nhập');
      backSignin.type = 'button';
      backSignin.addEventListener('click', () => {
        window.location.assign('/auth?tab=signin');
      });

      const goSignup = el('button', 'hsr-vauth-btn', 'Chuyển sang Đăng ký');
      goSignup.type = 'button';
      goSignup.addEventListener('click', () => {
        window.location.assign('/auth?tab=signup');
      });

      row.appendChild(backSignin);
      row.appendChild(goSignup);
      panel.appendChild(row);
    } else {
      const box = el('div', 'hsr-vauth-callback-box');
      const spinSlot = el('div');
      mountSpin(spinSlot, 'large');
      box.appendChild(spinSlot);
      box.appendChild(
        el('p', 'hsr-vauth-hint', 'Đang kiểm tra tài khoản Zalo và đồng bộ với Supabase...')
      );
      panel.appendChild(box);
    }
    main.appendChild(panel);
  };

  const render = () => {
    if (destroyed) return;
    unmountWidgetRoots();
    container.innerHTML = '';

    const rootEl = el('div', 'hsr-vauth-root');
    const isCallback = mode === 'callback';
    rootEl.appendChild(renderHeader(isCallback));

    const main = el('main', 'hsr-vauth-main');
    if (isCallback) {
      document.title = 'Xác thực Zalo — UTT HSR';
      renderCallbackView(main);
    } else {
      const isCreatePassword = activeTab === 'signup' && signupStep === 'create-password';
      const headingText = isCreatePassword
        ? 'Tạo mật khẩu'
        : activeTab === 'signup'
          ? 'Đăng ký'
          : 'Đăng nhập';
      document.title = `${headingText} — Mô hình Cảnh báo An toàn Đường sắt`;

      main.appendChild(el('h1', 'hsr-vauth-title', headingText));
      main.appendChild(
        el(
          'p',
          'hsr-vauth-subtitle',
          isCreatePassword
            ? 'Nhập số điện thoại làm tên đăng nhập và tạo mật khẩu cho tài khoản mới.'
            : 'Mô hình Cảnh báo An toàn Chạy tàu Đường sắt Tốc độ cao.'
        )
      );

      if (!isCreatePassword) {
        main.appendChild(renderTabsRow());
      }

      const panel = el('div', 'hsr-vauth-panel');
      if (notice) {
        panel.appendChild(renderNotice(notice));
      }

      if (activeTab === 'signin') {
        renderSignInPanel(panel);
      } else if (signupStep === 'create-password') {
        renderCreatePasswordStep(panel);
      } else {
        renderSignUpZaloStep(panel);
      }

      main.appendChild(panel);
    }

    rootEl.appendChild(main);
    rootEl.appendChild(renderFooter());
    container.appendChild(rootEl);
  };

  // Run initial lifecycle
  render();

  if (mode === 'callback') {
    const params = new URLSearchParams(window.location.search);
    const zaloErr = params.get('error') || params.get('error_description');
    const code = params.get('code') || '';
    const state = params.get('state') || '';

    if (zaloErr || !code || !state) {
      loadingAction = 'none';
      notice = {
        kind: 'error',
        text: zaloErr
          ? `Zalo OAuth trả về lỗi: ${zaloErr}`
          : 'Thiếu mã xác thực từ Zalo. Vui lòng thử đăng nhập hoặc đăng ký lại.',
      };
      render();
    } else {
      void (async () => {
        try {
          const result = await callCallbackOnce(code, state);
          if (destroyed) return;

          if (result.status === 'authenticated' && result.tokenHash) {
            await completeSupabaseOtpSession(result.tokenHash);
            if (!destroyed) {
              onAuthenticated();
            }
            return;
          }

          if (result.status === 'needs_password') {
            window.history.replaceState(
              null,
              '',
              '/auth?tab=signup&step=create-password'
            );
            window.dispatchEvent(new PopStateEvent('popstate'));
            return;
          }

          if (result.status === 'no_account') {
            window.location.replace('/auth?tab=signin&error=no_account');
            return;
          }

          if (result.status === 'already_registered') {
            window.location.replace('/auth?tab=signin&notice=already_registered');
            return;
          }

          throw new Error(result.error || 'Xác thực Zalo không thành công.');
        } catch (err) {
          if (destroyed) return;
          loadingAction = 'none';
          notice = {
            kind: 'error',
            text: err instanceof Error ? err.message : 'Không thể xử lý phản hồi từ Zalo.',
          };
          render();
        }
      })();
    }
  } else if (activeTab === 'signup' && signupStep === 'create-password') {
    void checkPendingSignup(false);
  }

  return () => {
    destroyed = true;
    unmountWidgetRoots();
    container.innerHTML = '';
  };
}
