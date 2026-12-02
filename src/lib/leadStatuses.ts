export interface LeadStatusConfig {
  id: string;
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
  description?: string;
  isClosed?: boolean;
}

export const LEAD_STATUSES: LeadStatusConfig[] = [
  {
    id: 'unassigned',
    label: 'Unassigned Pool',
    color: '#f59e0b',
    bgColor: 'rgba(245, 158, 11, 0.15)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
    description: 'Fresh lead awaiting claim or assignment to a Lead Manager',
  },
  {
    id: 'assigned',
    label: 'Assigned',
    color: '#38bdf8',
    bgColor: 'rgba(56, 189, 248, 0.15)',
    borderColor: 'rgba(56, 189, 248, 0.35)',
    description: 'Assigned to a Lead Manager; demo coordination and discovery active',
  },
  {
    id: 'in_discussion',
    label: 'In Discussion',
    color: '#818cf8',
    bgColor: 'rgba(129, 140, 248, 0.15)',
    borderColor: 'rgba(129, 140, 248, 0.35)',
    description: 'Active commercial discussions, module customizations, and evaluation',
  },
  {
    id: 'following_up',
    label: 'Following Up',
    color: '#a855f7',
    bgColor: 'rgba(168, 85, 247, 0.15)',
    borderColor: 'rgba(168, 85, 247, 0.35)',
    description: 'Nurturing stakeholder interest and addressing committee queries',
  },
  {
    id: 'proposal_sent',
    label: 'Proposal Sent',
    color: '#c084fc',
    bgColor: 'rgba(192, 132, 252, 0.15)',
    borderColor: 'rgba(192, 132, 252, 0.35)',
    description: 'Commercial proposal or quote submitted; awaiting institutional approval',
  },
  {
    id: 'onboarding_initiated',
    label: 'Onboarding Initiated',
    color: '#ec4899',
    bgColor: 'rgba(236, 72, 153, 0.15)',
    borderColor: 'rgba(236, 72, 153, 0.35)',
    description: 'Agreement approved; school data collection and configuration started',
  },
  {
    id: 'onboarding_completed',
    label: 'Onboarding Completed',
    color: '#10b981',
    bgColor: 'rgba(16, 185, 129, 0.15)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
    description: 'School staff trained, system live, and platform handover complete',
  },
  {
    id: 'won',
    label: 'Won 🏆',
    color: '#34d399',
    bgColor: 'rgba(52, 211, 153, 0.15)',
    borderColor: 'rgba(52, 211, 153, 0.35)',
    description: 'Contract signed and deal won; commission settlement queued',
    isClosed: true,
  },
  {
    id: 'lost',
    label: 'Lost',
    color: '#f87171',
    bgColor: 'rgba(248, 113, 113, 0.15)',
    borderColor: 'rgba(248, 113, 113, 0.35)',
    description: 'Lead disqualified, postponed, or lost to competitor',
    isClosed: true,
  },
];

export const ALL_STATUS_IDS = LEAD_STATUSES.map((s) => s.id);

export const STATUS_COLOR_MAP: Record<string, string> = LEAD_STATUSES.reduce((acc, st) => {
  acc[st.id] = st.color;
  return acc;
}, {} as Record<string, string>);

/**
 * Filter saved browser status lists against active LEAD_STATUSES so legacy IDs
 * removed in schema upgrades do not break stage filter state.
 */
export function sanitizeSavedStatuses(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ALL_STATUS_IDS;
  const valid = raw.filter((id): id is string => typeof id === 'string' && ALL_STATUS_IDS.includes(id));
  return valid.length > 0 ? valid : ALL_STATUS_IDS;
}

export function getStatusMeta(statusId?: string | null): LeadStatusConfig {
  const normalized = (statusId || '').toLowerCase().trim();
  const found = LEAD_STATUSES.find((s) => s.id === normalized);
  if (found) return found;

  // Preserve visual styling for legacy demo_* statuses in historical audit logs
  if (normalized === 'demo_scheduled') {
    return {
      id: 'demo_scheduled',
      label: 'Demo Scheduled',
      color: '#06b6d4',
      bgColor: 'rgba(6, 182, 212, 0.15)',
      borderColor: 'rgba(6, 182, 212, 0.35)',
    };
  }
  if (normalized === 'demo_completed') {
    return {
      id: 'demo_completed',
      label: 'Demo Completed',
      color: '#14b8a6',
      bgColor: 'rgba(20, 184, 166, 0.15)',
      borderColor: 'rgba(20, 184, 166, 0.35)',
    };
  }

  const formattedLabel = (statusId || 'Unknown').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    id: statusId || 'unknown',
    label: formattedLabel,
    color: '#94a3b8',
    bgColor: 'rgba(148, 163, 184, 0.15)',
    borderColor: 'rgba(148, 163, 184, 0.35)',
  };
}

export interface DemoStatusConfig {
  id: 'not_scheduled' | 'scheduled' | 'rescheduled' | 'followup_scheduled' | 'completed' | 'cancelled';
  label: string;
  shortLabel: string;
  icon: string;
  color: string;
  bgColor: string;
  borderColor: string;
}

export const DEMO_STATUSES: DemoStatusConfig[] = [
  {
    id: 'scheduled',
    label: 'Demo Scheduled',
    shortLabel: 'Scheduled',
    icon: '📅',
    color: '#06b6d4',
    bgColor: 'rgba(6, 182, 212, 0.15)',
    borderColor: 'rgba(6, 182, 212, 0.35)',
  },
  {
    id: 'rescheduled',
    label: 'Demo Rescheduled',
    shortLabel: 'Rescheduled',
    icon: '🔄',
    color: '#fbbf24',
    bgColor: 'rgba(245, 158, 11, 0.15)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  {
    id: 'followup_scheduled',
    label: 'Follow-up Demo',
    shortLabel: 'Follow-up Demo',
    icon: '🔁',
    color: '#c084fc',
    bgColor: 'rgba(168, 85, 247, 0.16)',
    borderColor: 'rgba(168, 85, 247, 0.4)',
  },
  {
    id: 'completed',
    label: 'Demo Completed',
    shortLabel: 'Completed',
    icon: '✅',
    color: '#34d399',
    bgColor: 'rgba(16, 185, 129, 0.15)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  {
    id: 'cancelled',
    label: 'Demo Cancelled',
    shortLabel: 'Cancelled',
    icon: '❌',
    color: '#f87171',
    bgColor: 'rgba(239, 68, 68, 0.15)',
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  {
    id: 'not_scheduled',
    label: 'Not Scheduled',
    shortLabel: 'Unscheduled',
    icon: '⏳',
    color: '#94a3b8',
    bgColor: 'rgba(148, 163, 184, 0.12)',
    borderColor: 'rgba(148, 163, 184, 0.3)',
  },
];

export function getDemoStatusMeta(demoStatus?: string | null): DemoStatusConfig {
  const normalized = (demoStatus || 'not_scheduled').toLowerCase().trim();
  const found = DEMO_STATUSES.find((d) => d.id === normalized);
  return found || DEMO_STATUSES[DEMO_STATUSES.length - 1];
}

export const ACTIVE_DEMO_MODES = ['Virtual Meet', 'Phone/WhatsApp Call', 'In-Person Visit', 'Unsure'] as const;

export const VALID_DEMO_MODES = [
  'Virtual Meet',
  'Phone/WhatsApp Call',
  'In-Person Visit',
  'Unsure',
  'Call',
  'Meeting',
  'Other',
] as const;

/**
 * Normalize a lead's demo_status taking legacy lead.status rows into account during transition.
 */
export function resolveEffectiveDemoStatus(
  demoStatus?: string | null,
  leadStatus?: string | null,
  hasSlotDate?: boolean
): DemoStatusConfig['id'] {
  const ds = (demoStatus || '').toLowerCase().trim();
  if (
    ds === 'scheduled' ||
    ds === 'rescheduled' ||
    ds === 'followup_scheduled' ||
    ds === 'completed' ||
    ds === 'cancelled'
  ) {
    return ds;
  }
  const ls = (leadStatus || '').toLowerCase().trim();
  if (ls === 'demo_completed') return 'completed';
  if (ls === 'demo_scheduled' || hasSlotDate) return 'scheduled';
  return 'not_scheduled';
}
