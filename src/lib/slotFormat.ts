/**
 * Utility functions for formatting and evaluating Demo Slot values in IST (Asia/Kolkata).
 */

/**
 * Extract clean YYYY-MM-DD date key without UTC midnight off-by-one shifts.
 */
export function toSlotDateKey(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  if (dateInput instanceof Date) {
    if (isNaN(dateInput.getTime())) return '';
    return dateInput.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  const str = String(dateInput).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})T/);
  if (isoMatch && str.endsWith('T00:00:00.000Z')) {
    return isoMatch[1];
  }
  const d = new Date(str);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function formatSlotTime(timeStr?: string | null): string {
  if (!timeStr) return '';
  const trimmed = timeStr.trim();
  if (
    trimmed.includes('AM') ||
    trimmed.includes('PM') ||
    trimmed.includes('am') ||
    trimmed.includes('pm')
  ) {
    return trimmed;
  }
  const parts = trimmed.split(':');
  if (parts.length >= 2) {
    const h = parseInt(parts[0], 10);
    const m = parts[1];
    if (!isNaN(h)) {
      const ampm = h >= 12 ? 'pm' : 'am';
      const formattedH = h % 12 || 12;
      return `${formattedH}:${m} ${ampm}`;
    }
  }
  return trimmed;
}

export function formatSlotDate(dateStr?: string | Date | null): string {
  const key = toSlotDateKey(dateStr);
  if (!key) return '';
  const [y, m, d] = key.split('-').map(Number);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return '';
  const localDate = new Date(y, m - 1, d);
  return localDate.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getSlotModeIcon(mode?: string | null): string {
  if (!mode) return '💻';
  const lower = mode.toLowerCase();
  if (lower.includes('virtual') || lower.includes('meeting') || lower.includes('meet')) return '💻';
  if (lower.includes('in-person') || lower.includes('campus') || lower.includes('visit')) return '🏫';
  if (lower.includes('unsure')) return '❓';
  return '📞';
}

/**
 * Parse a Demo Slot date & time as an epoch timestamp in IST (+05:30).
 */
export function getDemoSlotTimestampIST(dateInput?: string | Date | null, timeStr?: string | null): number | null {
  const dateKey = toSlotDateKey(dateInput);
  if (!dateKey) return null;

  let hhmm = '23:59:59';
  if (timeStr && timeStr.trim()) {
    const clean = timeStr.trim();
    const hhmmMatch = clean.match(/^(\d{1,2}):(\d{2})/);
    if (hhmmMatch) {
      let h = parseInt(hhmmMatch[1], 10);
      const min = hhmmMatch[2];
      if (clean.toLowerCase().includes('pm') && h < 12) h += 12;
      if (clean.toLowerCase().includes('am') && h === 12) h = 0;
      hhmm = `${String(h).padStart(2, '0')}:${min}:00`;
    }
  }

  const parsed = new Date(`${dateKey}T${hhmm}+05:30`).getTime();
  return isNaN(parsed) ? null : parsed;
}

/**
 * True when demoStatus represents an active scheduled/rescheduled/follow-up demo.
 */
export function isActiveScheduledDemoStatus(demoStatus?: string | null): boolean {
  const ds = (demoStatus || '').toLowerCase().trim();
  return ds === 'scheduled' || ds === 'rescheduled' || ds === 'followup_scheduled';
}

export function formatDateTimeIST(input?: string | Date | null): string {
  if (!input) return '';
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '';
  return (
    d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    }) + ' IST'
  );
}

/**
 * True when an active scheduled/rescheduled/follow-up demo's IST slot time has passed without completion/cancellation.
 */
export function isDemoOverdue(
  dateInput?: string | Date | null,
  timeStr?: string | null,
  demoStatus?: string | null,
  leadStatus?: string | null
): boolean {
  const ls = (leadStatus || '').toLowerCase();
  if (ls === 'won' || ls === 'lost') return false;
  if (!isActiveScheduledDemoStatus(demoStatus)) return false;
  const ts = getDemoSlotTimestampIST(dateInput, timeStr);
  if (ts === null) return false;
  return ts < Date.now();
}

export function isDemoTodayIST(dateInput?: string | Date | null, demoStatus?: string | null): boolean {
  if (!isActiveScheduledDemoStatus(demoStatus)) return false;
  const key = toSlotDateKey(dateInput);
  if (!key) return false;
  const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return key === todayIST;
}

/**
 * True when an active scheduled/rescheduled/follow-up demo's IST slot time is from now onwards.
 */
export function isDemoUpcomingIST(
  dateInput?: string | Date | null,
  timeStr?: string | null,
  demoStatus?: string | null,
  leadStatus?: string | null
): boolean {
  const ls = (leadStatus || '').toLowerCase();
  if (ls === 'won' || ls === 'lost') return false;
  if (!isActiveScheduledDemoStatus(demoStatus)) return false;
  const ts = getDemoSlotTimestampIST(dateInput, timeStr);
  if (ts === null) return false;
  return ts >= Date.now();
}

/**
 * Compare two demo slots chronologically in IST, keeping unscheduled leads (null)
 * at the bottom regardless of ascending or descending sort direction.
 */
export function compareDemoSlots(
  aDate?: string | Date | null,
  aTime?: string | null,
  bDate?: string | Date | null,
  bTime?: string | null,
  direction: 'asc' | 'desc' = 'asc'
): number {
  const aTs = getDemoSlotTimestampIST(aDate, aTime);
  const bTs = getDemoSlotTimestampIST(bDate, bTime);
  if (aTs === null && bTs === null) return 0;
  if (aTs === null) return 1;
  if (bTs === null) return -1;
  return direction === 'asc' ? aTs - bTs : bTs - aTs;
}

export function getSlotSortKey(dateInput?: string | Date | null, timeStr?: string | null): string {
  const dateKey = toSlotDateKey(dateInput);
  if (!dateKey) return '9999-99-99 99:99';
  const ts = getDemoSlotTimestampIST(dateKey, timeStr);
  return ts !== null ? String(ts).padStart(16, '0') : `${dateKey} 99:99`;
}

/**
 * Only permit safe HTTP/HTTPS URLs for external meeting links (blocks javascript:/data: XSS schemes).
 */
export function sanitizeHttpUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = String(url).trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}
