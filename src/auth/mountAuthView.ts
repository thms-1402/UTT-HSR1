import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Spin } from 'antd';
import {
  CheckCircleFilled,
  CloseCircleFilled,
  ExclamationCircleFilled,
  EyeFilled,
  EyeInvisibleFilled,
  IdcardFilled,
  InfoCircleFilled,
  LockFilled,
  PhoneFilled,
  SafetyCertificateFilled,
} from '@ant-design/icons';
import logoColourised from '../../logo_utt/colourised.webp';
import facilitiesImage from '../../images/facilities.jpg';
import googleLogo from '../../images/logo_auth/Google.webp';
import zaloLogo from '../../images/logo_auth/Zalo.png';
import { setInMemoryAccessToken, signOutAll } from '../lib/supabase';
import './auth.css';

export interface MountAuthViewOptions {
  container: HTMLElement;
  mode: 'auth' | 'callback';
  onAuthenticated: () => void;
}

type OAuthProvider = 'google' | 'zalo';
type AuthTab = 'signin' | 'signup';
type SignupStep = 'oauth' | 'create-password' | 'link-account';
type NoticeKind = 'info' | 'warning' | 'error' | 'success';

interface NoticeState {
  kind: NoticeKind;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface PendingOAuthProfile {
  provider: OAuthProvider;
  name: string;
  email: string;
  avatar: string;
}

interface PendingLinkOffer {
  registeredProvider: OAuthProvider;
  targetProvider: OAuthProvider;
  username: string;
}

interface CallbackResult {
  status?:
    | 'authenticated'
    | 'needs_password'
    | 'no_account'
    | 'already_registered'
    | 'link_conflict';
  provider?: OAuthProvider;
  redirectTo?: string;
  accessToken?: string;
  profile?: PendingOAuthProfile;
  error?: string;
}

const inflightCallbackRequests = new Map<string, Promise<CallbackResult>>();

async function callCallbackOnce(code: string, state: string): Promise<CallbackResult> {
  const key = `${code}:${state}`;
  const existing = inflightCallbackRequests.get(key);
  if (existing) {
    return existing;
  }

  const requestPromise = fetch('/api/auth/oauth/callback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ code, state }),
  })
    .then(async (res) => {
      const data = (await res.json().catch(() => ({}))) as CallbackResult;
      if (!res.ok && !data.error) {
        data.error = 'Không thể hoàn tất xác thực OAuth.';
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

function providerLabel(provider?: string | null): string {
  return provider === 'zalo' ? 'Zalo' : 'Google';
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
    if (iconName === 'google' || iconName === 'zalo') {
      slot.classList.add('hsr-vauth-provider-slot');
      const img = el('img', 'hsr-vauth-provider-icon');
      img.src = iconName === 'google' ? googleLogo : zaloLogo;
      img.alt = '';
      img.setAttribute('aria-hidden', 'true');
      slot.appendChild(img);
      return;
    }

    const iconMap: Record<string, React.ReactElement> = {
      phone: React.createElement(PhoneFilled),
      idcard: React.createElement(IdcardFilled),
      lock: React.createElement(LockFilled),
      safety: React.createElement(SafetyCertificateFilled),
      check: React.createElement(CheckCircleFilled),
      close: React.createElement(CloseCircleFilled),
      exclamation: React.createElement(ExclamationCircleFilled),
      info: React.createElement(InfoCircleFilled),
      eye: React.createElement(EyeFilled),
      eyeOff: React.createElement(EyeInvisibleFilled),
    };
    const iconEl = iconMap[iconName];
    if (iconEl) {
      mountNode(slot, iconEl);
    }
  };

  const search = new URLSearchParams(window.location.search);
  const rawStep = search.get('step');
  let activeTab: AuthTab = search.get('tab') === 'signup' ? 'signup' : 'signin';
  let signupStep: SignupStep =
    rawStep === 'create-password'
      ? 'create-password'
      : rawStep === 'link-account'
        ? 'link-account'
        : 'oauth';
  let pendingProfile: PendingOAuthProfile | null = null;
  let pendingLinkOffer: PendingLinkOffer | null = null;
  let callbackIsLinkConflict = false;
  let callbackReturnTo = '';
  let linkChoice: 'yes' | 'no' | null = null;
  let linkPhoneVal = '';
  let notice: NoticeState | null = null;
  const queryTempToken = (search.get('temp_token') || '').trim();
  let loadingAction:
    | 'none'
    | 'password'
    | 'oauth-google'
    | 'oauth-zalo'
    | 'signup-complete'
    | 'link-skip'
    | 'callback' = mode === 'callback' || Boolean(queryTempToken) ? 'callback' : 'none';

  // Read initial redirect notice if navigated from callback
  const queryError = search.get('error');
  const queryNotice = search.get('notice');
  const queryProviderLabel = providerLabel(search.get('provider'));
  if (mode === 'auth') {
    if (queryError === 'no_account') {
      notice = {
        kind: 'error',
        text: `Tài khoản ${queryProviderLabel} này chưa được đăng ký. Hệ thống không cho phép đăng nhập bằng ${queryProviderLabel} khi chưa có tài khoản.`,
        actionLabel: 'Chuyển sang Đăng ký',
        onAction: () => {
          void switchTab('signup');
        },
      };
    } else if (queryError === 'expired') {
      notice = {
        kind: 'warning',
        text: 'Phiên xác thực OAuth đã hết hạn. Vui lòng thực hiện lại.',
      };
    } else if (queryNotice === 'already_registered') {
      notice = {
        kind: 'info',
        text: `Tài khoản ${queryProviderLabel} này đã được đăng ký trước đó. Vui lòng đăng nhập bên dưới.`,
      };
    } else if (queryTempToken) {
      notice = {
        kind: 'info',
        text: 'Đang kiểm tra và kích hoạt phiên tài khoản tạm thời...',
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
    if (tab === 'signup' && (step === 'create-password' || step === 'link-account')) {
      params.set('step', step);
    }
    window.history.replaceState(null, '', `/auth?${params.toString()}`);
  };

  const checkPendingLinkOffer = async (silent = false) => {
    try {
      const res = await fetch('/api/auth/link-pending', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        pending?: boolean;
        registeredProvider?: OAuthProvider;
        targetProvider?: OAuthProvider;
        username?: string;
      };
      if (destroyed) return;
      if (data.pending && data.registeredProvider && data.targetProvider) {
        pendingLinkOffer = {
          registeredProvider: data.registeredProvider === 'zalo' ? 'zalo' : 'google',
          targetProvider: data.targetProvider === 'zalo' ? 'zalo' : 'google',
          username: data.username || '',
        };
        signupStep = 'link-account';
      } else {
        pendingLinkOffer = null;
        if (signupStep === 'link-account' && !silent) {
          notice = {
            kind: 'warning',
            text: 'Phiên tích hợp tài khoản đã hết hạn. Vui lòng đăng nhập bằng tài khoản bạn vừa tạo.',
          };
        }
        signupStep = 'oauth';
        updateAuthUrl('signup', 'oauth');
      }
      render();
    } catch {
      if (!destroyed && !silent) {
        signupStep = 'oauth';
        render();
      }
    }
  };

  const checkPendingSignup = async (silent = false) => {
    try {
      const res = await fetch('/api/auth/oauth/pending', {
        method: 'GET',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as {
        pending?: boolean;
        profile?: PendingOAuthProfile;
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
            text: 'Phiên xác thực đã hết hạn. Vui lòng xác thực lại để tiếp tục đăng ký.',
          };
        }
        signupStep = 'oauth';
      }
      render();
    } catch {
      if (!destroyed && !silent) {
        signupStep = 'oauth';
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
      if (!pendingProfile) {
        await checkPendingLinkOffer(true);
      }
      updateAuthUrl('signup', signupStep);
    } else {
      updateAuthUrl('signin');
      render();
    }
  };

  const startOAuth = async (
    provider: OAuthProvider,
    intent: 'signin' | 'signup' | 'link',
    phone?: string
  ) => {
    if (loadingAction !== 'none') return;
    loadingAction = provider === 'google' ? 'oauth-google' : 'oauth-zalo';
    notice = null;
    render();

    try {
      const res = await fetch('/api/auth/oauth/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          provider,
          intent,
          ...(typeof phone === 'string' && phone.trim() ? { phone: phone.trim() } : {}),
        }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || `Không thể khởi tạo liên kết ${providerLabel(provider)}.`);
      }
      window.location.assign(data.url);
    } catch (err) {
      if (destroyed) return;
      loadingAction = 'none';
      notice = {
        kind: 'error',
        text: err instanceof Error ? err.message : `Không thể kết nối ${providerLabel(provider)}.`,
      };
      render();
    }
  };

  const createOAuthButtons = (intent: 'signin' | 'signup'): HTMLElement => {
    const isBusy = loadingAction !== 'none';
    const stack = el('div', 'hsr-vauth-oauth-stack');
    const providers: Array<{
      id: OAuthProvider;
      label: string;
      loadingText: string;
    }> = [
      {
        id: 'google',
        label: intent === 'signin' ? 'Đăng nhập bằng Google' : 'Tiếp tục với Google',
        loadingText: 'Đang chuyển tới Google...',
      },
      {
        id: 'zalo',
        label: intent === 'signin' ? 'Đăng nhập bằng Zalo' : 'Tiếp tục với Zalo',
        loadingText: 'Đang chuyển tới Zalo...',
      },
    ];

    for (const item of providers) {
      const btn = el('button', 'hsr-vauth-btn');
      btn.type = 'button';
      btn.disabled = isBusy;
      const isThisLoading =
        (item.id === 'google' && loadingAction === 'oauth-google') ||
        (item.id === 'zalo' && loadingAction === 'oauth-zalo');

      if (isThisLoading) {
        const spinSlot = el('span');
        mountSpin(spinSlot, 'small');
        btn.appendChild(spinSlot);
        btn.appendChild(el('span', undefined, item.loadingText));
      } else {
        const iconSlot = el('span');
        mountFilledIcon(iconSlot, item.id);
        btn.appendChild(iconSlot);
        btn.appendChild(el('span', undefined, item.label));
      }

      btn.addEventListener('click', () => {
        void startOAuth(item.id, intent);
      });
      stack.appendChild(btn);
    }

    return stack;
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
        r.render(React.createElement(visible ? EyeInvisibleFilled : EyeFilled));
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

  const renderSignInPanel = (panel: HTMLElement) => {
    const isBusy = loadingAction !== 'none';

    const form = el('form', 'hsr-vauth-form');
    form.noValidate = false;

    form.appendChild(
      createInputRow({
        id: 'hsr-signin-identifier',
        label: 'Số điện thoại, Gmail hoặc tên đăng nhập',
        type: 'text',
        value: phoneSignInVal,
        placeholder: '0912345678, ten@gmail.com hoặc temp-...',
        autoComplete: 'username',
        iconName: 'idcard',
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
            identifier: phoneSignInVal,
            password: passwordSignInVal,
          }),
        });
        const data = (await res.json()) as {
          error?: string;
          accessToken?: string;
        };
        if (!res.ok || !data.accessToken) {
          throw new Error(data.error || 'Thông tin đăng nhập hoặc mật khẩu không chính xác.');
        }

        setInMemoryAccessToken(data.accessToken);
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

    panel.appendChild(createOAuthButtons('signin'));
  };

  const renderSignUpOAuthStep = (panel: HTMLElement) => {
    const stepsBox = el('div', 'hsr-vauth-steps');
    const ol = el('ol');
    ol.appendChild(el('li', undefined, 'Xác thực danh tính qua Google hoặc Zalo.'));
    ol.appendChild(
      el(
        'li',
        undefined,
        'Tạo mật khẩu đăng nhập (Zalo nhập thêm Số điện thoại; Google tự động dùng Gmail của bạn).'
      )
    );
    stepsBox.appendChild(ol);
    panel.appendChild(stepsBox);

    panel.appendChild(createOAuthButtons('signup'));
  };

  const renderCreatePasswordStep = (panel: HTMLElement) => {
    const isBusy = loadingAction !== 'none';
    const isZaloProvider = pendingProfile?.provider === 'zalo';

    if (pendingProfile) {
      const oauthCard = el('div', 'hsr-vauth-oauth-card');
      if (pendingProfile.avatar) {
        const avatar = el('img', 'hsr-vauth-oauth-avatar');
        avatar.src = pendingProfile.avatar;
        avatar.alt = pendingProfile.name;
        oauthCard.appendChild(avatar);
      }
      const meta = el('div', 'hsr-vauth-oauth-meta');
      const displayLabel = pendingProfile.email
        ? `${pendingProfile.name} (${pendingProfile.email})`
        : pendingProfile.name;
      meta.appendChild(el('div', 'hsr-vauth-oauth-name', displayLabel));
      const badge = el('div', 'hsr-vauth-oauth-badge');
      const checkSlot = el('span');
      mountFilledIcon(checkSlot, 'check');
      badge.appendChild(checkSlot);
      badge.appendChild(
        el('span', undefined, `Đã xác thực ${providerLabel(pendingProfile.provider)}`)
      );
      meta.appendChild(badge);
      oauthCard.appendChild(meta);
      panel.appendChild(oauthCard);
    }

    const form = el('form', 'hsr-vauth-form');

    if (isZaloProvider) {
      form.appendChild(
        createInputRow({
          id: 'hsr-signup-phone',
          label: 'Số điện thoại',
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
    }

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
            ...(isZaloProvider ? { phone: phoneSignUpVal } : {}),
            password: passwordSignUpVal,
            confirmPassword: confirmPasswordVal,
          }),
        });
        const data = (await res.json()) as {
          status?: string;
          registeredProvider?: OAuthProvider;
          targetProvider?: OAuthProvider;
          username?: string;
          accessToken?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Không thể hoàn tất đăng ký tài khoản.');
        }

        if (data.status === 'needs_link_offer' && data.targetProvider) {
          loadingAction = 'none';
          pendingProfile = null;
          pendingLinkOffer = {
            registeredProvider: data.registeredProvider === 'zalo' ? 'zalo' : 'google',
            targetProvider: data.targetProvider === 'zalo' ? 'zalo' : 'google',
            username: data.username || phoneSignUpVal,
          };
          linkChoice = null;
          linkPhoneVal = '';
          signupStep = 'link-account';
          notice = null;
          updateAuthUrl('signup', 'link-account');
          render();
          return;
        }

        if (data.accessToken) {
          setInMemoryAccessToken(data.accessToken);
          if (!destroyed) {
            onAuthenticated();
          }
          return;
        }

        loadingAction = 'none';
        activeTab = 'signin';
        phoneSignInVal = data.username || phoneSignUpVal;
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
    const resetLink = el('button', 'hsr-vauth-link-btn', 'Hủy và chọn tài khoản khác');
    resetLink.type = 'button';
    resetLink.disabled = isBusy;
    resetLink.addEventListener('click', async () => {
      await signOutAll();
      if (destroyed) return;
      pendingProfile = null;
      signupStep = 'oauth';
      notice = null;
      updateAuthUrl('signup', 'oauth');
      render();
    });
    hint.appendChild(resetLink);
    panel.appendChild(hint);
  };

  const renderLinkAccountStep = (panel: HTMLElement) => {
    const isBusy = loadingAction !== 'none';
    const targetProvider: OAuthProvider =
      pendingLinkOffer?.targetProvider === 'zalo' ? 'zalo' : 'google';
    const isLinkingZalo = targetProvider === 'zalo';

    if (!pendingLinkOffer) {
      const box = el('div', 'hsr-vauth-callback-box');
      const spinSlot = el('div');
      mountSpin(spinSlot, 'medium');
      box.appendChild(spinSlot);
      panel.appendChild(box);
      return;
    }

    const form = el('form', 'hsr-vauth-form');

    const radioGroup = el('div', 'hsr-vauth-radio-group');
    radioGroup.setAttribute('role', 'radiogroup');
    radioGroup.setAttribute(
      'aria-label',
      isLinkingZalo
        ? 'Bạn có muốn tích hợp với tài khoản Zalo không?'
        : 'Bạn có muốn tích hợp với tài khoản Google không?'
    );

    const phoneSlot = el('div');

    const renderRadioOption = (val: 'yes' | 'no', labelText: string): HTMLLabelElement => {
      const optionLabel = el(
        'label',
        `hsr-vauth-radio-option${linkChoice === val ? ' is-selected' : ''}`
      );
      const radioInput = el('input', 'hsr-vauth-radio-input');
      radioInput.type = 'radio';
      radioInput.name = 'hsr-link-account-choice';
      radioInput.value = val;
      radioInput.checked = linkChoice === val;
      radioInput.disabled = isBusy;
      radioInput.addEventListener('change', () => {
        linkChoice = val;
        if (notice?.kind === 'error') {
          notice = null;
        }
        render();
      });

      optionLabel.appendChild(radioInput);
      optionLabel.appendChild(el('span', undefined, labelText));
      return optionLabel;
    };

    radioGroup.appendChild(renderRadioOption('yes', 'Có'));
    radioGroup.appendChild(renderRadioOption('no', 'Không'));
    form.appendChild(radioGroup);

    if (isLinkingZalo && linkChoice === 'yes') {
      phoneSlot.appendChild(
        createInputRow({
          id: 'hsr-link-zalo-phone',
          label: 'Số điện thoại',
          type: 'tel',
          value: linkPhoneVal,
          placeholder: 'Ví dụ: 0912345678',
          autoComplete: 'tel',
          iconName: 'phone',
          disabled: isBusy,
          onInput: (val) => {
            linkPhoneVal = val;
          },
        })
      );
      form.appendChild(phoneSlot);
    }

    const continueBtn = el('button', 'hsr-vauth-btn');
    continueBtn.type = 'submit';
    continueBtn.disabled = isBusy;

    const isOAuthBusy =
      loadingAction === 'oauth-google' || loadingAction === 'oauth-zalo';
    if (loadingAction === 'link-skip') {
      const spinSlot = el('span');
      mountSpin(spinSlot, 'small');
      continueBtn.appendChild(spinSlot);
      continueBtn.appendChild(el('span', undefined, 'Đang đăng nhập...'));
    } else if (isOAuthBusy) {
      const spinSlot = el('span');
      mountSpin(spinSlot, 'small');
      continueBtn.appendChild(spinSlot);
      continueBtn.appendChild(
        el(
          'span',
          undefined,
          isLinkingZalo ? 'Đang chuyển tới Zalo...' : 'Đang chuyển tới Google...'
        )
      );
    } else {
      continueBtn.textContent = 'Tiếp tục';
    }
    form.appendChild(continueBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (loadingAction !== 'none') return;

      if (!linkChoice) {
        notice = {
          kind: 'error',
          text: 'Vui lòng chọn Có hoặc Không trước khi tiếp tục.',
        };
        render();
        return;
      }

      if (linkChoice === 'no') {
        loadingAction = 'link-skip';
        notice = null;
        render();

        try {
          const res = await fetch('/api/auth/link-skip', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            cache: 'no-store',
          });
          const data = (await res.json()) as {
            accessToken?: string;
            error?: string;
          };
          if (!res.ok || !data.accessToken) {
            throw new Error(data.error || 'Không thể hoàn tất đăng nhập.');
          }
          setInMemoryAccessToken(data.accessToken);
          if (!destroyed) {
            onAuthenticated();
          }
        } catch (err) {
          if (destroyed) return;
          loadingAction = 'none';
          notice = {
            kind: 'error',
            text: err instanceof Error ? err.message : 'Không thể hoàn tất đăng nhập.',
          };
          render();
        }
        return;
      }

      if (isLinkingZalo && !linkPhoneVal.trim()) {
        notice = {
          kind: 'error',
          text: 'Vui lòng nhập số điện thoại trước khi tích hợp với Zalo.',
        };
        render();
        return;
      }

      await startOAuth(targetProvider, 'link', isLinkingZalo ? linkPhoneVal : undefined);
    });

    panel.appendChild(form);
  };

  const renderCallbackView = (main: HTMLElement) => {
    const title = el('h1', 'hsr-vauth-title', 'Xác thực tài khoản');
    main.appendChild(title);

    const panel = el('div', 'hsr-vauth-panel');
    if (notice) {
      panel.appendChild(renderNotice(notice));
      const row = el('div', 'hsr-vauth-btn-row');
      if (callbackIsLinkConflict) {
        const backToLink = el(
          'button',
          'hsr-vauth-btn',
          callbackReturnTo ? 'Quay lại ứng dụng' : 'Quay lại tích hợp'
        );
        backToLink.type = 'button';
        backToLink.addEventListener('click', () => {
          window.location.assign(
            callbackReturnTo || '/auth?tab=signup&step=link-account'
          );
        });
        row.appendChild(backToLink);
      }

      if (!callbackReturnTo) {
        const backSignin = el('button', 'hsr-vauth-btn', 'Về trang Đăng nhập');
        backSignin.type = 'button';
        backSignin.addEventListener('click', () => {
          window.location.assign('/auth?tab=signin');
        });
        row.appendChild(backSignin);
      }

      if (!callbackIsLinkConflict) {
        const goSignup = el('button', 'hsr-vauth-btn', 'Chuyển sang Đăng ký');
        goSignup.type = 'button';
        goSignup.addEventListener('click', () => {
          window.location.assign('/auth?tab=signup');
        });
        row.appendChild(goSignup);
      }
      panel.appendChild(row);
    } else {
      const box = el('div', 'hsr-vauth-callback-box');
      const spinSlot = el('div');
      mountSpin(spinSlot, 'large');
      box.appendChild(spinSlot);
      box.appendChild(
        el('p', 'hsr-vauth-hint', 'Đang kiểm tra và xác thực thông tin tài khoản...')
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

    const main = el('main', `hsr-vauth-main${isCallback ? '' : ' has-visual'}`);
    if (isCallback) {
      document.title = 'Xác thực tài khoản';
      renderCallbackView(main);
    } else {
      const visualCol = el('div', 'hsr-vauth-visual');
      const facilityImg = el('img', 'hsr-vauth-visual-img');
      facilityImg.src = facilitiesImage;
      facilityImg.alt = 'Cơ sở vật chất Trường Đại học Công nghệ Giao thông Vận tải';
      visualCol.appendChild(facilityImg);
      main.appendChild(visualCol);

      const contentCol = el('div', 'hsr-vauth-content');
      const isCreatePassword = activeTab === 'signup' && signupStep === 'create-password';
      const isLinkAccount = activeTab === 'signup' && signupStep === 'link-account';
      const targetLinkProvider: OAuthProvider =
        pendingLinkOffer?.targetProvider === 'zalo' ? 'zalo' : 'google';

      const headingText = isCreatePassword
        ? 'Tạo mật khẩu'
        : isLinkAccount
          ? targetLinkProvider === 'zalo'
            ? 'Tích hợp với tài khoản Zalo'
            : 'Tích hợp với tài khoản Google'
          : activeTab === 'signup'
            ? 'Đăng ký'
            : 'Đăng nhập';
      document.title = headingText;

      if (isCreatePassword) {
        const isZalo = pendingProfile?.provider === 'zalo';
        contentCol.appendChild(el('h1', 'hsr-vauth-title', headingText));
        contentCol.appendChild(
          el(
            'p',
            'hsr-vauth-subtitle',
            isZalo
              ? 'Nhập số điện thoại và tạo mật khẩu cho tài khoản mới.'
              : 'Tài khoản sử dụng Gmail đã xác thực làm tên đăng nhập. Hãy tạo mật khẩu mới.'
          )
        );
      } else if (isLinkAccount) {
        contentCol.appendChild(el('h1', 'hsr-vauth-title', headingText));
        contentCol.appendChild(
          el(
            'p',
            'hsr-vauth-subtitle',
            targetLinkProvider === 'zalo'
              ? 'Bạn có muốn tích hợp với tài khoản Zalo không?'
              : 'Bạn có muốn tích hợp với tài khoản Google không?'
          )
        );
      } else {
        contentCol.appendChild(renderTabsRow());
      }

      const panel = el('div', 'hsr-vauth-panel');
      if (notice) {
        panel.appendChild(renderNotice(notice));
      }

      if (activeTab === 'signin') {
        renderSignInPanel(panel);
      } else if (signupStep === 'create-password') {
        renderCreatePasswordStep(panel);
      } else if (signupStep === 'link-account') {
        renderLinkAccountStep(panel);
      } else {
        renderSignUpOAuthStep(panel);
      }

      contentCol.appendChild(panel);
      main.appendChild(contentCol);
    }

    rootEl.appendChild(main);
    container.appendChild(rootEl);
  };

  // Run initial lifecycle
  render();

  if (mode === 'callback') {
    const params = new URLSearchParams(window.location.search);
    const oauthErr = params.get('error') || params.get('error_description');
    const code = params.get('code') || '';
    const state = params.get('state') || '';

    if (oauthErr || !code || !state) {
      loadingAction = 'none';
      notice = {
        kind: 'error',
        text: oauthErr
          ? `OAuth trả về lỗi: ${oauthErr}`
          : 'Thiếu mã xác thực từ nhà cung cấp. Vui lòng thử đăng nhập hoặc đăng ký lại.',
      };
      render();
    } else {
      void (async () => {
        try {
          const result = await callCallbackOnce(code, state);
          if (destroyed) return;

          if (result.status === 'authenticated' && result.accessToken) {
            setInMemoryAccessToken(result.accessToken);
            if (!destroyed) {
              if (result.redirectTo === '/tickets' || result.redirectTo === '/') {
                window.location.replace(result.redirectTo);
              } else {
                onAuthenticated();
              }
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

          const pQuery = result.provider ? `&provider=${result.provider}` : '';
          if (result.status === 'no_account') {
            window.location.replace(`/auth?tab=signin&error=no_account${pQuery}`);
            return;
          }

          if (result.status === 'already_registered') {
            window.location.replace(`/auth?tab=signin&notice=already_registered${pQuery}`);
            return;
          }

          if (result.status === 'link_conflict') {
            callbackIsLinkConflict = true;
            callbackReturnTo = result.redirectTo || '';
            throw new Error(
              result.error || 'Tài khoản liên kết đã được sử dụng. Vui lòng thử tài khoản khác.'
            );
          }

          throw new Error(result.error || 'Xác thực không thành công.');
        } catch (err) {
          if (destroyed) return;
          loadingAction = 'none';
          notice = {
            kind: 'error',
            text: err instanceof Error ? err.message : 'Không thể xử lý phản hồi xác thực.',
          };
          render();
        }
      })();
    }
  } else if (mode === 'auth' && queryTempToken) {
    void (async () => {
      try {
        const res = await fetch('/api/auth/temp-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ token: queryTempToken }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          status?: string;
          error?: string;
        };
        if (destroyed) return;
        if (!res.ok || data.status !== 'authenticated') {
          throw new Error(data.error || 'Không thể kích hoạt phiên tài khoản tạm thời.');
        }
        onAuthenticated();
      } catch (err) {
        if (destroyed) return;
        loadingAction = 'none';
        notice = {
          kind: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Liên kết phiên tài khoản tạm thời không hợp lệ hoặc đã hết hạn.',
        };
        render();
      }
    })();
  } else if (activeTab === 'signup' && signupStep === 'create-password') {
    void checkPendingSignup(false);
  } else if (activeTab === 'signup' && signupStep === 'link-account') {
    void checkPendingLinkOffer(false);
  }

  return () => {
    destroyed = true;
    unmountWidgetRoots();
    container.innerHTML = '';
  };
}
