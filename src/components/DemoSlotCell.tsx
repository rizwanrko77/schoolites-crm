'use client';

import React from 'react';
import { getDemoStatusMeta, resolveEffectiveDemoStatus } from '@/lib/leadStatuses';
import {
  formatCompactDateTimeIST,
  formatSlotDate,
  formatSlotTime,
  getSlotModeIcon,
  isActiveScheduledDemoStatus,
  isDemoOverdue,
  sanitizeHttpUrl,
} from '@/lib/slotFormat';

interface DemoSlotCellProps {
  lead: {
    status?: string | null;
    demo_status?: string | null;
    preferred_slot_date?: string | null;
    preferred_slot_time?: string | null;
    preferred_slot_mode?: string | null;
    demo_meet_url?: string | null;
    demo_completed_at?: string | null;
    demo_updated_at?: string | null;
  };
}

/**
 * Shared table cell rendering a lead's Demo status cleanly:
 * - Active demos (scheduled/rescheduled/followup_scheduled): scheduled slot, mode & Join link
 * - Completed demos: completed date/time in IST (hiding mode & Join link; original slot in tooltip)
 * - Cancelled demos: cancelled badge & original slot date/time (hiding mode & Join link)
 */
export default function DemoSlotCell({ lead }: DemoSlotCellProps) {
  const effDemo = resolveEffectiveDemoStatus(
    lead.demo_status,
    lead.status,
    Boolean(lead.preferred_slot_date)
  );
  const meta = getDemoStatusMeta(effDemo);
  const isActive = isActiveScheduledDemoStatus(effDemo);
  const overdue = isDemoOverdue(
    lead.preferred_slot_date,
    lead.preferred_slot_time,
    effDemo,
    lead.status
  );

  const scheduledText = [formatSlotDate(lead.preferred_slot_date), formatSlotTime(lead.preferred_slot_time)]
    .filter(Boolean)
    .join(' • ');
  const completedText =
    effDemo === 'completed'
      ? formatCompactDateTimeIST(lead.demo_completed_at || lead.demo_updated_at) || scheduledText
      : '';
  const modeLabel = lead.preferred_slot_mode || 'Virtual Meet';
  const hoverDetails = scheduledText
    ? `Scheduled: ${scheduledText}${lead.preferred_slot_mode ? ` (${modeLabel})` : ''}`
    : undefined;
  const hasSlot = Boolean(lead.preferred_slot_date || lead.preferred_slot_time || lead.preferred_slot_mode);

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}
      title={!isActive && effDemo !== 'not_scheduled' ? hoverDetails : undefined}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 8px',
            borderRadius: '9999px',
            fontSize: '0.7rem',
            fontWeight: 700,
            color: meta.color,
            background: meta.bgColor,
            border: `1px solid ${meta.borderColor}`,
            whiteSpace: 'nowrap',
          }}
        >
          <span>{meta.icon}</span>
          <span>{meta.shortLabel}</span>
        </span>
        {overdue && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              padding: '2px 6px',
              borderRadius: '9999px',
              fontSize: '0.68rem',
              fontWeight: 800,
              color: '#fca5a5',
              background: 'rgba(239, 68, 68, 0.2)',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              whiteSpace: 'nowrap',
            }}
          >
            ⏰ Overdue
          </span>
        )}
      </div>

      {effDemo === 'completed' ? (
        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.8rem' }}>
          {completedText || 'Completed'}
        </div>
      ) : effDemo === 'cancelled' ? (
        scheduledText ? (
          <div style={{ fontWeight: 500, color: 'var(--text-muted)', fontSize: '0.78rem' }}>
            {scheduledText}
          </div>
        ) : (
          <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>Cancelled</span>
        )
      ) : hasSlot ? (
        <>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.8rem' }}>
            {scheduledText || 'Slot TBD'}
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span>
              {getSlotModeIcon(lead.preferred_slot_mode)} {modeLabel}
            </span>
            {sanitizeHttpUrl(lead.demo_meet_url) && (
              <a
                href={sanitizeHttpUrl(lead.demo_meet_url)!}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                style={{
                  color: '#38bdf8',
                  fontWeight: 700,
                  textDecoration: 'none',
                  fontSize: '0.72rem',
                }}
                title="Open Virtual Meet link"
              >
                • Join ↗
              </a>
            )}
          </div>
        </>
      ) : (
        <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>— No slot booked</span>
      )}
    </div>
  );
}
