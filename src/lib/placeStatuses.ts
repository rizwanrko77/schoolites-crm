/**
 * Shared canonical Outreach Status taxonomy for Places Database (`db_businesses`)
 * consumed by Pre-Sales/Referral workspaces, Admin Database views, Member Profiles, and APIs.
 */

export type OutreachPromptKind = 'none' | 'note' | 'callback';

export interface OutreachStatusConfig {
  id:
    | 'new'
    | 'rnr'
    | 'switched_off'
    | 'interested'
    | 'following_up'
    | 'contact_later'
    | 'has_own_erp'
    | 'has_3rd_party_erp'
    | 'not_interested'
    | 'not_relevant'
    | 'converted_to_lead';
  label: string;
  selectLabel: string;
  icon: string;
  color: string;
  bgColor: string;
  borderColor: string;
  selectable: boolean;
  promptKind: OutreachPromptKind;
}

export const OUTREACH_STATUSES: OutreachStatusConfig[] = [
  {
    id: 'new',
    label: 'New / Uncontacted',
    selectLabel: 'New (Uncontacted)',
    icon: '📋',
    color: '#38bdf8',
    bgColor: 'rgba(56, 189, 248, 0.15)',
    borderColor: 'rgba(56, 189, 248, 0.35)',
    selectable: true,
    promptKind: 'none',
  },
  {
    id: 'rnr',
    label: 'RNR (Ringing No Response)',
    selectLabel: 'Ringing No Response (RNR)',
    icon: '📞',
    color: '#fbbf24',
    bgColor: 'rgba(251, 191, 36, 0.15)',
    borderColor: 'rgba(251, 191, 36, 0.35)',
    selectable: true,
    promptKind: 'none',
  },
  {
    id: 'switched_off',
    label: 'Switched Off',
    selectLabel: 'Switched Off',
    icon: '📵',
    color: '#f87171',
    bgColor: 'rgba(239, 68, 68, 0.15)',
    borderColor: 'rgba(239, 68, 68, 0.35)',
    selectable: true,
    promptKind: 'none',
  },
  {
    id: 'interested',
    label: 'Interested',
    selectLabel: 'Interested',
    icon: '🔥',
    color: '#34d399',
    bgColor: 'rgba(52, 211, 153, 0.18)',
    borderColor: 'rgba(52, 211, 153, 0.4)',
    selectable: true,
    promptKind: 'note',
  },
  {
    id: 'following_up',
    label: 'Following Up',
    selectLabel: 'Following Up',
    icon: '🔄',
    color: '#c084fc',
    bgColor: 'rgba(192, 132, 252, 0.15)',
    borderColor: 'rgba(192, 132, 252, 0.35)',
    selectable: true,
    promptKind: 'note',
  },
  {
    id: 'contact_later',
    label: 'Callback Scheduled',
    selectLabel: 'Callback Scheduled',
    icon: '📅',
    color: '#818cf8',
    bgColor: 'rgba(129, 140, 248, 0.15)',
    borderColor: 'rgba(129, 140, 248, 0.35)',
    selectable: true,
    promptKind: 'callback',
  },
  {
    id: 'has_own_erp',
    label: 'Has Own ERP',
    selectLabel: 'Has Own ERP',
    icon: '🏠',
    color: '#f59e0b',
    bgColor: 'rgba(245, 158, 11, 0.15)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
    selectable: true,
    promptKind: 'note',
  },
  {
    id: 'has_3rd_party_erp',
    label: 'Has 3rd Party ERP',
    selectLabel: 'Has 3rd Party ERP',
    icon: '🧩',
    color: '#2dd4bf',
    bgColor: 'rgba(45, 212, 191, 0.15)',
    borderColor: 'rgba(45, 212, 191, 0.35)',
    selectable: true,
    promptKind: 'note',
  },
  {
    id: 'not_interested',
    label: 'Not Interested',
    selectLabel: 'Not Interested',
    icon: '✕',
    color: '#cbd5e1',
    bgColor: 'rgba(148, 163, 184, 0.14)',
    borderColor: 'rgba(148, 163, 184, 0.3)',
    selectable: true,
    promptKind: 'note',
  },
  {
    id: 'not_relevant',
    label: 'Not Relevant',
    selectLabel: 'Not Relevant',
    icon: '🚫',
    color: '#94a3b8',
    bgColor: 'rgba(100, 116, 139, 0.16)',
    borderColor: 'rgba(100, 116, 139, 0.35)',
    selectable: true,
    promptKind: 'note',
  },
  {
    id: 'converted_to_lead',
    label: 'Converted to Lead',
    selectLabel: 'Converted to Lead',
    icon: '🎯',
    color: '#10b981',
    bgColor: 'rgba(16, 185, 129, 0.22)',
    borderColor: 'rgba(16, 185, 129, 0.45)',
    selectable: false,
    promptKind: 'none',
  },
];

export const SELECTABLE_OUTREACH_STATUSES = OUTREACH_STATUSES.filter((s) => s.selectable);

export const VALID_PATCH_OUTREACH_STATUSES = [
  'new',
  'fresh',
  'rnr',
  'switched_off',
  'interested',
  'contact_later',
  'following_up',
  'has_own_erp',
  'has_3rd_party_erp',
  'not_interested',
  'not_relevant',
] as const;

export function normalizeOutreachStatus(status?: string | null): string {
  const s = (status || '').toLowerCase().trim();
  if (s === 'fresh' || s === 'unassigned' || s === 'assigned') return 'new';
  if (s === 'callback') return 'contact_later';
  return s || 'new';
}

export function getOutreachStatusMeta(status?: string | null): OutreachStatusConfig {
  const raw = (status || '').toLowerCase().trim();
  const normalized = normalizeOutreachStatus(raw);
  const found = OUTREACH_STATUSES.find((s) => s.id === normalized);
  if (found) return found;

  return {
    id: 'new',
    label: raw ? raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Unknown',
    selectLabel: raw || 'Unknown',
    icon: '●',
    color: '#94a3b8',
    bgColor: 'rgba(255, 255, 255, 0.06)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    selectable: false,
    promptKind: 'none',
  };
}
