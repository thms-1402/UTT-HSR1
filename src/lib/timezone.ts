export const SITE_TIMEZONE = 'Asia/Ho_Chi_Minh';

export function formatDateTimeGmt7(
  iso?: string | null,
  options?: { includeSeconds?: boolean; emptyValue?: string; fallbackRaw?: boolean }
): string {
  const emptyValue = options?.emptyValue ?? '—';
  if (!iso) return emptyValue;

  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return options?.fallbackRaw ? iso : emptyValue;
  }

  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    ...(options?.includeSeconds ? { second: '2-digit' } : {}),
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false,
    timeZone: SITE_TIMEZONE,
  });
}

export function formatDateGmt7(
  iso?: string | null,
  options?: { emptyValue?: string; fallbackRaw?: boolean }
): string {
  const emptyValue = options?.emptyValue ?? '';
  if (!iso) return emptyValue;

  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return options?.fallbackRaw ? iso : emptyValue;
  }

  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: SITE_TIMEZONE,
  });
}

export function formatTimeGmt7(date: Date = new Date()): string {
  return date.toLocaleTimeString('vi-VN', {
    hour12: false,
    timeZone: SITE_TIMEZONE,
  });
}
