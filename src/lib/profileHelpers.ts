import type { AuthenticatedUserProfile } from './supabase';

export async function compressImageFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Vui lòng chọn tệp hình ảnh hợp lệ.');
  }
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh đã chọn.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Không thể xử lý tệp ảnh đã chọn.'));
    el.src = rawUrl;
  });

  const targetSize = 128;
  const canvas = document.createElement('canvas');
  canvas.width = targetSize;
  canvas.height = targetSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
  }

  const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const sx = Math.max(0, Math.floor(((img.naturalWidth || img.width) - side) / 2));
  const sy = Math.max(0, Math.floor(((img.naturalHeight || img.height) - side) / 2));
  ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

  return canvas.toDataURL('image/jpeg', 0.82);
}

export async function saveUserProfile(payload: {
  fullName: string;
  avatarUrl: string;
}): Promise<AuthenticatedUserProfile> {
  const res = await fetch('/api/auth/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    error?: string;
    user?: AuthenticatedUserProfile;
  };
  if (!res.ok || !data.user) {
    throw new Error(data.error || 'Không thể cập nhật hồ sơ.');
  }
  return data.user;
}

export async function unlinkUserProvider(
  provider: 'google' | 'zalo'
): Promise<AuthenticatedUserProfile> {
  const res = await fetch('/api/auth/unlink-provider', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify({ provider }),
  });
  const data = (await res.json()) as {
    error?: string;
    user?: AuthenticatedUserProfile;
  };
  if (!res.ok || !data.user) {
    throw new Error(data.error || 'Không thể hủy liên kết tài khoản.');
  }
  return data.user;
}

export async function startUserAccountLink(
  provider: 'google' | 'zalo',
  opts: { phone?: string; returnTo: '/' | '/tickets' }
): Promise<string> {
  const res = await fetch('/api/auth/oauth/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify({
      provider,
      intent: 'link',
      returnTo: opts.returnTo,
      ...(opts.phone ? { phone: opts.phone } : {}),
    }),
  });
  const data = (await res.json()) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Không thể bắt đầu tích hợp tài khoản.');
  }
  return data.url;
}
