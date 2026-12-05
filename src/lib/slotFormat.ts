/**
 * Utility functions for formatting and evaluating Demo Slot values in IST (Asia/Kolkata).
 */

/**
 * Returns today's 00:00:00 IST (+05:30) as an ISO offset string for database/time filtering.
 */
export function getTodayMidnightISTIso(): string {
  const now = new Date();
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}T00:00:00+05:30`;
}

/**
 * Returns today's 00:00:00 IST epoch milliseconds and YYYY-MM-DD key.
 */
export function getTodayBoundsIST(): { dateKey: string; startMs: number; endMs: number } {
  const midnightIso = getTodayMidnightISTIso();
  const startMs = new Date(midnightIso).getTime();
  return {
    dateKey: midnightIso.slice(0, 10),
    startMs,
    endMs: startMs + 24 * 60 * 60 * 1000 - 1,
  };
}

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
 * Compact date+time in IST for table cells (e.g. "02 Dec 2026 • 01:39 pm").
 */
export function formatCompactDateTimeIST(input?: string | Date | null): string {
  const full = formatDateTimeIST(input);
  if (!full) return '';
  return full.replace(/\s+IST$/, '').replace(', ', ' • ');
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

export interface NormalizedWhatsAppPhone {
  digits: string;
  display: string;
  isValid: boolean;
  reason?: string;
}

const KNOWN_DIAL_CODES = ['971', '966', '974', '968', '965', '973', '977', '975', '880', '92', '94', '91', '65', '60', '44', '61', '1'];

/**
 * Normalize a lead or Places DB phone value into E.164 digits (without "+") for https://wa.me/<digits>.
 * Avoids corrupting non-India numbers by splitting known dial prefixes rather than blindly taking last 10 digits.
 */
export function normalizeWhatsAppPhone(
  rawPhone?: string | null,
  country?: string | null
): NormalizedWhatsAppPhone {
  const raw = String(rawPhone || '').trim();
  if (!raw) {
    return { digits: '', display: '', isValid: false, reason: 'Empty number' };
  }

  const primaryToken = raw.split(/[\/,;|\n]|\bext\b/i)[0].trim();
  const startsWithPlus = primaryToken.startsWith('+');
  let digits = primaryToken.replace(/\D/g, '');

  if (!digits) {
    return { digits: '', display: raw, isValid: false, reason: 'No numeric digits' };
  }

  const hasIntlPrefix = startsWithPlus || (digits.startsWith('00') && digits.length > 8);
  if (!startsWithPlus && digits.startsWith('00') && digits.length > 8) {
    digits = digits.slice(2);
  }

  if (hasIntlPrefix) {
    // Clean accidental leading "0" after +91 (e.g. "+91 09876543210")
    if (digits.startsWith('910') && digits.length >= 13) {
      digits = `91${digits.slice(3)}`;
    }
  } else {
    const isIndia = !country || country.trim().toLowerCase() === 'india';
    if (isIndia) {
      if (digits.startsWith('910') && digits.length >= 13) {
        digits = `91${digits.slice(3)}`;
      } else if (digits.startsWith('91') && digits.length === 12) {
        // Already 91 + 10 digits
      } else if (digits.startsWith('0') && digits.length >= 11) {
        digits = `91${digits.replace(/^0+/, '')}`;
      } else if (digits.length === 10) {
        digits = `91${digits}`;
      }
    } else {
      // For non-India numbers stored without "+", only treat as valid if it already carries a known dial code (>10 digits)
      const hasKnownDial = KNOWN_DIAL_CODES.some(
        (code) => digits.startsWith(code) && digits.length >= code.length + 7
      );
      if (!hasKnownDial && digits.length <= 10) {
        return {
          digits,
          display: primaryToken,
          isValid: false,
          reason: 'Country code missing',
        };
      }
    }
  }

  if (digits.length < 9 || digits.length > 15) {
    return {
      digits,
      display: primaryToken,
      isValid: false,
      reason: 'Invalid digit length',
    };
  }

  return {
    digits,
    display: startsWithPlus ? primaryToken : `+${digits}`,
    isValid: true,
  };
}

export interface LeadSharePhoneContact {
  label: string;
  raw: string;
  display: string;
  whatsappDigits: string | null;
  reason?: string;
}

export interface LeadShareContacts {
  toEmails: string[];
  ccEmails: string[];
  phones: LeadSharePhoneContact[];
}

function cleanEmailValue(email?: string | null): string | null {
  const trimmed = String(email || '').replace(/[\r\n]/g, '').trim();
  if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  return trimmed;
}

export interface ShareableLeadInput {
  institute_name?: string | null;
  city?: string | null;
  country?: string | null;
  spoc_name?: string | null;
  spoc_email?: string | null;
  spoc_phone?: string | null;
  dm_email?: string | null;
  dm_phone?: string | null;
  additional_contact_email?: string | null;
  additional_contact_phone?: string | null;
  preferred_slot_date?: string | Date | null;
  preferred_slot_time?: string | null;
  preferred_slot_mode?: string | null;
  demo_meet_url?: string | null;
  demo_status?: string | null;
  status?: string | null;
}

/**
 * Extract deduplicated email routing (SPOC primary in To, DM/Additional in Cc) and
 * deduplicated phone contacts for WhatsApp sharing.
 */
export function collectLeadShareContacts(lead: ShareableLeadInput): LeadShareContacts {
  const emailCandidates = [
    cleanEmailValue(lead?.spoc_email),
    cleanEmailValue(lead?.dm_email),
    cleanEmailValue(lead?.additional_contact_email),
  ].filter(Boolean) as string[];

  const uniqueEmails: string[] = [];
  const seenEmailKeys = new Set<string>();
  for (const em of emailCandidates) {
    const key = em.toLowerCase();
    if (!seenEmailKeys.has(key)) {
      seenEmailKeys.add(key);
      uniqueEmails.push(em);
    }
  }

  const toEmails = uniqueEmails.length > 0 ? [uniqueEmails[0]] : [];
  const ccEmails = uniqueEmails.slice(1);

  const phoneInputs: Array<{ label: string; raw?: string | null }> = [
    { label: 'SPOC', raw: lead?.spoc_phone },
    { label: 'Decision Maker', raw: lead?.dm_phone },
    { label: 'Additional', raw: lead?.additional_contact_phone },
  ];

  const phones: LeadSharePhoneContact[] = [];
  const phoneIndexByKey = new Map<string, number>();

  for (const item of phoneInputs) {
    const rawStr = String(item.raw || '').trim();
    if (!rawStr) continue;
    const norm = normalizeWhatsAppPhone(rawStr, lead?.country);
    const dedupeKey = norm.digits || rawStr.replace(/\D/g, '') || rawStr;
    const existingIdx = phoneIndexByKey.get(dedupeKey);
    if (existingIdx !== undefined) {
      const existing = phones[existingIdx];
      if (!existing.label.includes(item.label)) {
        existing.label = `${existing.label} / ${item.label}`;
      }
      continue;
    }
    phoneIndexByKey.set(dedupeKey, phones.length);
    phones.push({
      label: item.label,
      raw: rawStr,
      display: norm.isValid ? norm.display : rawStr,
      whatsappDigits: norm.isValid ? norm.digits : null,
      reason: norm.reason,
    });
  }

  return { toEmails, ccEmails, phones };
}

export type DemoShareIntent = 'invite' | 'reminder';

export interface DemoShareContent {
  subject: string;
  plainText: string;
  whatsappText: string;
  missingMeetUrl: boolean;
  eventLabel: string;
  mode: string;
}

/**
 * Build prospect-safe Share content tailored by demo status (Demo / Rescheduled / Follow-up),
 * demo mode (Virtual Meet / Phone/WhatsApp Call / In-Person Visit / Unsure), and intent (Invite / Reminder).
 * Strictly excludes internal lead codes, reasons, or CRM remarks.
 */
export function buildDemoShareContent(
  lead: ShareableLeadInput,
  options: { senderName?: string | null; intent?: DemoShareIntent; effectiveDemoStatus?: string | null }
): DemoShareContent {
  const intent: DemoShareIntent = options.intent === 'reminder' ? 'reminder' : 'invite';
  const effStatus = String(options.effectiveDemoStatus || lead?.demo_status || 'scheduled').toLowerCase();
  const eventLabel =
    effStatus === 'followup_scheduled'
      ? 'Follow-up Demo'
      : effStatus === 'rescheduled'
        ? 'Rescheduled Demo'
        : 'Product Demo';

  const mode = String(lead?.preferred_slot_mode || 'Virtual Meet').trim() || 'Virtual Meet';
  const modeLower = mode.toLowerCase();
  const isVirtual = modeLower.includes('virtual') || modeLower.includes('meet');
  const isCall = modeLower.includes('call') || modeLower.includes('phone') || modeLower.includes('whatsapp');
  const isInPerson = modeLower.includes('in-person') || modeLower.includes('visit') || modeLower.includes('campus');

  const safeMeetUrl = isVirtual ? sanitizeHttpUrl(lead?.demo_meet_url) : null;
  const missingMeetUrl = isVirtual && !safeMeetUrl;

  const dateText = formatSlotDate(lead?.preferred_slot_date);
  const timeText = formatSlotTime(lead?.preferred_slot_time);
  const slotText =
    dateText && timeText
      ? `${dateText} at ${timeText} IST`
      : dateText || timeText || 'Schedule To Be Confirmed';

  const instituteName = String(lead?.institute_name || 'your institution').trim();
  const city = String(lead?.city || '').trim();
  const contactName = String(lead?.spoc_name || '').trim();
  const greeting = contactName ? `Hello ${contactName},` : `Hello ${instituteName} Team,`;
  const sender = String(options.senderName || 'Schoolites Team').trim();

  const subjectPrefix = intent === 'reminder' ? 'Reminder: ' : '';
  const subject = `${subjectPrefix}Schoolites ERP ${eventLabel} — ${instituteName} (${slotText})`;

  const introPlain =
    intent === 'reminder'
      ? `This is a quick reminder for our upcoming Schoolites ERP ${eventLabel} for ${instituteName}:`
      : effStatus === 'rescheduled'
        ? `Please find the updated schedule details for your Schoolites ERP ${eventLabel} for ${instituteName}:`
        : effStatus === 'followup_scheduled'
          ? `Here are the details for your Schoolites ERP ${eventLabel} for ${instituteName}:`
          : `Here are the details for your scheduled Schoolites ERP ${eventLabel} for ${instituteName}:`;

  const introWa =
    intent === 'reminder'
      ? `This is a quick reminder for our upcoming *Schoolites ERP ${eventLabel}* for *${instituteName}*:`
      : effStatus === 'rescheduled'
        ? `Please find the updated schedule details for your *Schoolites ERP ${eventLabel}* for *${instituteName}*:`
        : effStatus === 'followup_scheduled'
          ? `Here are the details for your *Schoolites ERP ${eventLabel}* for *${instituteName}*:`
          : `Here are the details for your scheduled *Schoolites ERP ${eventLabel}* for *${instituteName}*:`;

  const closingLine = isCall
    ? intent === 'reminder'
      ? 'Our team will give you a call on your registered number at the scheduled time.'
      : 'Our team will connect with you on your registered contact number at the scheduled time. Please let us know if you need any changes.'
    : isInPerson
      ? intent === 'reminder'
        ? `We look forward to meeting your team at ${instituteName} shortly.`
        : 'We look forward to visiting your campus and connecting with your team. Please let us know if you need any changes.'
      : intent === 'reminder'
        ? 'Looking forward to seeing you on the call!'
        : 'Please let us know if you need any changes. Looking forward to connecting with you!';

  const plainLines = [
    greeting,
    '',
    introPlain,
    '',
    `Date & Time: ${slotText}`,
    `Mode: ${mode}`,
  ];
  const waLines = [
    greeting,
    '',
    introWa,
    '',
    `*Date & Time:* ${slotText}`,
    `*Mode:* ${mode}`,
  ];

  if (isInPerson && city) {
    plainLines.push(`Campus: ${instituteName}, ${city}`);
    waLines.push(`*Campus:* ${instituteName}, ${city}`);
  }
  if (safeMeetUrl) {
    plainLines.push(`Meeting Link: ${safeMeetUrl}`);
    waLines.push(`*Meeting Link:* ${safeMeetUrl}`);
  }

  plainLines.push('', closingLine, '', 'Warm regards,', `${sender}`, 'Schoolites');
  waLines.push('', closingLine, '', 'Warm regards,', `*${sender}* — Schoolites`);

  return {
    subject,
    plainText: plainLines.join('\n'),
    whatsappText: waLines.join('\n'),
    missingMeetUrl,
    eventLabel,
    mode,
  };
}

/**
 * Build direct Google Workspace Gmail Compose URL for desktop, or mailto: URI for mobile devices.
 */
export function buildDemoEmailComposeUrl(params: {
  toEmails: string[];
  ccEmails: string[];
  subject: string;
  body: string;
  isMobile: boolean;
}): string {
  const toStr = params.toEmails.join(',');
  const ccStr = params.ccEmails.join(',');

  if (params.isMobile) {
    const query = new URLSearchParams();
    if (ccStr) query.set('cc', ccStr);
    query.set('subject', params.subject);
    query.set('body', params.body);
    return `mailto:${toStr}?${query.toString().replace(/\+/g, '%20')}`;
  }

  const query = new URLSearchParams({
    view: 'cm',
    fs: '1',
    su: params.subject,
    body: params.body,
  });
  if (toStr) query.set('to', toStr);
  if (ccStr) query.set('cc', ccStr);
  return `https://mail.google.com/mail/?${query.toString()}`;
}
