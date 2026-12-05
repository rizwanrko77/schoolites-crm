'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { getDemoStatusMeta, resolveEffectiveDemoStatus } from '@/lib/leadStatuses';
import {
  SELECTABLE_OUTREACH_STATUSES,
  getOutreachStatusMeta,
  normalizeOutreachStatus,
} from '@/lib/placeStatuses';
import { formatCompactDateTimeIST, formatDateTimeIST, formatSlotDate, formatSlotTime, sanitizeHttpUrl } from '@/lib/slotFormat';

interface PlaceRecord {
  id: string;
  place_id: string;
  name: string;
  primary_phone: string | null;
  alternative_phone: string | null;
  website: string | null;
  maps_url: string | null;
  rating: number | string | null;
  rating_count: number | null;
  primary_type: string | null;
  formatted_address?: string | null;
  street_address: string | null;
  area: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string | null;
  business_status: string | null;
  regular_opening_hours?: any | null;
  type_tags?: string[] | null;
  search_keyword?: string | null;
  search_city?: string | null;
  search_area?: string | null;
  status: string;
  assigned_at: string | null;
  last_contacted_at: string | null;
  callback_at: string | null;
  notes: string | null;
  notes_count?: number;
  created_at?: string | null;
  updated_at?: string | null;
  converted_lead_id: string | null;
  converted_lead_code?: string | null;
  converted_lead_status?: string | null;
  converted_demo_status?: string | null;
  converted_demo_date?: string | null;
  converted_demo_time?: string | null;
  converted_demo_mode?: string | null;
  converted_demo_meet_url?: string | null;
  converted_demo_completed_at?: string | null;
  converted_demo_updated_at?: string | null;
}

interface PlaceNote {
  id: string;
  author_id: string;
  author_name?: string;
  author_code?: string;
  author_role?: string;
  visibility: string;
  content: string;
  status_context?: string | null;
  created_at: string;
}

interface DatabaseMetrics {
  unworked_count: number;
  active_outreach_count: number;
  converted_count: number;
  total_assigned: number;
  status_counts?: Record<string, number | undefined>;
}

interface ActorDatabaseWorkspaceProps {
  user: any;
  refreshTrigger?: number;
  onConvertToLead: (place: PlaceRecord) => void;
  onOpenLead?: (leadId: string, leadCode?: string | null) => void;
  onDatabaseUpdated?: () => void;
}

const PAGE_SIZE = 50;

function parseOpeningHours(hours: any): { isAvailable: boolean; weekdayList: string[]; rawText?: string } {
  if (!hours) return { isAvailable: false, weekdayList: [] };
  if (typeof hours === 'string' && hours.trim()) {
    try {
      const parsed = JSON.parse(hours);
      return parseOpeningHours(parsed);
    } catch {
      return { isAvailable: true, weekdayList: [], rawText: hours };
    }
  }
  if (Array.isArray(hours.weekdayDescriptions) && hours.weekdayDescriptions.length > 0) {
    return { isAvailable: true, weekdayList: hours.weekdayDescriptions };
  }
  if (typeof hours.raw === 'string' && hours.raw.trim()) {
    return { isAvailable: true, weekdayList: [], rawText: hours.raw };
  }
  if (Array.isArray(hours) && hours.length > 0) {
    return { isAvailable: true, weekdayList: hours.map(String) };
  }
  return { isAvailable: false, weekdayList: [] };
}

function toLocalDateTimeInput(input?: string | null): string {
  if (!input) return '';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type SubTabType = 'all' | 'new' | 'assigned';

export default function ActorDatabaseWorkspace({ user, refreshTrigger = 0, onConvertToLead, onOpenLead, onDatabaseUpdated }: ActorDatabaseWorkspaceProps) {
  const [subTab, setSubTabState] = useState<SubTabType>('all');
  const [records, setRecords] = useState<PlaceRecord[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const hasLoadedOnceRef = useRef(false);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const subTabCacheRef = useRef<
    Map<
      string,
      {
        records: PlaceRecord[];
        pagination: { total: number; offset: number; limit: number; hasMore: boolean };
        metrics: DatabaseMetrics;
        cities: string[];
        pendingRequest: any | null;
      }
    >
  >(new Map());
  const [pagination, setPagination] = useState<{ total: number; offset: number; limit: number; hasMore: boolean }>({
    total: 0,
    offset: 0,
    limit: PAGE_SIZE,
    hasMore: false,
  });

  const [metrics, setMetrics] = useState<DatabaseMetrics>({
    unworked_count: 0,
    active_outreach_count: 0,
    converted_count: 0,
    total_assigned: 0,
    status_counts: {},
  });
  const [pendingRequest, setPendingRequest] = useState<any | null>(null);
  const [cities, setCities] = useState<string[]>([]);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');
  const [sortBy, setSortBy] = useState('callbacks_first');
  const [recentlyMovedLabels, setRecentlyMovedLabels] = useState<Record<string, string>>({});
  const prevSearchRef = useRef(search);

  // Updating / action feedback
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState('');

  // Status Change Modal (for prompt statuses + Callback date/time)
  const [statusPromptModal, setStatusPromptModal] = useState<{
    place: PlaceRecord;
    targetStatus: string;
    note: string;
    callbackAt: string;
  } | null>(null);

  // Personal Notes Modal
  const [notesModalPlace, setNotesModalPlace] = useState<PlaceRecord | null>(null);
  const [placeNotes, setPlaceNotes] = useState<PlaceNote[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [newNoteText, setNewNoteText] = useState('');
  const [isSubmittingNote, setIsSubmittingNote] = useState(false);
  const [notesError, setNotesError] = useState('');
  const [showNotesPrivacyInfo, setShowNotesPrivacyInfo] = useState(false);

  // Request Batch Modal
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [reqPreferredCity, setReqPreferredCity] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [reqCount, setReqCount] = useState(25);
  const [isSubmittingReq, setIsSubmittingReq] = useState(false);

  // Centered Inspect Modal
  const [inspectedPlace, setInspectedPlace] = useState<PlaceRecord | null>(null);

  // Hydrate subTab safely from sessionStorage or URL on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const urlSubTab = new URLSearchParams(window.location.search).get('subtab') as SubTabType;
      if (urlSubTab && ['all', 'new', 'assigned'].includes(urlSubTab)) {
        setSubTabState(urlSubTab);
        return;
      }
      const saved = sessionStorage.getItem('actor_db_subtab') as SubTabType;
      if (saved && ['all', 'new', 'assigned'].includes(saved)) {
        setSubTabState(saved);
      }
    } catch {}
  }, []);

  const setSubTab = (tab: SubTabType) => {
    setSubTabState(tab);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem('actor_db_subtab', tab);
        const url = new URL(window.location.href);
        url.searchParams.set('subtab', tab);
        window.history.replaceState(null, '', url.toString());
      } catch {}
    }
  };

  const showToast = (msg: string, duration = 3000) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), duration);
  };

  const fetchDatabasePlaces = useCallback(
    async (opts?: { offset?: number; append?: boolean; silent?: boolean }) => {
      const targetOffset = opts?.offset ?? 0;
      const append = Boolean(opts?.append);
      const silent = Boolean(opts?.silent);
      const cacheKey = `${subTab}|${statusFilter}|${cityFilter}|${sortBy}|${search.trim()}`;

      if (!append) {
        fetchAbortRef.current?.abort();
      }
      const controller = new AbortController();
      if (!append) {
        fetchAbortRef.current = controller;
      }

      if (silent) {
        subTabCacheRef.current.clear();
      }

      // Serve cached subtab data immediately (or derive locally when all records are already loaded in memory)
      let hadInstantHit = false;
      if (!append && !silent) {
        const cached = subTabCacheRef.current.get(cacheKey);
        if (cached) {
          setRecords(cached.records);
          setPagination(cached.pagination);
          setMetrics(cached.metrics);
          setCities(cached.cities);
          setPendingRequest(cached.pendingRequest);
          setInitialLoading(false);
          hadInstantHit = true;
        } else if (cityFilter === 'all' && sortBy === 'callbacks_first' && !search.trim()) {
          const allFull = subTabCacheRef.current.get('all|all|all|callbacks_first|');
          if (allFull && !allFull.pagination.hasMore) {
            const derived = allFull.records.filter((rec) => {
              const norm = normalizeOutreachStatus(rec.status);
              if (subTab === 'new' && norm !== 'new') return false;
              if (subTab === 'assigned' && norm === 'new') return false;
              if ((subTab === 'assigned' || subTab === 'all') && statusFilter !== 'all') {
                if (statusFilter === 'demo_scheduled') {
                  return (
                    rec.status === 'converted_to_lead' &&
                    ['scheduled', 'rescheduled', 'followup_scheduled'].includes((rec.converted_demo_status || '').toLowerCase())
                  );
                }
                return norm === statusFilter;
              }
              return true;
            });
            setRecords(derived);
            setPagination({ total: derived.length, offset: 0, limit: PAGE_SIZE, hasMore: false });
            setMetrics(allFull.metrics);
            setCities(allFull.cities);
            setPendingRequest(allFull.pendingRequest);
            setInitialLoading(false);
            hadInstantHit = true;
          }
        }
      }

      try {
        if (append) {
          setIsLoadingMore(true);
        } else if (hadInstantHit || silent || hasLoadedOnceRef.current) {
          setIsFetching(true);
        } else {
          setInitialLoading(true);
        }

        const params = new URLSearchParams();
        params.append('tab', subTab);
        params.append('limit', String(PAGE_SIZE));
        params.append('offset', String(targetOffset));
        params.append('sort', sortBy);
        if (search.trim()) params.append('search', search.trim());
        if (cityFilter !== 'all') params.append('city', cityFilter);
        if ((subTab === 'assigned' || subTab === 'all') && statusFilter !== 'all') {
          params.append('status', statusFilter);
        }

        const res = await fetch(`/api/database?${params.toString()}`, { signal: controller.signal });
        if (!res.ok) throw new Error('Failed to load places data');
        const data = await res.json();
        if (controller.signal.aborted) return;

        const fetched: PlaceRecord[] = data.records || [];
        let mergedRecords: PlaceRecord[] = fetched;
        setRecords((prev) => {
          if (!append) return fetched;
          const seen = new Set(prev.map((p) => p.id));
          mergedRecords = [...prev, ...fetched.filter((p) => !seen.has(p.id))];
          return mergedRecords;
        });

        const nextPagination = data.pagination
          ? data.pagination
          : { total: fetched.length, offset: targetOffset, limit: PAGE_SIZE, hasMore: false };
        const nextMetrics = data.metrics || metrics;
        const nextPending = data.pendingRequest || null;
        const nextCities = data.cities || [];

        setPagination(nextPagination);
        if (data.metrics) setMetrics(data.metrics);
        setPendingRequest(nextPending);
        setCities(nextCities);
        hasLoadedOnceRef.current = true;

        if (!append) {
          if (subTabCacheRef.current.size >= 20) {
            const oldestKey = subTabCacheRef.current.keys().next().value;
            if (oldestKey) subTabCacheRef.current.delete(oldestKey);
          }
          subTabCacheRef.current.set(cacheKey, {
            records: mergedRecords,
            pagination: nextPagination,
            metrics: nextMetrics,
            cities: nextCities,
            pendingRequest: nextPending,
          });
        }

        if (!append && typeof window !== 'undefined' && !sessionStorage.getItem('actor_db_subtab')) {
          if (subTab === 'new' && data.metrics?.unworked_count === 0 && data.metrics?.total_assigned > 0) {
            setSubTab('all');
          }
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        console.error(err);
      } finally {
        if (append || (fetchAbortRef.current === controller && !controller.signal.aborted)) {
          setInitialLoading(false);
          setIsFetching(false);
          setIsLoadingMore(false);
        }
      }
    },
    [subTab, search, statusFilter, cityFilter, sortBy]
  );

  useEffect(() => {
    setRecentlyMovedLabels({});
  }, [subTab, search, statusFilter, cityFilter, sortBy]);

  useEffect(() => {
    const searchChanged = prevSearchRef.current !== search;
    prevSearchRef.current = search;

    if (searchChanged) {
      const timer = setTimeout(() => {
        fetchDatabasePlaces({ offset: 0, append: false });
      }, 180);
      return () => clearTimeout(timer);
    }
    fetchDatabasePlaces({ offset: 0, append: false });
  }, [fetchDatabasePlaces, search]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      fetchDatabasePlaces({ offset: 0, append: false, silent: true });
    }
  }, [refreshTrigger, fetchDatabasePlaces]);

  /**
   * Check whether a record still belongs in the currently active tab/filter after an in-place status update.
   */
  const recordMatchesCurrentView = (rec: PlaceRecord): boolean => {
    const norm = normalizeOutreachStatus(rec.status);
    if (subTab === 'new') {
      return norm === 'new';
    }
    if (subTab === 'assigned' && norm === 'new') {
      return false;
    }
    if (statusFilter !== 'all') {
      if (statusFilter === 'demo_scheduled') {
        return rec.status === 'converted_to_lead' && ['scheduled', 'rescheduled', 'followup_scheduled'].includes((rec.converted_demo_status || '').toLowerCase());
      }
      return norm === statusFilter;
    }
    return true;
  };

  /**
   * Apply a partial/updated PlaceRecord in-place across list state, Inspect Modal, and Notes Modal
   * so the list never flashes "Loading..." on status changes or note additions.
   */
  const applyPlaceUpdateInState = (updatedPlace: PlaceRecord, updatedMetrics?: DatabaseMetrics) => {
    subTabCacheRef.current.clear();
    onDatabaseUpdated?.();
    if (updatedMetrics) {
      setMetrics(updatedMetrics);
    }

    const staysVisible = recordMatchesCurrentView(updatedPlace);
    setRecords((prev) => {
      const exists = prev.some((r) => r.id === updatedPlace.id);
      if (!exists) return prev;
      return prev.map((r) => (r.id === updatedPlace.id ? { ...r, ...updatedPlace } : r));
    });

    // Keep the row pinned in place so the actor doesn't lose position while adding notes or converting.
    setRecentlyMovedLabels((prev) => {
      if (staysVisible) {
        if (!(updatedPlace.id in prev)) return prev;
        const next = { ...prev };
        delete next[updatedPlace.id];
        return next;
      }
      return {
        ...prev,
        [updatedPlace.id]: getOutreachStatusMeta(updatedPlace.status).label,
      };
    });

    setInspectedPlace((prev) => (prev && prev.id === updatedPlace.id ? { ...prev, ...updatedPlace } : prev));
    setNotesModalPlace((prev) => (prev && prev.id === updatedPlace.id ? { ...prev, ...updatedPlace } : prev));
  };

  const commitStatusUpdate = async (
    place: PlaceRecord,
    newStatus: string,
    opts?: { note?: string; callbackAt?: string | null }
  ) => {
    setUpdatingId(place.id);
    try {
      const payload: Record<string, any> = {
        place_id: place.id,
        status: newStatus,
      };
      if (opts?.note && opts.note.trim()) {
        payload.notes = opts.note.trim();
      }
      if (newStatus === 'contact_later' && opts?.callbackAt !== undefined) {
        payload.callback_at = opts.callbackAt || null;
      }

      const res = await fetch('/api/database', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update outreach record');

      if (data.place) {
        applyPlaceUpdateInState(data.place, data.metrics);
      }

      const meta = getOutreachStatusMeta(newStatus);
      showToast(`Status updated to ${meta.label}!`);
      return true;
    } catch (err: any) {
      alert(err.message);
      return false;
    } finally {
      setUpdatingId(null);
    }
  };

  const handleStatusSelectChange = (place: PlaceRecord, nextStatus: string) => {
    const currentNorm = normalizeOutreachStatus(place.status);
    if (nextStatus === currentNorm) return;

    const meta = getOutreachStatusMeta(nextStatus);
    if (meta.promptKind === 'note' || meta.promptKind === 'callback') {
      setStatusPromptModal({
        place,
        targetStatus: nextStatus,
        note: '',
        callbackAt: nextStatus === 'contact_later' ? toLocalDateTimeInput(place.callback_at) : '',
      });
      return;
    }

    commitStatusUpdate(place, nextStatus);
  };

  const handleSubmitStatusPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusPromptModal) return;
    const { place, targetStatus, note, callbackAt } = statusPromptModal;
    const ok = await commitStatusUpdate(place, targetStatus, {
      note,
      callbackAt: targetStatus === 'contact_later' ? callbackAt : undefined,
    });
    if (ok) {
      setStatusPromptModal(null);
    }
  };

  const handleOpenNotesModal = async (place: PlaceRecord) => {
    setNotesModalPlace(place);
    setNewNoteText('');
    setNotesError('');
    setPlaceNotes([]);
    setNotesLoading(true);
    try {
      const res = await fetch(`/api/database/${place.id}/notes`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load personal notes');
      setPlaceNotes(data.notes || []);
    } catch (err: any) {
      setNotesError(err.message || 'Could not load notes');
    } finally {
      setNotesLoading(false);
    }
  };

  const handleAddPersonalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notesModalPlace || !newNoteText.trim()) return;

    setIsSubmittingNote(true);
    setNotesError('');
    try {
      const res = await fetch(`/api/database/${notesModalPlace.id}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: newNoteText.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add note');

      setPlaceNotes((prev) => [data.note, ...prev]);
      setNewNoteText('');

      applyPlaceUpdateInState({
        ...notesModalPlace,
        notes: data.note.content,
        notes_count: data.notes_count ?? (Number(notesModalPlace.notes_count || 0) + 1),
        updated_at: new Date().toISOString(),
      });

      showToast('Personal note saved!');
    } catch (err: any) {
      setNotesError(err.message || 'Failed to save note');
    } finally {
      setIsSubmittingNote(false);
    }
  };

  const handleSubmitBatchRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingReq(true);
    try {
      const res = await fetch('/api/database/request-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preferred_city: reqPreferredCity,
          notes: reqNotes,
          requested_count: reqCount,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to request new data batch');

      showToast('Batch request submitted to admin successfully!', 4000);
      setIsRequestModalOpen(false);
      setReqNotes('');
      setReqPreferredCity('');
      fetchDatabasePlaces({ offset: 0, append: false, silent: true });
    } catch (err: any) {
      alert(err.message);
    } finally {
      setIsSubmittingReq(false);
    }
  };

  const renderStatusBadge = (st: string) => {
    const meta = getOutreachStatusMeta(st);
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          padding: '3px 8px',
          borderRadius: '9999px',
          fontSize: '0.72rem',
          fontWeight: 700,
          color: meta.color,
          background: meta.bgColor,
          border: `1px solid ${meta.borderColor}`,
          whiteSpace: 'nowrap',
        }}
      >
        <span>{meta.icon}</span>
        <span>{meta.label}</span>
      </span>
    );
  };

  const isLowQueue = metrics.unworked_count <= 10;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Toast Alert */}
      {toastMsg && (
        <div
          style={{
            position: 'fixed',
            top: '80px',
            right: '20px',
            left: 'auto',
            maxWidth: 'calc(100vw - 40px)',
            zIndex: 9999,
            background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
            color: '#ffffff',
            padding: '11px 18px',
            borderRadius: 'var(--radius-md)',
            boxShadow: '0 8px 24px rgba(16, 185, 129, 0.4)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontWeight: 600,
            fontSize: '0.88rem',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          <span>✓</span>
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Threshold Alert & Request Button Banner (Shown when remaining <= 10) */}
      {isLowQueue && (
        <div
          className="glass-panel"
          style={{
            padding: '16px 20px',
            background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.15) 0%, rgba(217, 119, 6, 0.08) 100%)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            borderRadius: 'var(--radius-md)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 260px' }}>
            <div
              style={{
                width: '42px',
                height: '42px',
                flexShrink: 0,
                borderRadius: '12px',
                background: 'rgba(245, 158, 11, 0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.35rem',
              }}
            >
              ⚡
            </div>
            <div style={{ minWidth: 0 }}>
              <h4 style={{ fontSize: '0.98rem', fontWeight: 800, color: '#fbbf24' }}>
                {metrics.unworked_count === 0
                  ? 'Your New Prospect Queue is Empty!'
                  : `Only ${metrics.unworked_count} Unworked Prospect Records Remaining!`}
              </h4>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                {pendingRequest
                  ? 'You have a pending data request submitted to the admin team. New prospects will be assigned shortly.'
                  : 'You have reached the threshold (10 or fewer unworked records). You can request a fresh batch of school prospects now.'}
              </p>
            </div>
          </div>

          <div>
            {pendingRequest ? (
              <span
                style={{
                  padding: '8px 14px',
                  borderRadius: 'var(--radius-md)',
                  background: 'rgba(245, 158, 11, 0.2)',
                  color: '#fbbf24',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  border: '1px solid rgba(245, 158, 11, 0.4)',
                }}
              >
                <span>⏳</span>
                <span>Request Pending Admin Fulfillment</span>
              </span>
            ) : (
              <button
                onClick={() => setIsRequestModalOpen(true)}
                className="btn-primary"
                style={{
                  padding: '9px 18px',
                  fontSize: '0.86rem',
                  background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                  boxShadow: '0 4px 14px rgba(245, 158, 11, 0.35)',
                  fontWeight: 700,
                }}
              >
                + Request More Data ⚡
              </button>
            )}
          </div>
        </div>
      )}

      {/* Metrics Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
        <div className="glass-panel" style={{ padding: '14px 18px', borderLeft: '4px solid #38bdf8' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Unworked Fresh Queue
          </span>
          <div style={{ fontSize: '1.55rem', fontWeight: 800, color: metrics.unworked_count <= 10 ? '#fbbf24' : '#38bdf8', marginTop: '4px' }}>
            {metrics.unworked_count}
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '14px 18px', borderLeft: '4px solid #818cf8' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Active Outreach Pipeline
          </span>
          <div style={{ fontSize: '1.55rem', fontWeight: 800, color: '#818cf8', marginTop: '4px' }}>
            {metrics.active_outreach_count}
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '14px 18px', borderLeft: '4px solid #10b981' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            Converted to CRM Leads
          </span>
          <div style={{ fontSize: '1.55rem', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
            {metrics.converted_count}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '6px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '2px', flexWrap: 'wrap' }}>
        <button
          onClick={() => {
            setSubTab('all');
            setStatusFilter('all');
          }}
          style={{
            padding: '9px 14px',
            fontSize: '0.85rem',
            fontWeight: 700,
            background: 'none',
            border: 'none',
            borderBottom: subTab === 'all' ? '2px solid #6366f1' : '2px solid transparent',
            color: subTab === 'all' ? '#ffffff' : 'var(--text-muted)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <span>🏢</span>
          <span>All Assigned ({metrics.total_assigned})</span>
        </button>

        <button
          onClick={() => {
            setSubTab('new');
            setStatusFilter('all');
          }}
          style={{
            padding: '9px 14px',
            fontSize: '0.85rem',
            fontWeight: 700,
            background: 'none',
            border: 'none',
            borderBottom: subTab === 'new' ? '2px solid #38bdf8' : '2px solid transparent',
            color: subTab === 'new' ? '#ffffff' : 'var(--text-muted)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <span>📋</span>
          <span>New Queue ({metrics.unworked_count})</span>
        </button>

        <button
          onClick={() => {
            setSubTab('assigned');
            setStatusFilter('all');
          }}
          style={{
            padding: '9px 14px',
            fontSize: '0.85rem',
            fontWeight: 700,
            background: 'none',
            border: 'none',
            borderBottom: subTab === 'assigned' ? '2px solid #818cf8' : '2px solid transparent',
            color: subTab === 'assigned' ? '#ffffff' : 'var(--text-muted)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <span>🎯</span>
          <span>Active Pipeline ({metrics.active_outreach_count + metrics.converted_count})</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div
        className="glass-panel"
        style={{
          padding: '12px 16px',
          display: 'flex',
          gap: '10px',
          alignItems: 'center',
          flexWrap: 'wrap',
          background: 'rgba(15, 23, 42, 0.75)',
        }}
      >
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <input
            type="text"
            placeholder="Search prospect by school name, city, phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input-field"
            style={{ width: '100%', padding: '8px 12px', fontSize: '0.85rem' }}
          />
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', flex: '0 1 auto', maxWidth: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <label style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>City:</label>
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="input-field"
              style={{ padding: '7px 10px', fontSize: '0.82rem', background: '#0f172a', color: '#ffffff', maxWidth: '170px' }}
            >
              <option value="all">All Cities</option>
              {cities.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {(subTab === 'assigned' || subTab === 'all') && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <label style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Outreach:</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="input-field"
                style={{ padding: '7px 10px', fontSize: '0.82rem', background: '#0f172a', color: '#ffffff', maxWidth: '230px' }}
              >
                <option value="all">All Outreach Stages ({metrics.total_assigned || 0})</option>
                {SELECTABLE_OUTREACH_STATUSES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.icon} {st.selectLabel} ({metrics.status_counts?.[st.id] || 0})
                  </option>
                ))}
                <option value="demo_scheduled">📅 Demo Scheduled ({metrics.status_counts?.demo_scheduled || 0})</option>
                <option value="converted_to_lead">🎯 Converted to Lead ({metrics.status_counts?.converted_to_lead || 0})</option>
              </select>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <label style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Sort:</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="input-field"
              style={{ padding: '7px 10px', fontSize: '0.82rem', background: '#0f172a', color: '#ffffff', maxWidth: '190px' }}
            >
              <option value="callbacks_first">Callbacks &amp; Latest</option>
              <option value="updated_desc">Recently Updated</option>
              <option value="updated_asc">Least Recently Worked</option>
              <option value="assigned_desc">Newly Assigned</option>
              <option value="assigned_asc">Oldest Assigned (FIFO)</option>
              <option value="name_asc">School Name (A–Z)</option>
            </select>
          </div>

          {(search || cityFilter !== 'all' || statusFilter !== 'all' || sortBy !== 'callbacks_first') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCityFilter('all');
                setStatusFilter('all');
                setSortBy('callbacks_first');
              }}
              className="btn-secondary"
              style={{ padding: '6px 10px', fontSize: '0.78rem', color: '#f87171' }}
            >
              ✕ Reset
            </button>
          )}
        </div>
      </div>

      {/* Active Filter & Sync Status Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          padding: '6px 12px',
          background: 'rgba(56, 189, 248, 0.06)',
          border: '1px solid rgba(56, 189, 248, 0.16)',
          borderRadius: 'var(--radius-sm)',
          fontSize: '0.8rem',
          color: 'var(--text-secondary)',
        }}
      >
        <span>
          Showing <strong>{records.length}</strong> of <strong>{pagination.total}</strong> prospects
          {statusFilter !== 'all' && <> in <strong>{getOutreachStatusMeta(statusFilter).label}</strong></>}
          {cityFilter !== 'all' && <> for <strong>{cityFilter}</strong></>}
          {search.trim() && <> matching &quot;<strong>{search}</strong>&quot;</>}
        </span>
        {isFetching && (
          <span style={{ color: '#38bdf8', fontWeight: 600, fontSize: '0.76rem' }}>
            ⟳ Syncing...
          </span>
        )}
      </div>

      {/* Prospects Working Queue List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {initialLoading && records.length === 0 ? (
          <div className="glass-panel" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Loading prospect records...
          </div>
        ) : records.length === 0 ? (
          <div className="glass-panel" style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--text-muted)' }}>
            <div style={{ fontSize: '2rem', marginBottom: '8px' }}>📭</div>
            <h4 style={{ fontSize: '1.08rem', fontWeight: 700, color: '#ffffff', marginBottom: '4px' }}>
              {subTab === 'new' ? 'No New Unworked Prospects' : subTab === 'all' ? 'No Assigned Prospects Found' : 'No Outreach Records Found'}
            </h4>
            <p style={{ fontSize: '0.85rem', maxWidth: '440px', margin: '0 auto' }}>
              {subTab === 'new'
                ? metrics.total_assigned > 0
                  ? `All assigned prospects have been contacted! You currently have ${metrics.active_outreach_count} records in your Active Pipeline.`
                  : isLowQueue
                  ? 'Your unworked queue is clear. Click "Request More Data" above to receive a new batch from the central pool.'
                  : 'All assigned records have been contacted or moved into your outreach pipeline.'
                : 'No records matching your search or stage filters.'}
            </p>
            {search.trim() && subTab !== 'all' && (
              <div style={{ marginTop: '14px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setSubTab('all');
                  }}
                  className="btn-primary"
                  style={{ padding: '8px 16px', fontSize: '0.84rem' }}
                >
                  🔍 Search Across All Assigned Prospects
                </button>
              </div>
            )}
            {subTab === 'new' && metrics.total_assigned > 0 && (
              <div style={{ marginTop: '16px', display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setSubTab('assigned')}
                  className="btn-primary"
                  style={{ padding: '8px 18px', fontSize: '0.84rem' }}
                >
                  View Active Pipeline ({metrics.active_outreach_count + metrics.converted_count}) ➔
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('all')}
                  className="btn-secondary"
                  style={{ padding: '8px 18px', fontSize: '0.84rem' }}
                >
                  View All Assigned Data ({metrics.total_assigned})
                </button>
              </div>
            )}
          </div>
        ) : (
          records.map((place) => {
            const safeWebsite = sanitizeHttpUrl(place.website);
            const safeMaps = sanitizeHttpUrl(place.maps_url);
            const statusMeta = getOutreachStatusMeta(place.status);
            const noteCount = Number(place.notes_count || 0);
            const hasSavedNote = noteCount > 0 || Boolean(place.notes);

            return (
              <div
                key={place.id}
                className="glass-panel"
                style={{
                  padding: '16px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  borderLeft: `4px solid ${statusMeta.color}`,
                }}
              >
                {/* Card Header: School Name + Primary Call & Convert */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                  <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <h3 style={{ fontSize: '1.08rem', fontWeight: 800, color: '#ffffff', wordBreak: 'break-word' }}>
                        {place.name}
                      </h3>
                      {renderStatusBadge(place.status)}
                      {place.converted_lead_code && (
                        <span className="enterprise-code-pill" style={{ color: '#10b981', fontWeight: 700, fontSize: '0.73rem' }}>
                          Lead: {place.converted_lead_code}
                        </span>
                      )}
                      {place.converted_lead_id && (() => {
                        const effDemo = resolveEffectiveDemoStatus(place.converted_demo_status, place.converted_lead_status, Boolean(place.converted_demo_date));
                        const dm = getDemoStatusMeta(effDemo);
                        return (
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: '9999px',
                              fontSize: '0.71rem',
                              fontWeight: 700,
                              color: dm.color,
                              background: dm.bgColor,
                              border: `1px solid ${dm.borderColor}`,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                            title={
                              effDemo === 'completed' && (place.converted_demo_completed_at || place.converted_demo_updated_at)
                                ? `Completed: ${formatCompactDateTimeIST(place.converted_demo_completed_at || place.converted_demo_updated_at)}${place.converted_demo_date ? ` • Scheduled: ${formatSlotDate(place.converted_demo_date)} ${formatSlotTime(place.converted_demo_time)}` : ''}`
                                : place.converted_demo_date
                                  ? `Scheduled: ${formatSlotDate(place.converted_demo_date)} ${formatSlotTime(place.converted_demo_time)}`
                                  : undefined
                            }
                          >
                            <span>{dm.icon}</span>
                            <span>{dm.label}</span>
                          </span>
                        );
                      })()}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '6px', fontSize: '0.8rem', color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
                      <span>📍 {[place.area, place.city, place.country].filter(Boolean).join(', ') || '—'}</span>
                      {place.rating && (
                        <span style={{ color: '#fbbf24', fontWeight: 700 }}>
                          ★ {place.rating} ({place.rating_count || 0})
                        </span>
                      )}
                      <span style={{ color: 'var(--text-muted)' }}>
                        Type: {place.primary_type ? place.primary_type.replace(/_/g, ' ') : 'School'}
                      </span>
                      {safeWebsite && (
                        <a href={safeWebsite} target="_blank" rel="noopener noreferrer" style={{ color: '#38bdf8', textDecoration: 'none' }}>
                          🌐 Website ↗
                        </a>
                      )}
                      {safeMaps && (
                        <a href={safeMaps} target="_blank" rel="noopener noreferrer" style={{ color: '#34d399', textDecoration: 'none' }}>
                          🗺️ Maps ↗
                        </a>
                      )}
                      {place.assigned_at && (
                        <span style={{ color: 'var(--text-muted)' }}>
                          📥 Assigned: {formatCompactDateTimeIST(place.assigned_at)}
                        </span>
                      )}
                      {(place.updated_at || place.last_contacted_at) && (
                        <span style={{ color: 'var(--text-muted)' }}>
                          🕒 Updated: {formatCompactDateTimeIST(place.updated_at || place.last_contacted_at)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Header Primary Actions: Call + Convert (Inspect moved to bottom-right) */}
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    {place.primary_phone && (
                      <a
                        href={`tel:${place.primary_phone}`}
                        style={{
                          padding: '7px 14px',
                          borderRadius: 'var(--radius-md)',
                          background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                          color: '#ffffff',
                          fontWeight: 700,
                          fontSize: '0.84rem',
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          boxShadow: '0 4px 12px rgba(2, 132, 199, 0.35)',
                        }}
                      >
                        <span>📞 Call:</span>
                        <span>{place.primary_phone}</span>
                      </a>
                    )}

                    {place.alternative_phone && (
                      <a
                        href={`tel:${place.alternative_phone}`}
                        className="btn-secondary"
                        style={{ padding: '7px 12px', fontSize: '0.82rem' }}
                      >
                        Alt: {place.alternative_phone}
                      </a>
                    )}

                    {!place.converted_lead_id && place.status !== 'converted_to_lead' ? (
                      <button
                        type="button"
                        onClick={() => onConvertToLead(place)}
                        className="btn-primary"
                        style={{
                          padding: '7px 14px',
                          fontSize: '0.84rem',
                          background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                        }}
                      >
                        <span>🎯</span>
                        <span>Convert to Lead ↗</span>
                      </button>
                    ) : onOpenLead && place.converted_lead_id ? (
                      <button
                        type="button"
                        onClick={() => onOpenLead(place.converted_lead_id!, place.converted_lead_code)}
                        title="Open this lead in My Generated Leads"
                        style={{
                          padding: '6px 12px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          background: 'rgba(16, 185, 129, 0.15)',
                          color: '#34d399',
                          border: '1px solid rgba(16, 185, 129, 0.38)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          cursor: 'pointer',
                        }}
                      >
                        <span>✅ Lead: {place.converted_lead_code || 'Converted'}</span>
                        <span style={{ fontSize: '0.75rem', textDecoration: 'underline' }}>View ↗</span>
                      </button>
                    ) : (
                      <span
                        style={{
                          padding: '6px 12px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          background: 'rgba(16, 185, 129, 0.15)',
                          color: '#34d399',
                          border: '1px solid rgba(16, 185, 129, 0.3)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <span>✅ Lead: {place.converted_lead_code || 'Converted'}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Bottom Action Row: STATUS + Dropdown + Notes next to it (left) | Inspect button (right) */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap',
                    padding: '9px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'rgba(15, 23, 42, 0.65)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1 1 auto', minWidth: 0 }}>
                    {place.status === 'converted_to_lead' || place.converted_lead_id ? (
                      <span
                        style={{
                          padding: '5px 11px',
                          borderRadius: '9999px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          background: 'rgba(16, 185, 129, 0.15)',
                          color: '#34d399',
                          border: '1px solid rgba(16, 185, 129, 0.35)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          flexWrap: 'wrap',
                        }}
                        title="This prospect has been converted into a CRM Lead. Status is finalized."
                      >
                        <span>🎯 Converted to Lead</span>
                        {place.converted_lead_code && (
                          <span style={{ color: '#ffffff', background: 'rgba(16, 185, 129, 0.4)', padding: '1px 6px', borderRadius: '4px', fontSize: '0.74rem' }}>
                            {place.converted_lead_code}
                          </span>
                        )}
                        {(() => {
                          const effDemo = resolveEffectiveDemoStatus(
                            place.converted_demo_status,
                            place.converted_lead_status,
                            Boolean(place.converted_demo_date)
                          );
                          if (effDemo === 'completed') {
                            const doneAt =
                              formatCompactDateTimeIST(place.converted_demo_completed_at || place.converted_demo_updated_at) ||
                              [formatSlotDate(place.converted_demo_date), formatSlotTime(place.converted_demo_time)].filter(Boolean).join(' ');
                            return doneAt ? (
                              <span style={{ color: '#6ee7b7', fontSize: '0.74rem', fontWeight: 600 }}>
                                • ✅ {doneAt}
                              </span>
                            ) : null;
                          }
                          if (effDemo === 'cancelled') {
                            return (
                              <span style={{ color: '#fca5a5', fontSize: '0.74rem', fontWeight: 600 }}>
                                • ❌ Cancelled
                              </span>
                            );
                          }
                          return place.converted_demo_date ? (
                            <span style={{ color: '#67e8f9', fontSize: '0.74rem', fontWeight: 600 }}>
                              • 📅 {formatSlotDate(place.converted_demo_date)} {formatSlotTime(place.converted_demo_time)}
                            </span>
                          ) : null;
                        })()}
                      </span>
                    ) : (
                      <select
                        aria-label="Outreach Status"
                        disabled={updatingId === place.id}
                        value={normalizeOutreachStatus(place.status)}
                        onChange={(e) => handleStatusSelectChange(place, e.target.value)}
                        className="input-field"
                        style={{
                          width: 'auto',
                          minWidth: '185px',
                          maxWidth: '100%',
                          padding: '6px 10px',
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          background: '#090d16',
                          color: statusMeta.color,
                          border: '1px solid rgba(255, 255, 255, 0.14)',
                          cursor: 'pointer',
                        }}
                      >
                        {SELECTABLE_OUTREACH_STATUSES.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.icon} {st.selectLabel}
                          </option>
                        ))}
                      </select>
                    )}

                    {/* Notes Button next to Status */}
                    <button
                      type="button"
                      onClick={() => handleOpenNotesModal(place)}
                      className="btn-secondary"
                      style={{
                        padding: '6px 11px',
                        fontSize: '0.78rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        background: hasSavedNote ? 'rgba(16, 185, 129, 0.12)' : 'rgba(255, 255, 255, 0.04)',
                        borderColor: hasSavedNote ? 'rgba(16, 185, 129, 0.4)' : undefined,
                        color: hasSavedNote ? '#34d399' : 'var(--text-secondary)',
                        fontWeight: hasSavedNote ? 700 : 500,
                      }}
                    >
                      <span>📝</span>
                      <span>
                        {noteCount > 0 ? `Notes (${noteCount})` : place.notes ? 'Notes (Saved)' : 'Notes'}
                      </span>
                    </button>

                    {place.callback_at && (
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '0.73rem',
                          fontWeight: 600,
                          background: 'rgba(99, 102, 241, 0.15)',
                          color: '#a5b4fc',
                          border: '1px solid rgba(99, 102, 241, 0.35)',
                        }}
                      >
                        📅 Callback: {formatDateTimeIST(place.callback_at)}
                      </span>
                    )}

                    {recentlyMovedLabels[place.id] && (
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          background: 'rgba(16, 185, 129, 0.14)',
                          color: '#6ee7b7',
                          border: '1px solid rgba(16, 185, 129, 0.35)',
                        }}
                        title="Kept visible so you can add notes or convert without losing your place; will filter on refresh."
                      >
                        ✓ Moved to {recentlyMovedLabels[place.id]} (stays until refresh)
                      </span>
                    )}

                    {updatingId === place.id && (
                      <span style={{ fontSize: '0.74rem', color: '#38bdf8' }}>Saving...</span>
                    )}
                  </div>

                  {/* Inspect Button in bottom-right */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={() => setInspectedPlace(place)}
                      className="btn-secondary"
                      style={{ padding: '6px 12px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                      title="Open full prospect details modal"
                    >
                      <span>🔍</span>
                      <span>Inspect</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* Load More Pagination Control */}
        {pagination.hasMore && (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '6px' }}>
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={() => fetchDatabasePlaces({ offset: records.length, append: true })}
              className="btn-secondary"
              style={{
                padding: '10px 24px',
                fontSize: '0.88rem',
                fontWeight: 700,
                borderColor: 'rgba(56, 189, 248, 0.35)',
                color: '#38bdf8',
              }}
            >
              {isLoadingMore
                ? 'Loading more prospects...'
                : `Load More Prospects (${Math.max(0, pagination.total - records.length)} remaining)`}
            </button>
          </div>
        )}
      </div>

      {/* STATUS CHANGE NOTE / CALLBACK PROMPT MODAL */}
      {statusPromptModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(5, 8, 16, 0.8)',
            backdropFilter: 'blur(8px)',
            zIndex: 1350,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
          onClick={() => setStatusPromptModal(null)}
        >
          <div
            className="glass-panel"
            style={{
              width: '100%',
              maxWidth: '480px',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '22px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
              <div>
                <div style={{ marginBottom: '6px' }}>{renderStatusBadge(statusPromptModal.targetStatus)}</div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#ffffff' }}>
                  Update Status: {statusPromptModal.place.name}
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Optional remarks added here are saved to your Personal Notes (newest first).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStatusPromptModal(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.15rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitStatusPrompt} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {statusPromptModal.targetStatus === 'contact_later' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    Callback Date &amp; Time (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={statusPromptModal.callbackAt}
                    onChange={(e) => setStatusPromptModal({ ...statusPromptModal, callbackAt: e.target.value })}
                    className="input-field"
                    style={{ width: '100%', colorScheme: 'dark', background: '#0f172a' }}
                  />
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '5px' }}>
                  Personal Note / Remarks (Optional)
                </label>
                <textarea
                  rows={3}
                  autoFocus
                  placeholder={
                    statusPromptModal.targetStatus === 'has_own_erp'
                      ? 'e.g. Mentioned in-house software team; check contract renewal window...'
                      : statusPromptModal.targetStatus === 'has_3rd_party_erp'
                      ? 'e.g. Currently using XYZ ERP until March; open to comparing...'
                      : statusPromptModal.targetStatus === 'contact_later'
                      ? 'e.g. Principal asked to call back after 4 PM...'
                      : 'Enter optional call outcome or remarks...'
                  }
                  value={statusPromptModal.note}
                  onChange={(e) => setStatusPromptModal({ ...statusPromptModal, note: e.target.value })}
                  className="input-field"
                  style={{ width: '100%', resize: 'vertical', background: '#0f172a' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setStatusPromptModal(null)}
                  className="btn-secondary"
                  disabled={updatingId === statusPromptModal.place.id}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={updatingId === statusPromptModal.place.id}
                >
                  {updatingId === statusPromptModal.place.id ? 'Saving...' : 'Save Status Update ✓'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PERSONAL NOTES MODAL (Add Textarea at Top -> Chronological Notes List Below) */}
      {notesModalPlace && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(5, 8, 16, 0.82)',
            backdropFilter: 'blur(8px)',
            zIndex: 1360,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
          onClick={() => setNotesModalPlace(null)}
        >
          <div
            className="glass-panel"
            style={{
              width: '100%',
              maxWidth: '580px',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              background: '#0b1120',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div style={{ padding: '18px 22px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h3 style={{ fontSize: '1.12rem', fontWeight: 800, color: '#ffffff', margin: 0 }}>
                    📝 Personal Notes
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowNotesPrivacyInfo((prev) => !prev)}
                    title="Personal Notes are visible only to you (assigned owner) and Administrators."
                    aria-label="Personal Notes privacy info"
                    style={{
                      width: '20px',
                      height: '20px',
                      borderRadius: '9999px',
                      border: '1px solid rgba(148, 163, 184, 0.45)',
                      background: showNotesPrivacyInfo ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.06)',
                      color: showNotesPrivacyInfo ? '#38bdf8' : 'var(--text-secondary)',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      lineHeight: 1,
                    }}
                  >
                    i
                  </button>
                  {renderStatusBadge(notesModalPlace.status)}
                  {(normalizeOutreachStatus(notesModalPlace.status) === 'contact_later' || Boolean(notesModalPlace.callback_at)) && (
                    <span
                      style={{
                        padding: '3px 9px',
                        borderRadius: '9999px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        background: 'rgba(99, 102, 241, 0.18)',
                        color: '#a5b4fc',
                        border: '1px solid rgba(99, 102, 241, 0.4)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {notesModalPlace.callback_at
                        ? `📅 Callback: ${formatDateTimeIST(notesModalPlace.callback_at)}`
                        : '📅 Callback time not set'}
                    </span>
                  )}
                </div>
                {showNotesPrivacyInfo && (
                  <p style={{ fontSize: '0.75rem', color: '#fcd34d', marginTop: '6px', background: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.22)', borderRadius: '6px', padding: '6px 10px' }}>
                    🔒 Personal Notes are visible only to you (assigned owner) and Administrators.
                  </p>
                )}
                <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '4px', wordBreak: 'break-word' }}>
                  {notesModalPlace.name} {[notesModalPlace.city].filter(Boolean).join(', ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotesModalPlace(null)}
                style={{
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-muted)',
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                ✕
              </button>
            </div>

            {/* Scrollable Body */}
            <div style={{ padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* First: Add Note Textarea */}
              <form onSubmit={handleAddPersonalNote} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <textarea
                  rows={3}
                  placeholder="Write a personal note (Ctrl+Enter or click Add Note)..."
                  value={newNoteText}
                  onChange={(e) => setNewNoteText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && newNoteText.trim()) {
                      handleAddPersonalNote(e);
                    }
                  }}
                  className="input-field"
                  style={{ width: '100%', resize: 'vertical', background: '#0f172a', fontSize: '0.86rem' }}
                />
                {notesError && (
                  <div style={{ fontSize: '0.78rem', color: '#fca5a5' }}>{notesError}</div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="submit"
                    disabled={isSubmittingNote || !newNoteText.trim()}
                    className="btn-primary"
                    style={{ padding: '8px 18px', fontSize: '0.84rem' }}
                  >
                    {isSubmittingNote ? 'Adding...' : 'Add Personal Note'}
                  </button>
                </div>
              </form>

              {/* Old Notes (Newest First) */}
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Saved Notes History ({placeNotes.length}) — Latest First
                </div>

                {notesLoading ? (
                  <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                    Loading notes...
                  </div>
                ) : placeNotes.length === 0 ? (
                  <div style={{ padding: '18px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem', background: 'rgba(255,255,255,0.02)', borderRadius: '8px' }}>
                    No personal notes added yet for this prospect.
                  </div>
                ) : (
                  placeNotes.map((note) => {
                    const ctxMeta = note.status_context ? getOutreachStatusMeta(note.status_context) : null;
                    return (
                      <div
                        key={note.id}
                        style={{
                          padding: '12px 14px',
                          background: 'rgba(255, 255, 255, 0.02)',
                          border: '1px solid var(--border-subtle)',
                          borderLeft: `3px solid ${ctxMeta ? ctxMeta.color : '#818cf8'}`,
                          borderRadius: '8px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', fontSize: '0.74rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <strong style={{ color: '#e2e8f0' }}>
                              {note.author_name || user?.name || 'Owner'}
                              {note.author_code ? ` (${note.author_code})` : ''}
                            </strong>
                            {ctxMeta && (
                              <span
                                style={{
                                  padding: '1px 7px',
                                  borderRadius: '9999px',
                                  fontSize: '0.69rem',
                                  fontWeight: 700,
                                  color: ctxMeta.color,
                                  background: ctxMeta.bgColor,
                                  border: `1px solid ${ctxMeta.borderColor}`,
                                }}
                              >
                                {ctxMeta.icon} {ctxMeta.label}
                              </span>
                            )}
                          </div>
                          <span style={{ color: 'var(--text-muted)' }}>
                            {formatDateTimeIST(note.created_at)}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                          {note.content}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REQUEST MORE DATA MODAL */}
      {isRequestModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(5, 8, 16, 0.8)',
            backdropFilter: 'blur(8px)',
            zIndex: 1300,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
          onClick={() => setIsRequestModalOpen(false)}
        >
          <div
            className="glass-panel"
            style={{ width: '100%', maxWidth: '480px', maxHeight: '90vh', overflowY: 'auto', padding: '22px', display: 'flex', flexDirection: 'column', gap: '16px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#ffffff' }}>⚡ Request New Prospects Batch</h3>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Your remaining queue is {metrics.unworked_count} records. Submit a request to admin for fresh data.
                </p>
              </div>
              <button type="button" onClick={() => setIsRequestModalOpen(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>✕</button>
            </div>

            <form onSubmit={handleSubmitBatchRequest} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Requested Batch Size
                </label>
                <select
                  value={reqCount}
                  onChange={(e) => setReqCount(parseInt(e.target.value, 10))}
                  className="input-field"
                  style={{ width: '100%', background: '#0f172a', color: '#ffffff' }}
                >
                  <option value={25}>25 Fresh Prospects</option>
                  <option value={50}>50 Fresh Prospects</option>
                  <option value={100}>100 Fresh Prospects</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Preferred City / Region (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Pune, Mumbai, Bangalore..."
                  value={reqPreferredCity}
                  onChange={(e) => setReqPreferredCity(e.target.value)}
                  className="input-field"
                  style={{ width: '100%' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Notes / Preference for Admin (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. High schools preferred, completed previous batch."
                  value={reqNotes}
                  onChange={(e) => setReqNotes(e.target.value)}
                  className="input-field"
                  style={{ width: '100%', resize: 'none' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <button type="button" onClick={() => setIsRequestModalOpen(false)} className="btn-secondary" disabled={isSubmittingReq}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={isSubmittingReq} style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)' }}>
                  {isSubmittingReq ? 'Submitting...' : 'Submit Request to Admin ⚡'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CENTERED INSPECT PROSPECT MODAL */}
      {inspectedPlace && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(5, 8, 16, 0.82)',
            backdropFilter: 'blur(8px)',
            zIndex: 1200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '14px',
            animation: 'fadeIn 0.15s ease',
          }}
          onClick={() => setInspectedPlace(null)}
        >
          <div
            className="glass-panel"
            style={{
              width: '100%',
              maxWidth: '760px',
              maxHeight: '90vh',
              background: '#0b1120',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.65)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ padding: '18px 22px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{ minWidth: 0 }}>
                <span className="enterprise-code-pill" style={{ color: '#38bdf8', fontSize: '0.75rem' }}>
                  {inspectedPlace.place_id}
                </span>
                <h2 style={{ fontSize: '1.22rem', fontWeight: 800, color: '#ffffff', marginTop: '6px', wordBreak: 'break-word' }}>
                  {inspectedPlace.name}
                </h2>
                <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {renderStatusBadge(inspectedPlace.status)}
                  {(normalizeOutreachStatus(inspectedPlace.status) === 'contact_later' || Boolean(inspectedPlace.callback_at)) && (
                    <span
                      style={{
                        padding: '3px 9px',
                        borderRadius: '9999px',
                        fontSize: '0.73rem',
                        fontWeight: 700,
                        background: 'rgba(99, 102, 241, 0.18)',
                        color: '#a5b4fc',
                        border: '1px solid rgba(99, 102, 241, 0.4)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {inspectedPlace.callback_at
                        ? `📅 Callback: ${formatDateTimeIST(inspectedPlace.callback_at)}`
                        : '📅 Callback time not set'}
                    </span>
                  )}
                  {inspectedPlace.converted_lead_code && (
                    <span className="enterprise-code-pill" style={{ color: '#10b981', fontWeight: 700, fontSize: '0.74rem' }}>
                      Lead: {inspectedPlace.converted_lead_code}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedPlace(null)}
                style={{
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-muted)',
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                ✕
              </button>
            </div>

            {/* Scrollable Body */}
            <div style={{ padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Quick Call, Status, Notes & Convert Bar inside Modal */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  padding: '12px 14px',
                  background: 'rgba(15, 23, 42, 0.7)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                }}
              >
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {inspectedPlace.primary_phone && (
                    <a
                      href={`tel:${inspectedPlace.primary_phone}`}
                      style={{
                        flex: '1 1 160px',
                        padding: '9px 14px',
                        borderRadius: 'var(--radius-md)',
                        background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                        color: '#ffffff',
                        fontWeight: 700,
                        fontSize: '0.86rem',
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <span>📞 Call:</span>
                      <span>{inspectedPlace.primary_phone}</span>
                    </a>
                  )}

                  {inspectedPlace.alternative_phone && (
                    <a
                      href={`tel:${inspectedPlace.alternative_phone}`}
                      className="btn-secondary"
                      style={{ padding: '9px 14px', fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                    >
                      <span>📞 Alt:</span>
                      <span>{inspectedPlace.alternative_phone}</span>
                    </a>
                  )}

                  {!inspectedPlace.converted_lead_id && inspectedPlace.status !== 'converted_to_lead' && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = inspectedPlace;
                        setInspectedPlace(null);
                        onConvertToLead(target);
                      }}
                      className="btn-primary"
                      style={{
                        padding: '9px 16px',
                        fontSize: '0.85rem',
                        background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <span>🎯</span>
                      <span>Convert to Lead ↗</span>
                    </button>
                  )}
                </div>

                {/* Inline Status & Notes controls inside Inspect Modal */}
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 auto', minWidth: 0 }}>
                    {inspectedPlace.status === 'converted_to_lead' || inspectedPlace.converted_lead_id ? (
                      onOpenLead && inspectedPlace.converted_lead_id ? (
                        <button
                          type="button"
                          onClick={() => {
                            const targetId = inspectedPlace.converted_lead_id!;
                            const targetCode = inspectedPlace.converted_lead_code;
                            setInspectedPlace(null);
                            onOpenLead(targetId, targetCode);
                          }}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '6px',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            background: 'rgba(16, 185, 129, 0.16)',
                            border: '1px solid rgba(16, 185, 129, 0.4)',
                            color: '#34d399',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <span>🎯 View {inspectedPlace.converted_lead_code || 'Lead'} in Leads List ↗</span>
                        </button>
                      ) : (
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#34d399' }}>
                          🎯 Converted ({inspectedPlace.converted_lead_code || 'Lead'})
                        </span>
                      )
                    ) : (
                      <select
                        aria-label="Outreach Status"
                        disabled={updatingId === inspectedPlace.id}
                        value={normalizeOutreachStatus(inspectedPlace.status)}
                        onChange={(e) => handleStatusSelectChange(inspectedPlace, e.target.value)}
                        className="input-field"
                        style={{
                          width: 'auto',
                          minWidth: '190px',
                          maxWidth: '100%',
                          padding: '6px 10px',
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          background: '#090d16',
                          color: getOutreachStatusMeta(inspectedPlace.status).color,
                          border: '1px solid rgba(255, 255, 255, 0.14)',
                        }}
                      >
                        {SELECTABLE_OUTREACH_STATUSES.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.icon} {st.selectLabel}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenNotesModal(inspectedPlace)}
                    className="btn-secondary"
                    style={{
                      padding: '7px 14px',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      color: Number(inspectedPlace.notes_count || 0) > 0 || inspectedPlace.notes ? '#34d399' : '#e2e8f0',
                      borderColor: Number(inspectedPlace.notes_count || 0) > 0 || inspectedPlace.notes ? 'rgba(16, 185, 129, 0.4)' : undefined,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <span>📝</span>
                    <span>
                      {Number(inspectedPlace.notes_count || 0) > 0
                        ? `Personal Notes (${inspectedPlace.notes_count})`
                        : 'Personal Notes'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Converted Lead & Demo Card (when converted) */}
              {inspectedPlace.converted_lead_id && (() => {
                const effDemo = resolveEffectiveDemoStatus(
                  inspectedPlace.converted_demo_status,
                  inspectedPlace.converted_lead_status,
                  Boolean(inspectedPlace.converted_demo_date)
                );
                const dm = getDemoStatusMeta(effDemo);
                const safeMeetUrl = sanitizeHttpUrl(inspectedPlace.converted_demo_meet_url);
                return (
                  <div style={{ padding: '14px 16px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)', borderRadius: 'var(--radius-md)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#34d399', textTransform: 'uppercase' }}>
                        🎯 Converted CRM Lead ({inspectedPlace.converted_lead_code})
                      </span>
                      <span
                        style={{
                          padding: '2px 9px',
                          borderRadius: '9999px',
                          fontSize: '0.73rem',
                          fontWeight: 700,
                          color: dm.color,
                          background: dm.bgColor,
                          border: `1px solid ${dm.borderColor}`,
                        }}
                      >
                        {dm.icon} {dm.label}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <span>
                        <strong>Lead Stage:</strong> {(inspectedPlace.converted_lead_status || 'assigned').replace(/_/g, ' ')}
                      </span>
                      {inspectedPlace.converted_demo_date && (
                        <span>
                          <strong>Demo Slot:</strong> {formatSlotDate(inspectedPlace.converted_demo_date)} {formatSlotTime(inspectedPlace.converted_demo_time)} ({inspectedPlace.converted_demo_mode || 'Virtual Meet'})
                        </span>
                      )}
                      {(inspectedPlace.converted_demo_completed_at || (effDemo === 'completed' && inspectedPlace.converted_demo_updated_at)) && (
                        <span style={{ color: '#34d399', fontWeight: 600 }}>
                          {effDemo === 'completed'
                            ? `✅ Completed on ${formatDateTimeIST(inspectedPlace.converted_demo_completed_at || inspectedPlace.converted_demo_updated_at)}`
                            : `✓ Prior demo completed on ${formatDateTimeIST(inspectedPlace.converted_demo_completed_at)}`}
                        </span>
                      )}
                      {safeMeetUrl && (
                        <a href={safeMeetUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#38bdf8', fontWeight: 700, textDecoration: 'none' }}>
                          🎥 Join Meet ↗
                        </a>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Complete Metadata Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', background: 'rgba(255, 255, 255, 0.02)', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}>
                <div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Primary Phone</span>
                  <div style={{ marginTop: '2px', fontWeight: 600, color: '#38bdf8' }}>{inspectedPlace.primary_phone || '—'}</div>
                </div>

                <div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Alternative Phone</span>
                  <div style={{ marginTop: '2px', fontWeight: 600 }}>{inspectedPlace.alternative_phone || '—'}</div>
                </div>

                <div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Area &amp; City</span>
                  <div style={{ marginTop: '2px', fontWeight: 600 }}>
                    {[inspectedPlace.area, inspectedPlace.city].filter(Boolean).join(', ') || '—'}
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>State, Pincode &amp; Country</span>
                  <div style={{ marginTop: '2px', color: 'var(--text-secondary)' }}>
                    {[inspectedPlace.state, inspectedPlace.postal_code, inspectedPlace.country].filter(Boolean).join(', ') || '—'}
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Google Rating</span>
                  <div style={{ marginTop: '2px', color: '#fbbf24', fontWeight: 700 }}>
                    ★ {inspectedPlace.rating || 'N/A'} ({inspectedPlace.rating_count || 0} reviews)
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Business Status</span>
                  <div style={{ marginTop: '2px', color: inspectedPlace.business_status === 'OPERATIONAL' ? '#34d399' : 'var(--text-secondary)', fontWeight: 600 }}>
                    {inspectedPlace.business_status || 'OPERATIONAL'}
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Assigned At</span>
                  <div style={{ marginTop: '2px', fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                    {inspectedPlace.assigned_at ? formatDateTimeIST(inspectedPlace.assigned_at) : '—'}
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Last Contacted</span>
                  <div style={{ marginTop: '2px', fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                    {inspectedPlace.last_contacted_at ? formatDateTimeIST(inspectedPlace.last_contacted_at) : 'Not contacted'}
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Last Updated</span>
                  <div style={{ marginTop: '2px', fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                    {inspectedPlace.updated_at ? formatDateTimeIST(inspectedPlace.updated_at) : '—'}
                  </div>
                </div>

                <div style={{ gridColumn: '1 / -1' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Full Address</span>
                  <div style={{ marginTop: '2px', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                    {inspectedPlace.formatted_address ||
                      inspectedPlace.street_address ||
                      [inspectedPlace.area, inspectedPlace.city, inspectedPlace.state, inspectedPlace.postal_code, inspectedPlace.country]
                        .filter(Boolean)
                        .join(', ') ||
                      '—'}
                  </div>
                </div>

                {(sanitizeHttpUrl(inspectedPlace.website) || sanitizeHttpUrl(inspectedPlace.maps_url)) && (
                  <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '10px', flexWrap: 'wrap', paddingTop: '4px' }}>
                    {sanitizeHttpUrl(inspectedPlace.website) && (
                      <a href={sanitizeHttpUrl(inspectedPlace.website)!} target="_blank" rel="noopener noreferrer" className="btn-secondary" style={{ padding: '6px 12px', fontSize: '0.8rem' }}>
                        🌐 Visit Website ↗
                      </a>
                    )}
                    {sanitizeHttpUrl(inspectedPlace.maps_url) && (
                      <a href={sanitizeHttpUrl(inspectedPlace.maps_url)!} target="_blank" rel="noopener noreferrer" className="btn-secondary" style={{ padding: '6px 12px', fontSize: '0.8rem' }}>
                        📍 View on Google Maps ↗
                      </a>
                    )}
                  </div>
                )}

                {/* Classification & Tags */}
                {(inspectedPlace.primary_type || (inspectedPlace.type_tags && inspectedPlace.type_tags.length > 0)) && (
                  <div style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--border-subtle)', paddingTop: '10px' }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                      Classification &amp; Tags
                    </span>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                      {inspectedPlace.primary_type && (
                        <span style={{ padding: '3px 8px', background: 'rgba(99, 102, 241, 0.15)', color: '#a5b4fc', borderRadius: '4px', fontSize: '0.76rem', fontWeight: 700, border: '1px solid rgba(99, 102, 241, 0.3)' }}>
                          {inspectedPlace.primary_type.replace(/_/g, ' ')}
                        </span>
                      )}
                      {inspectedPlace.type_tags?.filter((t) => t !== inspectedPlace.primary_type).map((tag, i) => (
                        <span key={i} style={{ padding: '3px 8px', background: 'rgba(255, 255, 255, 0.05)', color: 'var(--text-secondary)', borderRadius: '4px', fontSize: '0.76rem', border: '1px solid var(--border-subtle)' }}>
                          {tag.replace(/_/g, ' ')}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Sourcing / Discovery Info */}
                {(inspectedPlace.search_keyword || inspectedPlace.search_city || inspectedPlace.search_area) && (
                  <div style={{ gridColumn: '1 / -1', padding: '10px 12px', background: 'rgba(0, 0, 0, 0.25)', borderRadius: '6px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    <span>Sourced Via: </span>
                    {inspectedPlace.search_keyword && <strong style={{ color: '#ffffff' }}>&quot;{inspectedPlace.search_keyword}&quot; </strong>}
                    {[inspectedPlace.search_area, inspectedPlace.search_city].filter(Boolean).length > 0 && (
                      <span>in {[inspectedPlace.search_area, inspectedPlace.search_city].filter(Boolean).join(', ')}</span>
                    )}
                  </div>
                )}
              </div>

              {/* School Working / Operating Hours */}
              {(() => {
                const hoursInfo = parseOpeningHours(inspectedPlace.regular_opening_hours);
                if (!hoursInfo.isAvailable) return null;
                return (
                  <div style={{ background: 'rgba(255, 255, 255, 0.02)', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                      <span style={{ fontSize: '0.76rem', color: '#38bdf8', textTransform: 'uppercase', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>🕒</span> School Working / Operating Hours
                      </span>
                      <span style={{ fontSize: '0.72rem', color: '#34d399', fontWeight: 600 }}>Active Schedule</span>
                    </div>

                    {hoursInfo.rawText ? (
                      <div style={{ fontSize: '0.83rem', color: 'var(--text-secondary)', padding: '8px 12px', background: 'rgba(0,0,0,0.25)', borderRadius: '6px' }}>
                        {hoursInfo.rawText}
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '6px' }}>
                        {hoursInfo.weekdayList.map((desc, idx) => (
                          <div
                            key={idx}
                            style={{
                              fontSize: '0.79rem',
                              color: 'var(--text-secondary)',
                              padding: '6px 10px',
                              background: 'rgba(0, 0, 0, 0.25)',
                              borderRadius: '6px',
                              border: '1px solid rgba(255, 255, 255, 0.03)',
                            }}
                          >
                            {desc}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Latest Notes & Callback Summary */}
              <div style={{ background: 'rgba(255, 255, 255, 0.02)', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '0.76rem', color: '#818cf8', textTransform: 'uppercase', fontWeight: 700 }}>
                    Outreach Schedule &amp; Latest Personal Note
                  </span>
                  <button
                    type="button"
                    onClick={() => handleOpenNotesModal(inspectedPlace)}
                    className="btn-secondary"
                    style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                  >
                    Open Full Notes History ↗
                  </button>
                </div>
                {inspectedPlace.callback_at && (
                  <div style={{ fontSize: '0.82rem', color: '#fbbf24', fontWeight: 600 }}>
                    Scheduled Callback: {formatDateTimeIST(inspectedPlace.callback_at)}
                  </div>
                )}
                <div style={{ padding: '10px 12px', background: 'rgba(0,0,0,0.3)', borderRadius: '6px', fontSize: '0.85rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                  {inspectedPlace.notes || 'No personal notes added yet.'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
