'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { getDemoStatusMeta, getStatusMeta, resolveEffectiveDemoStatus } from '@/lib/leadStatuses';
import { getOutreachStatusMeta } from '@/lib/placeStatuses';
import {
  compareDemoSlots,
  formatCompactDateTimeIST,
  formatDateTimeIST,
  formatSlotDate,
  formatSlotTime,
  getSlotModeIcon,
  isActiveScheduledDemoStatus,
  isDemoOverdue,
  isDemoTodayIST,
  isDemoUpcomingIST,
  sanitizeHttpUrl,
} from '@/lib/slotFormat';

type DemoFilterPill = 'today' | 'upcoming' | 'overdue' | 'all';

interface DashboardDemoItem {
  id: string;
  lead_code: string;
  institute_name: string;
  city: string | null;
  spoc_name: string | null;
  spoc_phone: string | null;
  status: string;
  demo_status: string | null;
  preferred_slot_date: string | null;
  preferred_slot_time: string | null;
  preferred_slot_mode: string | null;
  demo_meet_url: string | null;
  demo_completed_at?: string | null;
  demo_updated_at?: string | null;
  owner_name: string | null;
  manager_name: string | null;
}

interface DashboardCallbackItem {
  id: string;
  place_id: string;
  name: string;
  city: string | null;
  area: string | null;
  primary_phone: string | null;
  status: string;
  callback_at: string | null;
  notes: string | null;
}

interface DashboardPayload {
  role: string;
  hasDatabaseAccess: boolean;
  kpis: {
    totalEnquiries: number;
    openEnquiries: number;
    totalLeads: number;
    activePipeline: number;
    wonLeads: number;
    conversionRate: number;
    earnedCleared: number;
    disbursedPaid: number;
    pendingInvoiceRewards: number;
    unassignedPoolCount: number;
    myGeneratedLeadsCount: number;
  };
  demos: DashboardDemoItem[];
  outreach: {
    totalAssigned: number;
    unworkedCount: number;
    activeOutreachCount: number;
    convertedCount: number;
    workedTodayCount: number;
    newLeadsWorkedToday?: number;
    dbFollowupsWorkedToday?: number;
    crmActionsTodayCount?: number;
    actionsTodayCount: number;
    todayOutcomeBreakdown: Record<string, number>;
    callbacks: DashboardCallbackItem[];
  } | null;
}

interface DashboardUser {
  name?: string | null;
  user_code?: string | null;
  role?: string | null;
}

interface ActorDashboardPanelProps {
  mode: 'partner' | 'br';
  user?: DashboardUser | null;
  publicLink?: string;
  refreshTrigger?: number;
  onCopyLink?: () => void;
  onNavigateTab: (tabId: string) => void;
  onOpenLead: (leadId: string) => void;
}

export default function ActorDashboardPanel({
  mode,
  user,
  publicLink,
  refreshTrigger = 0,
  onCopyLink,
  onNavigateTab,
  onOpenLead,
}: ActorDashboardPanelProps) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(0);
  const [demoFilter, setDemoFilter] = useState<DemoFilterPill>('today');

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/actor/dashboard');
      if (res.ok) {
        const json = await res.json();
        setData(json);
        setNowMs(Date.now());
      }
    } catch (err) {
      console.error('Failed to load dashboard:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/actor/dashboard');
        if (active && res.ok) {
          const json = await res.json();
          setData(json);
          setNowMs(Date.now());
        }
      } catch (err) {
        console.error('Failed to load dashboard:', err);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshTrigger]);

  const demoBuckets = useMemo(() => {
    const items = data?.demos || [];
    const today: DashboardDemoItem[] = [];
    const upcoming: DashboardDemoItem[] = [];
    const overdue: DashboardDemoItem[] = [];
    const all: DashboardDemoItem[] = [...items].sort((a, b) =>
      compareDemoSlots(a.preferred_slot_date, a.preferred_slot_time, b.preferred_slot_date, b.preferred_slot_time, 'asc')
    );

    all.forEach((d) => {
      const eff = resolveEffectiveDemoStatus(d.demo_status, d.status, Boolean(d.preferred_slot_date));
      if (isDemoTodayIST(d.preferred_slot_date, eff)) today.push(d);
      if (isDemoUpcomingIST(d.preferred_slot_date, d.preferred_slot_time, eff, d.status)) upcoming.push(d);
      if (isDemoOverdue(d.preferred_slot_date, d.preferred_slot_time, eff, d.status)) overdue.push(d);
    });

    return { today, upcoming, overdue, all };
  }, [data?.demos]);

  const visibleDemos = demoBuckets[demoFilter];

  if (loading && !data) {
    return (
      <div className="glass-panel" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
        Loading your Dashboard overview...
      </div>
    );
  }

  const kpis = data?.kpis;
  const outreach = data?.outreach;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Welcome Banner */}
      <div
        className="glass-panel"
        style={{
          padding: '18px 22px',
          background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.14) 0%, rgba(15, 23, 42, 0.9) 100%)',
          borderLeft: `4px solid ${mode === 'br' ? 'var(--role-business-color)' : '#38bdf8'}`,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.76rem', color: '#a5b4fc', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            {user?.user_code ? `${user.user_code} • ` : ''}{mode === 'br' ? 'Business Relations Workspace' : 'Daily Action Center'}
          </div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#ffffff', marginTop: '3px' }}>
            Welcome back, {user?.name || 'Partner'} 👋
          </h2>
          <p style={{ fontSize: '0.83rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
            {mode === 'br'
              ? `You have ${demoBuckets.today.length} demo${demoBuckets.today.length === 1 ? '' : 's'} scheduled today (IST) and ${kpis?.unassignedPoolCount || 0} leads waiting in the Unassigned Pool.`
              : `Today's snapshot: ${demoBuckets.today.length} demo${demoBuckets.today.length === 1 ? '' : 's'} scheduled today${outreach ? `, ${outreach.workedTodayCount} outreach updates logged today` : ''}.`}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          {mode === 'partner' && publicLink && onCopyLink && (
            <button
              type="button"
              onClick={onCopyLink}
              className="btn-secondary"
              style={{ padding: '8px 14px', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <span>📋</span>
              <span>Copy Referral Link</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => fetchDashboard()}
            className="btn-secondary"
            style={{ padding: '8px 12px', fontSize: '0.8rem' }}
            title="Refresh dashboard stats"
          >
            ⟳ Refresh
          </button>
        </div>
      </div>

      {/* BR LIGHTWEIGHT QUICK ACTION CARDS */}
      {mode === 'br' && kpis && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
          <button
            type="button"
            onClick={() => onNavigateTab('unassigned')}
            className="glass-panel"
            style={{
              padding: '16px 18px',
              textAlign: 'left',
              cursor: 'pointer',
              borderLeft: '4px solid #f59e0b',
              background: 'rgba(15, 23, 42, 0.78)',
            }}
          >
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
              ⚡ Unassigned Pool
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#fbbf24', marginTop: '4px' }}>
              {kpis.unassignedPoolCount}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
              Open pool to claim leads →
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('my')}
            className="glass-panel"
            style={{
              padding: '16px 18px',
              textAlign: 'left',
              cursor: 'pointer',
              borderLeft: '4px solid #38bdf8',
              background: 'rgba(15, 23, 42, 0.78)',
            }}
          >
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
              🎯 Assigned to Me
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#38bdf8', marginTop: '4px' }}>
              {kpis.activePipeline}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
              Active closing pipeline →
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('business')}
            className="glass-panel"
            style={{
              padding: '16px 18px',
              textAlign: 'left',
              cursor: 'pointer',
              borderLeft: '4px solid #10b981',
              background: 'rgba(15, 23, 42, 0.78)',
            }}
          >
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
              🏆 Won Deals &amp; Rewards
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#34d399', marginTop: '4px' }}>
              {kpis.wonLeads} Won
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
              Cleared: ₹{Math.round(kpis.earnedCleared).toLocaleString('en-IN')} →
            </div>
          </button>
        </div>
      )}

      {/* PARTNER PERFORMANCE KPIs (Mirrors Admin Overview cleanly for self) */}
      {mode === 'partner' && kpis && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '12px' }}>
            <div className="glass-panel" style={{ padding: '14px 16px', borderLeft: '4px solid #6366f1' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Generated Leads</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#818cf8', marginTop: '4px' }}>{kpis.totalLeads}</div>
            </div>
            <div className="glass-panel" style={{ padding: '14px 16px', borderLeft: '4px solid #38bdf8' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Active Pipeline</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#38bdf8', marginTop: '4px' }}>{kpis.activePipeline}</div>
            </div>
            <div className="glass-panel" style={{ padding: '14px 16px', borderLeft: '4px solid #10b981' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Deals Won</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#34d399', marginTop: '4px' }}>
                {kpis.wonLeads} <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>({kpis.conversionRate}%)</span>
              </div>
            </div>
            <div className="glass-panel" style={{ padding: '14px 16px', borderLeft: '4px solid #c084fc' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Inbound Enquiries</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#c084fc', marginTop: '4px' }}>
                {kpis.totalEnquiries} <span style={{ fontSize: '0.76rem', color: '#fbbf24', fontWeight: 600 }}>({kpis.openEnquiries} open)</span>
              </div>
            </div>
            <div className="glass-panel" style={{ padding: '14px 16px', borderLeft: '4px solid #34d399' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Cleared Rewards</span>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#34d399', marginTop: '4px' }}>
                ₹{Math.round(kpis.earnedCleared).toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {/* Places Outreach Performance Strip (when actor has Places DB access) */}
          {data?.hasDatabaseAccess && outreach && (
            <div
              className="glass-panel"
              style={{
                padding: '16px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                background: 'rgba(15, 23, 42, 0.72)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#38bdf8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  🏢 Places Outreach Performance
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('database')}
                  className="btn-secondary"
                  style={{ padding: '5px 11px', fontSize: '0.76rem', color: '#38bdf8' }}
                >
                  Open Places Database →
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '10px' }}>
                <div style={{ padding: '10px 12px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Worked Today (IST)</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ffffff', marginTop: '2px' }}>
                    {outreach.workedTodayCount}{' '}
                    <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                      ({outreach.actionsTodayCount} updates)
                    </span>
                  </div>
                  {(Number(outreach.newLeadsWorkedToday || 0) > 0 || Number(outreach.dbFollowupsWorkedToday || 0) > 0 || Number(outreach.crmActionsTodayCount || 0) > 0) && (
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '3px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <span style={{ color: '#38bdf8', fontWeight: 600 }}>{outreach.newLeadsWorkedToday || 0} New</span>
                      <span>•</span>
                      <span style={{ color: '#c084fc', fontWeight: 600 }}>{outreach.dbFollowupsWorkedToday || 0} Follow-ups</span>
                      {Number(outreach.crmActionsTodayCount || 0) > 0 && (
                        <>
                          <span>•</span>
                          <span style={{ color: '#34d399', fontWeight: 600 }}>{outreach.crmActionsTodayCount} CRM</span>
                        </>
                      )}
                    </div>
                  )}
                </div>
                <div style={{ padding: '10px 12px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Unworked Queue</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, color: outreach.unworkedCount <= 10 ? '#fbbf24' : '#38bdf8', marginTop: '2px' }}>
                    {outreach.unworkedCount}
                  </div>
                </div>
                <div style={{ padding: '10px 12px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Active Outreach</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#818cf8', marginTop: '2px' }}>{outreach.activeOutreachCount}</div>
                </div>
                <div style={{ padding: '10px 12px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Converted to Leads</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#34d399', marginTop: '2px' }}>
                    {outreach.convertedCount} <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 500 }}>/ {outreach.totalAssigned}</span>
                  </div>
                </div>
              </div>

              {Object.keys(outreach.todayOutcomeBreakdown).length > 0 && (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    Today&apos;s Updates ({outreach.actionsTodayCount}):
                  </span>
                  {Object.entries(outreach.todayOutcomeBreakdown).map(([st, cnt]) => {
                    const meta = st === 'note_added'
                      ? { icon: '📝', label: 'Notes Added', color: '#cbd5e1', bgColor: 'rgba(148, 163, 184, 0.14)', borderColor: 'rgba(148, 163, 184, 0.3)' }
                      : getOutreachStatusMeta(st);
                    return (
                      <span
                        key={st}
                        style={{
                          padding: '2px 9px',
                          borderRadius: '9999px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          color: meta.color,
                          background: meta.bgColor,
                          border: `1px solid ${meta.borderColor}`,
                        }}
                      >
                        {meta.icon} {meta.label}: {cnt}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* DEMOS BLOCK & (FOR DB-ENABLED PARTNERS) CALLBACKS BLOCK */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: mode === 'partner' && data?.hasDatabaseAccess ? 'repeat(auto-fit, minmax(320px, 1fr))' : '1fr',
          gap: '16px',
        }}
      >
        {/* Demos Card (Default Today IST) */}
        <div className="glass-panel" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#ffffff', margin: 0 }}>
                📅 {mode === 'br' ? 'My Scheduled Demos' : 'Scheduled Demos'}
              </h3>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                Click any demo row to inspect details or update Demo Status.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab(mode === 'br' ? 'my' : 'leads')}
              className="btn-secondary"
              style={{ padding: '5px 10px', fontSize: '0.76rem' }}
            >
              {mode === 'br' ? 'View Assigned Leads →' : 'View My Leads →'}
            </button>
          </div>

          {/* Filter Pills (Default: Today) */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {(
              [
                { id: 'today', label: `🔥 Today (${demoBuckets.today.length})` },
                { id: 'upcoming', label: `📆 Upcoming (${demoBuckets.upcoming.length})` },
                { id: 'overdue', label: `⏰ Overdue (${demoBuckets.overdue.length})` },
                { id: 'all', label: `📋 All (${demoBuckets.all.length})` },
              ] as const
            ).map((pill) => {
              const active = demoFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setDemoFilter(pill.id)}
                  style={{
                    padding: '5px 11px',
                    borderRadius: '9999px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: active
                      ? pill.id === 'overdue'
                        ? 'rgba(239, 68, 68, 0.22)'
                        : 'rgba(99, 102, 241, 0.25)'
                      : 'rgba(255, 255, 255, 0.04)',
                    color: active ? '#ffffff' : 'var(--text-secondary)',
                    border: active
                      ? pill.id === 'overdue'
                        ? '1px solid rgba(239, 68, 68, 0.5)'
                        : '1px solid rgba(99, 102, 241, 0.55)'
                      : '1px solid var(--border-subtle)',
                  }}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {/* Demo List */}
          {visibleDemos.length === 0 ? (
            <div style={{ padding: '24px 14px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem', background: 'rgba(255,255,255,0.02)', borderRadius: '8px' }}>
              {demoFilter === 'today'
                ? 'No demos scheduled for today (IST). Switch to Upcoming or All above.'
                : `No ${demoFilter} demos right now.`}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '380px', overflowY: 'auto' }}>
              {visibleDemos.map((d) => {
                const effDemo = resolveEffectiveDemoStatus(d.demo_status, d.status, Boolean(d.preferred_slot_date));
                const dm = getDemoStatusMeta(effDemo);
                const stageMeta = getStatusMeta(d.status);
                const isActive = isActiveScheduledDemoStatus(effDemo);
                const overdue = isDemoOverdue(d.preferred_slot_date, d.preferred_slot_time, effDemo, d.status);
                const safeUrl = isActive ? sanitizeHttpUrl(d.demo_meet_url) : null;
                const scheduledText = [formatSlotDate(d.preferred_slot_date), formatSlotTime(d.preferred_slot_time)]
                  .filter(Boolean)
                  .join(' ');
                const completedText =
                  effDemo === 'completed'
                    ? formatCompactDateTimeIST(d.demo_completed_at || d.demo_updated_at) || scheduledText
                    : '';
                const hoverDetails = scheduledText
                  ? `Scheduled: ${scheduledText} (${d.preferred_slot_mode || 'Virtual Meet'})`
                  : undefined;

                return (
                  <div
                    key={d.id}
                    onClick={() => onOpenLead(d.id)}
                    style={{
                      padding: '11px 14px',
                      borderRadius: '8px',
                      background: 'rgba(15, 23, 42, 0.72)',
                      border: `1px solid ${overdue ? 'rgba(239, 68, 68, 0.4)' : 'var(--border-subtle)'}`,
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span className="enterprise-code-pill" style={{ fontSize: '0.72rem' }}>{d.lead_code}</span>
                        <strong style={{ color: '#ffffff', fontSize: '0.9rem' }}>{d.institute_name}</strong>
                        {d.city && <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>({d.city})</span>}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            padding: '2px 7px',
                            borderRadius: '9999px',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            color: dm.color,
                            background: dm.bgColor,
                            border: `1px solid ${dm.borderColor}`,
                          }}
                        >
                          {dm.icon} {dm.shortLabel}
                        </span>
                        {overdue && (
                          <span style={{ padding: '2px 6px', borderRadius: '9999px', fontSize: '0.68rem', fontWeight: 700, color: '#fca5a5', background: 'rgba(239,68,68,0.2)', border: '1px solid rgba(239,68,68,0.4)' }}>
                            ⏰ Overdue
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '0.78rem', color: 'var(--text-secondary)' }}
                      title={!isActive ? hoverDetails : undefined}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        {effDemo === 'completed' ? (
                          <span style={{ color: '#e2e8f0', fontWeight: 600 }}>
                            Completed: {completedText || 'Done'}
                          </span>
                        ) : effDemo === 'cancelled' ? (
                          <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                            {scheduledText || 'Cancelled'}
                          </span>
                        ) : (
                          <>
                            <span style={{ color: '#e2e8f0', fontWeight: 600 }}>
                              {scheduledText}
                            </span>
                            <span>
                              {getSlotModeIcon(d.preferred_slot_mode)} {d.preferred_slot_mode || 'Virtual Meet'}
                            </span>
                            {safeUrl && (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                style={{ color: '#38bdf8', fontWeight: 700, textDecoration: 'none' }}
                              >
                                🎥 Join ↗
                              </a>
                            )}
                          </>
                        )}
                      </div>
                      <span style={{ fontSize: '0.73rem', color: stageMeta.color }}>
                        {stageMeta.label} • {mode === 'br' ? `Owner: ${d.owner_name || '—'}` : `Manager: ${d.manager_name || 'Unassigned Pool'}`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Scheduled Callbacks Block (Pre-Sales / Referral with DB access) */}
        {mode === 'partner' && data?.hasDatabaseAccess && outreach && (
          <div className="glass-panel" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#ffffff', margin: 0 }}>
                  📞 Scheduled Callbacks ({outreach.callbacks.length})
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Prospects marked Callback Scheduled in Places Database.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('database')}
                className="btn-secondary"
                style={{ padding: '5px 10px', fontSize: '0.76rem' }}
              >
                Open Places DB →
              </button>
            </div>

            {outreach.callbacks.length === 0 ? (
              <div style={{ padding: '24px 14px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem', background: 'rgba(255,255,255,0.02)', borderRadius: '8px' }}>
                No pending callbacks right now.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '380px', overflowY: 'auto' }}>
                {outreach.callbacks.map((cb) => {
                  const isDue = cb.callback_at && nowMs > 0 ? new Date(cb.callback_at).getTime() <= nowMs : false;
                  return (
                    <div
                      key={cb.id}
                      style={{
                        padding: '11px 14px',
                        borderRadius: '8px',
                        background: 'rgba(15, 23, 42, 0.72)',
                        border: `1px solid ${isDue ? 'rgba(245, 158, 11, 0.45)' : 'var(--border-subtle)'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ color: '#ffffff', fontSize: '0.88rem' }}>{cb.name}</strong>
                          {(cb.area || cb.city) && (
                            <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginLeft: '6px' }}>
                              {[cb.area, cb.city].filter(Boolean).join(', ')}
                            </span>
                          )}
                        </div>
                        {cb.primary_phone && (
                          <a
                            href={`tel:${cb.primary_phone}`}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              background: 'rgba(2, 132, 199, 0.22)',
                              color: '#38bdf8',
                              border: '1px solid rgba(56, 189, 248, 0.35)',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              textDecoration: 'none',
                            }}
                          >
                            📞 {cb.primary_phone}
                          </a>
                        )}
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', fontSize: '0.76rem' }}>
                        <span style={{ color: isDue ? '#fbbf24' : '#a5b4fc', fontWeight: 600 }}>
                          {cb.callback_at
                            ? `${isDue ? '⏰ Due / Past:' : '📅 Scheduled:'} ${formatDateTimeIST(cb.callback_at)}`
                            : '📅 Callback time not set'}
                        </span>
                      </div>

                      {cb.notes && (
                        <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          💬 {cb.notes}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* QUICK PORTAL NAVIGATION SHORTCUTS (Matches sidebar order) */}
      {mode === 'partner' && (
        <div className="glass-panel" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Quick Workspace Shortcuts
          </span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
            {data?.hasDatabaseAccess && (
              <button
                type="button"
                onClick={() => onNavigateTab('database')}
                className="btn-secondary"
                style={{ padding: '12px 14px', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span>🏢 Places Database</span>
                <span style={{ fontSize: '0.76rem', color: '#38bdf8', fontWeight: 700 }}>{outreach?.unworkedCount ?? 0} new</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('leads')}
              className="btn-secondary"
              style={{ padding: '12px 14px', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span>🎯 My Leads</span>
              <span style={{ fontSize: '0.76rem', color: '#818cf8', fontWeight: 700 }}>{kpis?.totalLeads ?? 0}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('enquiries')}
              className="btn-secondary"
              style={{ padding: '12px 14px', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span>📥 Enquiries</span>
              <span style={{ fontSize: '0.76rem', color: '#c084fc', fontWeight: 700 }}>{kpis?.totalEnquiries ?? 0}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('assets')}
              className="btn-secondary"
              style={{ padding: '12px 14px', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span>📁 Marketing Assets</span>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>→</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('business')}
              className="btn-secondary"
              style={{ padding: '12px 14px', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span>💼 Business &amp; Rewards</span>
              <span style={{ fontSize: '0.76rem', color: '#34d399', fontWeight: 700 }}>→</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
