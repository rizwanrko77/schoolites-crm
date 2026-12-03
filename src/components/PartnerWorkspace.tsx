'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import CreateLeadModal from '@/components/CreateLeadModal';
import LeadDetailModal from '@/components/LeadDetailModal';
import LeadTableControls from '@/components/LeadTableControls';
import ActorShell, { NavItem } from '@/components/ActorShell';
import DemoSlotCell from '@/components/DemoSlotCell';
import { compareDemoSlots } from '@/lib/slotFormat';
import {
  LEAD_STATUSES,
  getStatusMeta,
  ALL_STATUS_IDS,
  sanitizeSavedStatuses,
  getDemoStatusMeta,
  resolveEffectiveDemoStatus,
} from '@/lib/leadStatuses';
import { usePipelineAutoSync } from '@/hooks/usePipelineAutoSync';
import ActorBusinessLedger from '@/components/ActorBusinessLedger';
import ActorDatabaseWorkspace from '@/components/ActorDatabaseWorkspace';
import ActorDashboardPanel from '@/components/ActorDashboardPanel';

interface Enquiry {
  id: string;
  enquiry_code: string;
  owner_id?: string | null;
  promoter_id?: string | null;
  spoc_name: string;
  phone: string;
  email: string | null;
  institute_type: string | null;
  institute_name: string | null;
  country: string | null;
  city: string | null;
  student_count: string | null;
  message: string | null;
  status: 'new' | 'contacted' | 'in_discussion' | 'converted_to_lead' | 'discarded';
  internal_notes?: string | null;
  claimed_at?: string | null;
  converted_lead_id?: string | null;
  lead_code?: string | null;
  lead_status?: string | null;
  lead_demo_status?: string | null;
  lead_demo_date?: string | null;
  lead_demo_time?: string | null;
  lead_demo_mode?: string | null;
  lead_demo_meet_url?: string | null;
  lead_deal_value?: number | string | null;
  owner_name?: string | null;
  owner_code?: string | null;
  promoter_name?: string | null;
  promoter_code?: string | null;
  manager_name?: string | null;
  manager_code?: string | null;
  created_at: string;
}

interface StoredFile {
  url: string;
  storage_key: string;
  name: string;
  size: number;
  mime_type: string;
}

interface Asset {
  id: string;
  title: string;
  category: string;
  file_type: 'image' | 'text' | 'pdf' | 'video_link';
  content_url: string;
  body_text?: string | null;
  storage_key?: string | null;
  files?: StoredFile[];
  description: string | null;
}

interface PartnerWorkspaceProps {
  roleTitle: string;
  roleBadgeClass: 'pre_sales' | 'referral';
  roleColor: string;
}

export default function PartnerWorkspace({ roleTitle, roleBadgeClass, roleColor }: PartnerWorkspaceProps) {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [myLeads, setMyLeads] = useState<any[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  type PartnerTabType = 'dashboard' | 'database' | 'leads' | 'enquiries' | 'assets' | 'business';
  const [activeTab, setActiveTabState] = useState<PartnerTabType>('dashboard');
  const [visitedTabs, setVisitedTabs] = useState<Record<string, boolean>>({ dashboard: true });

  const setActiveTab = (tab: PartnerTabType) => {
    setActiveTabState(tab);
    setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState(null, '', url.toString());
    }
  };
  const [loading, setLoading] = useState(true);
  const [toastMsg, setToastMsg] = useState('');

  // Leads Filter & Sort State with sessionStorage persistence
  const [prefsHydrated, setPrefsHydrated] = useState(false);
  const [leadSearch, setLeadSearch] = useState('');
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(ALL_STATUS_IDS);
  const [demoFilter, setDemoFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<string>('created_desc');
  const [columnSort, setColumnSort] = useState<{ column: string; direction: 'asc' | 'desc' } | null>(null);

  // Hydrate URL tab and saved filters safely on mount after initial render
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const paramTab = new URLSearchParams(window.location.search).get('tab') as PartnerTabType;
    const validTabs: PartnerTabType[] = ['dashboard', 'database', 'leads', 'enquiries', 'assets', 'business'];
    if (paramTab && validTabs.includes(paramTab)) {
      setActiveTabState(paramTab);
      setVisitedTabs((prev) => (prev[paramTab] ? prev : { ...prev, [paramTab]: true }));
    }

    try {
      const savedSearch = sessionStorage.getItem('partner_leads_search');
      if (savedSearch) setLeadSearch(savedSearch);

      const savedStatuses = sessionStorage.getItem('partner_leads_statuses');
      if (savedStatuses) {
        setSelectedStatuses(sanitizeSavedStatuses(JSON.parse(savedStatuses)));
      }

      const savedSort = sessionStorage.getItem('partner_leads_sort');
      if (savedSort) setSortBy(savedSort);
    } catch { }
    setPrefsHydrated(true);
  }, []);

  // Asset Carousel & Lightbox States
  const [cardImageIndices, setCardImageIndices] = useState<Record<string, number>>({});
  const [lightboxData, setLightboxData] = useState<{ asset: Asset; index: number } | null>(null);
  const [downloadPromptAsset, setDownloadPromptAsset] = useState<Asset | null>(null);
  const [expandedInstructions, setExpandedInstructions] = useState<Record<string, boolean>>({});

  // Modals
  const [selectedEnquiry, setSelectedEnquiry] = useState<Enquiry | null>(null);
  const [enquiryToConvert, setEnquiryToConvert] = useState<Enquiry | null>(null);
  const [placeToConvert, setPlaceToConvert] = useState<any | null>(null);
  const [dbRefreshKey, setDbRefreshKey] = useState(0);
  const [dashboardRefreshKey, setDashboardRefreshKey] = useState(0);
  const [isLeadModalOpen, setIsLeadModalOpen] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const prevLeadSearchRef = useRef(leadSearch);
  const leadsAbortRef = useRef<AbortController | null>(null);
  const selectedLeadPreview = useMemo(
    () => (selectedLeadId ? myLeads.find((l) => l.id === selectedLeadId) || null : null),
    [myLeads, selectedLeadId]
  );

  const [promoterEnquiries, setPromoterEnquiries] = useState<any[]>([]);
  const [enquirySubTab, setEnquirySubTab] = useState<'my' | 'promoter_pool'>('my');

  // Enquiry filters, notes & claim state
  const [enquirySearch, setEnquirySearch] = useState('');
  const [enquiryStatusFilter, setEnquiryStatusFilter] = useState<string>('all');
  const [enquiryLeadStageFilter, setEnquiryLeadStageFilter] = useState<string>('all');
  const [enquiryColumnSort, setEnquiryColumnSort] = useState<{ column: string; direction: 'asc' | 'desc' } | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);

  useEffect(() => {
    if (selectedEnquiry) {
      setNotesDraft(selectedEnquiry.internal_notes || '');
    }
  }, [selectedEnquiry]);

  // Persist filter preferences only after mount hydration
  useEffect(() => {
    if (!prefsHydrated || typeof window === 'undefined') return;
    try {
      sessionStorage.setItem('partner_leads_search', leadSearch);
      sessionStorage.setItem('partner_leads_statuses', JSON.stringify(selectedStatuses));
      sessionStorage.setItem('partner_leads_sort', sortBy);
    } catch { }
  }, [prefsHydrated, leadSearch, selectedStatuses, sortBy]);

  const fetchEnquiries = async () => {
    try {
      const res = await fetch('/api/enquiries');
      if (res.ok) {
        const data = await res.json();
        setEnquiries(data.enquiries || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchPromoterEnquiries = async () => {
    if (roleBadgeClass !== 'pre_sales') return;
    try {
      const res = await fetch('/api/enquiries?view=promoter_pool');
      if (res.ok) {
        const data = await res.json();
        setPromoterEnquiries(data.enquiries || []);
      }
    } catch (err) {
      console.error('Failed to fetch promoter pool enquiries:', err);
    }
  };

  const fetchMyLeads = async () => {
    try {
      const effectiveStatuses = selectedStatuses.length > 0 ? selectedStatuses : ALL_STATUS_IDS;
      const params = new URLSearchParams();
      params.append('view', 'created_by_me');
      if (leadSearch.trim()) params.append('search', leadSearch.trim());
      if (effectiveStatuses.length < ALL_STATUS_IDS.length) {
        params.append('statuses', effectiveStatuses.join(','));
      }
      if (demoFilter !== 'all') params.append('demo_filter', demoFilter);
      params.append('sort_by', sortBy);

      leadsAbortRef.current?.abort();
      const controller = new AbortController();
      leadsAbortRef.current = controller;

      const res = await fetch(`/api/leads?${params.toString()}`, { signal: controller.signal });
      if (res.ok && !controller.signal.aborted) {
        const data = await res.json();
        if (!controller.signal.aborted) {
          setMyLeads(data.leads || []);
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error(err);
      }
    }
  };

  usePipelineAutoSync(() => {
    if (activeTab === 'dashboard') {
      setDashboardRefreshKey((k) => k + 1);
    } else if (activeTab === 'database') {
      setDbRefreshKey((k) => k + 1);
    } else if (activeTab === 'leads') {
      fetchMyLeads();
    } else if (activeTab === 'enquiries') {
      fetchEnquiries();
      if (roleBadgeClass === 'pre_sales') fetchPromoterEnquiries();
    }
  });

  // Refetch leads when tab or search/filter changes (instant on tab/filter switch, debounced on typing)
  useEffect(() => {
    if (!prefsHydrated) return;
    const searchChanged = prevLeadSearchRef.current !== leadSearch;
    prevLeadSearchRef.current = leadSearch;

    if (activeTab === 'leads') {
      if (searchChanged) {
        const timer = setTimeout(() => {
          fetchMyLeads();
        }, 200);
        return () => clearTimeout(timer);
      }
      fetchMyLeads();
    }
  }, [prefsHydrated, activeTab, leadSearch, selectedStatuses, demoFilter, sortBy]);

  // Column Header Sorting
  const sortedMyLeads = useMemo(() => {
    if (!columnSort) return myLeads;
    const sorted = [...myLeads];
    const { column, direction } = columnSort;
    const modifier = direction === 'asc' ? 1 : -1;

    sorted.sort((a, b) => {
      if (column === 'lead_code') return a.lead_code.localeCompare(b.lead_code) * modifier;
      if (column === 'institute') return a.institute_name.localeCompare(b.institute_name) * modifier;
      if (column === 'slot') {
        return compareDemoSlots(a.preferred_slot_date, a.preferred_slot_time, b.preferred_slot_date, b.preferred_slot_time, direction);
      }
      if (column === 'status') return (a.status || '').localeCompare(b.status || '') * modifier;
      if (column === 'manager') return (a.manager_name || 'Unassigned').localeCompare(b.manager_name || 'Unassigned') * modifier;
      return 0;
    });
    return sorted;
  }, [myLeads, columnSort]);

  const filteredDirectEnquiries = useMemo(() => {
    return enquiries.filter((e) => {
      const matchEnquiryStatus = enquiryStatusFilter === 'all' || e.status === enquiryStatusFilter;
      let matchLeadStage = true;
      if (enquiryLeadStageFilter !== 'all') {
        const normLeadStatus = (e.lead_status || '').toLowerCase();
        const isConverted = Boolean(e.converted_lead_id || e.status === 'converted_to_lead');

        if (enquiryLeadStageFilter === 'pending') {
          matchLeadStage = !isConverted;
        } else if (enquiryLeadStageFilter === 'active') {
          matchLeadStage = isConverted && normLeadStatus !== 'won' && normLeadStatus !== 'lost';
        } else if (enquiryLeadStageFilter === 'won') {
          matchLeadStage = normLeadStatus === 'won';
        } else if (enquiryLeadStageFilter === 'lost') {
          matchLeadStage = normLeadStatus === 'lost';
        } else {
          matchLeadStage = normLeadStatus === enquiryLeadStageFilter.toLowerCase();
        }
      }
      if (!matchEnquiryStatus || !matchLeadStage) return false;

      if (!enquirySearch.trim()) return true;
      const q = enquirySearch.toLowerCase().trim();
      const matchCode = (e.enquiry_code || '').toLowerCase().includes(q);
      const matchInst = (e.institute_name || '').toLowerCase().includes(q) || (e.institute_type || '').toLowerCase().includes(q);
      const matchCity = (e.city || '').toLowerCase().includes(q);
      const matchSpoc = (e.spoc_name || '').toLowerCase().includes(q);
      const matchPromoter = (e.promoter_code || '').toLowerCase().includes(q) || (e.promoter_name || '').toLowerCase().includes(q);
      const matchLeadCode = (e.lead_code || '').toLowerCase().includes(q);
      return matchCode || matchInst || matchCity || matchSpoc || matchPromoter || matchLeadCode;
    });
  }, [enquiries, enquirySearch, enquiryStatusFilter, enquiryLeadStageFilter]);

  const filteredPromoterEnquiries = useMemo(() => {
    return promoterEnquiries.filter((e) => {
      const matchEnquiryStatus = enquiryStatusFilter === 'all' || e.status === enquiryStatusFilter;
      let matchLeadStage = true;
      if (enquiryLeadStageFilter !== 'all') {
        const normLeadStatus = (e.lead_status || '').toLowerCase();
        const isConverted = Boolean(e.converted_lead_id || e.status === 'converted_to_lead');

        if (enquiryLeadStageFilter === 'pending') {
          matchLeadStage = !isConverted;
        } else if (enquiryLeadStageFilter === 'active') {
          matchLeadStage = isConverted && normLeadStatus !== 'won' && normLeadStatus !== 'lost';
        } else if (enquiryLeadStageFilter === 'won') {
          matchLeadStage = normLeadStatus === 'won';
        } else if (enquiryLeadStageFilter === 'lost') {
          matchLeadStage = normLeadStatus === 'lost';
        } else {
          matchLeadStage = normLeadStatus === enquiryLeadStageFilter.toLowerCase();
        }
      }
      if (!matchEnquiryStatus || !matchLeadStage) return false;

      if (!enquirySearch.trim()) return true;
      const q = enquirySearch.toLowerCase().trim();
      const matchCode = (e.enquiry_code || '').toLowerCase().includes(q);
      const matchInst = (e.institute_name || '').toLowerCase().includes(q) || (e.institute_type || '').toLowerCase().includes(q);
      const matchCity = (e.city || '').toLowerCase().includes(q);
      const matchSpoc = (e.spoc_name || '').toLowerCase().includes(q);
      const matchPromoter = (e.promoter_code || '').toLowerCase().includes(q) || (e.promoter_name || '').toLowerCase().includes(q);
      const matchLeadCode = (e.lead_code || '').toLowerCase().includes(q);
      return matchCode || matchInst || matchCity || matchSpoc || matchPromoter || matchLeadCode;
    });
  }, [promoterEnquiries, enquirySearch, enquiryStatusFilter, enquiryLeadStageFilter]);

  // Enquiry Column Sorting
  const sortedDirectEnquiries = useMemo(() => {
    if (!enquiryColumnSort) return filteredDirectEnquiries;
    const sorted = [...filteredDirectEnquiries];
    const { column, direction } = enquiryColumnSort;
    const modifier = direction === 'asc' ? 1 : -1;

    sorted.sort((a, b) => {
      if (column === 'code') {
        const timeA = new Date(a.created_at).getTime();
        const timeB = new Date(b.created_at).getTime();
        if (timeA !== timeB) return (timeA - timeB) * modifier;
        return a.enquiry_code.localeCompare(b.enquiry_code) * modifier;
      }
      if (column === 'institute') {
        const nameA = a.institute_name || a.institute_type || '';
        const nameB = b.institute_name || b.institute_type || '';
        return nameA.localeCompare(nameB) * modifier;
      }
      if (column === 'team') {
        const teamA = a.manager_name || a.owner_name || '';
        const teamB = b.manager_name || b.owner_name || '';
        return teamA.localeCompare(teamB) * modifier;
      }
      if (column === 'enquiry_stage') {
        return (a.status || '').localeCompare(b.status || '') * modifier;
      }
      if (column === 'lead_stage') {
        const stageA = a.lead_status || (a.status === 'converted_to_lead' ? 'unassigned' : 'pending');
        const stageB = b.lead_status || (b.status === 'converted_to_lead' ? 'unassigned' : 'pending');
        return stageA.localeCompare(stageB) * modifier;
      }
      return 0;
    });
    return sorted;
  }, [filteredDirectEnquiries, enquiryColumnSort]);

  const sortedPromoterEnquiries = useMemo(() => {
    if (!enquiryColumnSort) return filteredPromoterEnquiries;
    const sorted = [...filteredPromoterEnquiries];
    const { column, direction } = enquiryColumnSort;
    const modifier = direction === 'asc' ? 1 : -1;

    sorted.sort((a, b) => {
      if (column === 'code') {
        const timeA = new Date(a.created_at).getTime();
        const timeB = new Date(b.created_at).getTime();
        if (timeA !== timeB) return (timeA - timeB) * modifier;
        return a.enquiry_code.localeCompare(b.enquiry_code) * modifier;
      }
      if (column === 'institute') {
        const nameA = a.institute_name || a.institute_type || '';
        const nameB = b.institute_name || b.institute_type || '';
        return nameA.localeCompare(nameB) * modifier;
      }
      if (column === 'promoter') {
        const promA = a.promoter_name || a.promoter_code || '';
        const promB = b.promoter_name || b.promoter_code || '';
        return promA.localeCompare(promB) * modifier;
      }
      if (column === 'enquiry_stage') {
        return (a.status || '').localeCompare(b.status || '') * modifier;
      }
      if (column === 'lead_stage') {
        const stageA = a.lead_status || (a.status === 'converted_to_lead' ? 'unassigned' : 'pending');
        const stageB = b.lead_status || (b.status === 'converted_to_lead' ? 'unassigned' : 'pending');
        return stageA.localeCompare(stageB) * modifier;
      }
      return 0;
    });
    return sorted;
  }, [filteredPromoterEnquiries, enquiryColumnSort]);

  const handleToggleEnquiryColumnSort = (col: string) => {
    if (enquiryColumnSort?.column === col) {
      if (enquiryColumnSort.direction === 'asc') {
        setEnquiryColumnSort({ column: col, direction: 'desc' });
      } else {
        setEnquiryColumnSort(null);
      }
    } else {
      setEnquiryColumnSort({ column: col, direction: 'asc' });
    }
  };

  const handleToggleColumnSort = (col: string) => {
    if (columnSort?.column === col) {
      if (columnSort.direction === 'asc') {
        setColumnSort({ column: col, direction: 'desc' });
      } else {
        setColumnSort(null);
      }
    } else {
      setColumnSort({ column: col, direction: 'asc' });
    }
  };

  const handleClearAll = () => {
    setLeadSearch('');
    setSelectedStatuses(ALL_STATUS_IDS);
    setDemoFilter('all');
    setSortBy('created_desc');
    setColumnSort(null);
  };

  const fetchAssets = async () => {
    try {
      const res = await fetch('/api/assets');
      if (res.ok) {
        const data = await res.json();
        setAssets(data.assets || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetch('/api/auth/me')
      .then((res) => res.json())
      .then((data) => {
        if (!data.user) {
          router.push('/login');
          return;
        }
        setUser(data.user);
        fetchEnquiries();
        if (roleBadgeClass === 'pre_sales') fetchPromoterEnquiries();
        fetchMyLeads();
        fetchAssets();
      })
      .catch(() => router.push('/login'))
      .finally(() => setLoading(false));
  }, [router, roleBadgeClass]);

  const handleUpdateStatus = async (enquiryId: string, newStatus: string) => {
    try {
      const res = await fetch(`/api/enquiries/${enquiryId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        setToastMsg(`Enquiry marked as ${newStatus.replace(/_/g, ' ')}.`);
        setTimeout(() => setToastMsg(''), 3000);
        fetchEnquiries();
        if (roleBadgeClass === 'pre_sales') fetchPromoterEnquiries();
        if (selectedEnquiry && selectedEnquiry.id === enquiryId) {
          setSelectedEnquiry({ ...selectedEnquiry, status: newStatus as any });
        }
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to update status');
      }
    } catch {
      alert('Failed to update status');
    }
  };

  const handleClaimEnquiry = async (enquiryId: string) => {
    try {
      setClaimingId(enquiryId);
      const res = await fetch(`/api/enquiries/${enquiryId}/claim`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to claim enquiry');
      }
      setToastMsg(`🎉 ${data.message || 'Enquiry successfully grabbed!'}`);
      setTimeout(() => setToastMsg(''), 4000);
      await fetchEnquiries();
      if (roleBadgeClass === 'pre_sales') await fetchPromoterEnquiries();
      if (selectedEnquiry && selectedEnquiry.id === enquiryId) {
        setSelectedEnquiry((prev) =>
          prev
            ? {
              ...prev,
              owner_name: user?.name,
              owner_code: user?.user_code,
              claimed_at: new Date().toISOString(),
            }
            : null
        );
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setClaimingId(null);
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedEnquiry) return;
    try {
      setIsSavingNotes(true);
      const res = await fetch(`/api/enquiries/${selectedEnquiry.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ internal_notes: notesDraft }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save notes');
      setToastMsg('Internal notes saved successfully.');
      setTimeout(() => setToastMsg(''), 3000);
      setSelectedEnquiry((prev) => (prev ? { ...prev, internal_notes: notesDraft } : null));
      fetchEnquiries();
      if (roleBadgeClass === 'pre_sales') fetchPromoterEnquiries();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setIsSavingNotes(false);
    }
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setToastMsg(`Copied ${label} to clipboard!`);
    setTimeout(() => setToastMsg(''), 3000);
  };

  const handleLeadSuccess = async (newLead: any, duplicateWarning?: string) => {
    setToastMsg(
      duplicateWarning
        ? `Lead ${newLead.lead_code} created! ⚠️ ${duplicateWarning}`
        : `Lead ${newLead.lead_code} created successfully for Business Relations team!`
    );
    setTimeout(() => setToastMsg(''), 5000);

    if (placeToConvert) {
      try {
        await fetch('/api/database/convert-lead', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            place_id: placeToConvert.id,
            lead_id: newLead.id,
            lead_code: newLead.lead_code,
          }),
        });
      } catch (err) {
        console.error('Failed to link converted place:', err);
      }
      setPlaceToConvert(null);
      setDbRefreshKey((k) => k + 1);
    }

    fetchEnquiries();
    if (roleBadgeClass === 'pre_sales') fetchPromoterEnquiries();
    fetchMyLeads();
    setEnquiryToConvert(null);
    setDashboardRefreshKey((k) => k + 1);
  };

  const handlePrevImage = (assetId: string, total: number) => {
    setCardImageIndices((prev) => {
      const current = prev[assetId] || 0;
      return { ...prev, [assetId]: (current - 1 + total) % total };
    });
  };

  const handleNextImage = (assetId: string, total: number) => {
    setCardImageIndices((prev) => {
      const current = prev[assetId] || 0;
      return { ...prev, [assetId]: (current + 1) % total };
    });
  };

  const handleDownloadAll = async (asset: Asset) => {
    if (!asset.files || asset.files.length === 0) return;
    for (let i = 0; i < asset.files.length; i++) {
      const file = asset.files[i];
      const link = document.createElement('a');
      link.href = `${file.url}&download=true`;
      link.download = file.name || `${asset.title}-${i + 1}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      await new Promise((res) => setTimeout(res, 250));
    }
    setDownloadPromptAsset(null);
    setToastMsg(`Downloading all ${asset.files.length} images...`);
    setTimeout(() => setToastMsg(''), 4000);
  };


  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              border: '3px solid rgba(99, 102, 241, 0.2)',
              borderTopColor: '#6366f1',
              borderRadius: '50%',
              animation: 'spin 0.8s linear infinite',
              margin: '0 auto 12px',
            }}
          />
          Loading Workspace...
        </div>
      </div>
    );
  }

  const publicLink = typeof window !== 'undefined'
    ? `${window.location.origin}/e/${user?.user_code}`
    : `https://join.schoolites.com/e/${user?.user_code}`;

  const statusColorMap: Record<string, string> = {
    unassigned: '#f59e0b',
    assigned: '#38bdf8',
    in_discussion: '#818cf8',
    proposal_sent: '#c084fc',
    won: '#34d399',
    lost: '#f87171',
  };

  const navItems: NavItem[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: '🏠',
      isActive: activeTab === 'dashboard',
      onClick: () => setActiveTab('dashboard'),
    },
    ...(user?.has_database_access
      ? [
        {
          id: 'database',
          label: 'Places Database',
          icon: '🏢',
          isActive: activeTab === 'database',
          onClick: () => setActiveTab('database'),
        },
      ]
      : []),
    {
      id: 'leads',
      label: 'My Generated Leads',
      icon: '🎯',
      badge: myLeads.length > 0 ? myLeads.length : undefined,
      isActive: activeTab === 'leads',
      onClick: () => setActiveTab('leads'),
    },
    {
      id: 'enquiries',
      label: 'Inbound Enquiries',
      icon: '📥',
      badge: enquiries.length > 0 ? enquiries.length : undefined,
      isActive: activeTab === 'enquiries',
      onClick: () => setActiveTab('enquiries'),
    },
    {
      id: 'assets',
      label: 'Marketing Assets',
      icon: '📁',
      badge: assets.length > 0 ? assets.length : undefined,
      isActive: activeTab === 'assets',
      onClick: () => setActiveTab('assets'),
    },
    {
      id: 'business',
      label: 'Business & Rewards',
      icon: '💼',
      isActive: activeTab === 'business',
      onClick: () => setActiveTab('business'),
    },
  ];

  const activeTabTitles: Record<string, string> = {
    dashboard: 'Dashboard Overview',
    database: 'Places Database & Outreach Pipeline',
    leads: 'My Generated Leads',
    enquiries: 'Inbound Enquiries',
    assets: 'Marketing Assets Hub',
    business: 'Business & Reward Splits',
  };

  return (
    <ActorShell
      user={user}
      roleTitle={roleTitle}
      roleBadgeClass={roleBadgeClass}
      roleColor={roleColor}
      navItems={navItems}
      activeTabTitle={activeTabTitles[activeTab]}
      headerActions={
        <button
          onClick={() => {
            setEnquiryToConvert(null);
            setIsLeadModalOpen(true);
          }}
          className="btn-primary"
          style={{ padding: '8px 16px', fontSize: '0.86rem' }}
        >
          + Create Lead
        </button>
      }
    >
      <div className="workspace-container">
        {/* Toast Alert */}
        {toastMsg && (
          <div
            style={{
              position: 'fixed',
              top: '80px',
              right: '24px',
              zIndex: 9999,
              background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
              color: '#ffffff',
              padding: '12px 20px',
              borderRadius: 'var(--radius-md)',
              boxShadow: '0 8px 24px rgba(16, 185, 129, 0.4)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontWeight: 600,
              fontSize: '0.9rem',
              animation: 'fadeIn 0.2s ease',
            }}
          >
            <span>✓</span>
            <span>{toastMsg}</span>
          </div>
        )}

        {/* DASHBOARD OVERVIEW TAB (Kept mounted after first visit for instant sidebar switching) */}
        {visitedTabs.dashboard && (
          <div style={{ display: activeTab === 'dashboard' ? 'block' : 'none' }}>
            <ActorDashboardPanel
              mode="partner"
              user={user}
              publicLink={publicLink}
              refreshTrigger={dashboardRefreshKey}
              onCopyLink={() => copyToClipboard(publicLink, 'Referral Link')}
              onNavigateTab={(tabId) => setActiveTab(tabId as PartnerTabType)}
              onOpenLead={(leadId) => setSelectedLeadId(leadId)}
            />
          </div>
        )}

        {/* UNIQUE SHAREABLE REFERRAL LINK BANNER (Shown on Enquiries and Assets tabs) */}
        {(activeTab === 'enquiries' || activeTab === 'assets') && (
          <div
            className="glass-panel"
            style={{
              padding: '24px 28px',
              background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.8) 0%, rgba(15, 23, 42, 0.9) 100%)',
              borderLeft: `4px solid ${roleColor}`,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '20px',
            }}
          >
            <div style={{ flex: 1, minWidth: '280px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                <span style={{ fontSize: '1.2rem' }}>🔗</span>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Your Unique Public Referral Link</h3>
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: '1.45', marginBottom: '12px' }}>
                Share this link publicly with institutions. All inbound enquiries submitted through this page are directly attributed to your account.
              </p>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 14px',
                  background: 'rgba(15, 23, 42, 0.85)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  fontFamily: 'monospace',
                  fontSize: '0.9rem',
                  color: '#c7d2fe',
                  wordBreak: 'break-all',
                }}
              >
                <span>{publicLink}</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button
                onClick={() => copyToClipboard(publicLink, 'your unique referral link')}
                className="btn-primary"
                style={{ padding: '10px 18px', fontSize: '0.88rem' }}
              >
                📋 Copy Link
              </button>
              <a
                href={`/e/${user?.user_code}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
                style={{ padding: '10px 18px', fontSize: '0.88rem' }}
              >
                Preview Page ↗
              </a>
            </div>
          </div>
        )}

        {/* TAB 1: ENQUIRIES INBOX */}
        {activeTab === 'enquiries' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {roleBadgeClass === 'pre_sales' && (
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  onClick={() => setEnquirySubTab('my')}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '24px',
                    fontSize: '0.86rem',
                    fontWeight: 600,
                    background: enquirySubTab === 'my' ? 'rgba(99, 102, 241, 0.22)' : 'rgba(255, 255, 255, 0.04)',
                    border: enquirySubTab === 'my' ? '1px solid #6366f1' : '1px solid var(--border-subtle)',
                    color: enquirySubTab === 'my' ? '#ffffff' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <span>My Direct & Grabbed Enquiries</span>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      padding: '2px 8px',
                      borderRadius: '10px',
                      background: enquirySubTab === 'my' ? '#6366f1' : 'rgba(255, 255, 255, 0.08)',
                      color: '#ffffff',
                      fontWeight: 700,
                    }}
                  >
                    {enquiries.length}
                  </span>
                </button>

                <button
                  onClick={() => setEnquirySubTab('promoter_pool')}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '24px',
                    fontSize: '0.86rem',
                    fontWeight: 600,
                    background: enquirySubTab === 'promoter_pool' ? 'rgba(244, 63, 94, 0.22)' : 'rgba(255, 255, 255, 0.04)',
                    border: enquirySubTab === 'promoter_pool' ? '1px solid #f43f5e' : '1px solid var(--border-subtle)',
                    color: enquirySubTab === 'promoter_pool' ? '#ffffff' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <span>📢 Promoter Enquiries Pool</span>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      padding: '2px 8px',
                      borderRadius: '10px',
                      background: enquirySubTab === 'promoter_pool' ? '#f43f5e' : 'rgba(244, 63, 94, 0.25)',
                      color: '#ffffff',
                      fontWeight: 700,
                    }}
                  >
                    {promoterEnquiries.length}
                  </span>
                </button>
              </div>
            )}

            {/* Search & Status Filters for Enquiries */}
            <div
              style={{
                display: 'flex',
                gap: '12px',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                background: 'rgba(255, 255, 255, 0.02)',
                padding: '12px 16px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ flex: 1, minWidth: '240px' }}>
                <input
                  type="text"
                  placeholder="Search by code, institution, city, SPOC, promoter..."
                  value={enquirySearch}
                  onChange={(e) => setEnquirySearch(e.target.value)}
                  className="input-field"
                  style={{ width: '100%', padding: '8px 14px', fontSize: '0.85rem' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    Enquiry Stage:
                  </label>
                  <select
                    value={enquiryStatusFilter}
                    onChange={(e) => setEnquiryStatusFilter(e.target.value)}
                    className="input-field"
                    style={{
                      padding: '8px 12px',
                      fontSize: '0.82rem',
                      borderRadius: 'var(--radius-md)',
                      background: 'rgba(15, 23, 42, 0.95)',
                      color: '#ffffff',
                      border: '1px solid var(--border-subtle)',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="all">All Enquiry Stages</option>
                    <option value="new">✨ New Inbound</option>
                    <option value="contacted">📞 Contacted</option>
                    <option value="in_discussion">💬 In Discussion</option>
                    <option value="converted_to_lead">✅ Converted to Lead</option>
                    <option value="discarded">✕ Discarded</option>
                  </select>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    Lead Stage:
                  </label>
                  <select
                    value={enquiryLeadStageFilter}
                    onChange={(e) => setEnquiryLeadStageFilter(e.target.value)}
                    className="input-field"
                    style={{
                      padding: '8px 12px',
                      fontSize: '0.82rem',
                      borderRadius: 'var(--radius-md)',
                      background: 'rgba(15, 23, 42, 0.95)',
                      color: '#ffffff',
                      border: '1px solid var(--border-subtle)',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="all">All Lead Stages</option>
                    <option value="pending">⏳ Pending Conversion</option>
                    <option value="active">🎯 Active Lead Pipeline</option>
                    <option value="assigned">📋 Assigned</option>
                    <option value="in_discussion">💬 In Discussion</option>
                    <option value="following_up">🔄 Following Up</option>
                    <option value="proposal_sent">📄 Proposal Sent</option>
                    <option value="onboarding_initiated">🚀 Onboarding Initiated</option>
                    <option value="onboarding_completed">🏁 Onboarding Completed</option>
                    <option value="won">🎉 Won / Closed</option>
                    <option value="lost">❌ Lost</option>
                  </select>
                </div>

                {(enquirySearch || enquiryStatusFilter !== 'all' || enquiryLeadStageFilter !== 'all' || enquiryColumnSort !== null) && (
                  <button
                    type="button"
                    onClick={() => {
                      setEnquirySearch('');
                      setEnquiryStatusFilter('all');
                      setEnquiryLeadStageFilter('all');
                      setEnquiryColumnSort(null);
                    }}
                    className="btn-secondary"
                    style={{
                      padding: '7px 12px',
                      fontSize: '0.8rem',
                      color: '#f87171',
                      borderColor: 'rgba(239, 68, 68, 0.35)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <span>✕</span>
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            {enquirySubTab === 'promoter_pool' && roleBadgeClass === 'pre_sales' ? (
              <div className="glass-panel" style={{ overflow: 'hidden' }}>
                <div style={{ padding: '20px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <h2 style={{ fontSize: '1.2rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span>📢</span> Promoter Enquiries Pool
                    </h2>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                      Unclaimed inbound leads driven by affiliate Promoters. Grab an enquiry to add it to your queue and begin qualification.
                    </p>
                  </div>
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    Showing: <strong>{sortedPromoterEnquiries.length}</strong> of {promoterEnquiries.length}
                  </span>
                </div>

                <div className="table-responsive">
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--border-subtle)', background: 'rgba(255, 255, 255, 0.02)' }}>
                        <th
                          onClick={() => handleToggleEnquiryColumnSort('code')}
                          style={{
                            padding: '14px 20px',
                            fontWeight: 600,
                            color: enquiryColumnSort?.column === 'code' ? '#818cf8' : 'var(--text-muted)',
                            fontSize: '0.78rem',
                            textTransform: 'uppercase',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          title="Click to sort by Code & Date"
                        >
                          Code & Date {enquiryColumnSort?.column === 'code' ? (enquiryColumnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                        </th>
                        <th
                          onClick={() => handleToggleEnquiryColumnSort('institute')}
                          style={{
                            padding: '14px 20px',
                            fontWeight: 600,
                            color: enquiryColumnSort?.column === 'institute' ? '#818cf8' : 'var(--text-muted)',
                            fontSize: '0.78rem',
                            textTransform: 'uppercase',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          title="Click to sort by Institution Info"
                        >
                          Institution Info {enquiryColumnSort?.column === 'institute' ? (enquiryColumnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                        </th>
                        <th
                          onClick={() => handleToggleEnquiryColumnSort('promoter')}
                          style={{
                            padding: '14px 20px',
                            fontWeight: 600,
                            color: enquiryColumnSort?.column === 'promoter' ? '#818cf8' : 'var(--text-muted)',
                            fontSize: '0.78rem',
                            textTransform: 'uppercase',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          title="Click to sort by Promoter"
                        >
                          Promoter (Source) {enquiryColumnSort?.column === 'promoter' ? (enquiryColumnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                        </th>
                        <th
                          onClick={() => handleToggleEnquiryColumnSort('enquiry_stage')}
                          style={{
                            padding: '14px 20px',
                            fontWeight: 600,
                            color: enquiryColumnSort?.column === 'enquiry_stage' ? '#818cf8' : 'var(--text-muted)',
                            fontSize: '0.78rem',
                            textTransform: 'uppercase',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          title="Click to sort by Enquiry Stage"
                        >
                          Enquiry Stage {enquiryColumnSort?.column === 'enquiry_stage' ? (enquiryColumnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                        </th>
                        <th
                          onClick={() => handleToggleEnquiryColumnSort('lead_stage')}
                          style={{
                            padding: '14px 20px',
                            fontWeight: 600,
                            color: enquiryColumnSort?.column === 'lead_stage' ? '#818cf8' : 'var(--text-muted)',
                            fontSize: '0.78rem',
                            textTransform: 'uppercase',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          title="Click to sort by Lead Stage"
                        >
                          Lead Stage {enquiryColumnSort?.column === 'lead_stage' ? (enquiryColumnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                        </th>
                        <th style={{ padding: '14px 20px', fontWeight: 600, color: 'var(--text-muted)', fontSize: '0.78rem', textTransform: 'uppercase', textAlign: 'right' }}>
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedPromoterEnquiries.length === 0 ? (
                        <tr>
                          <td colSpan={6} style={{ padding: '48px', textAlign: 'center', color: 'var(--text-muted)' }}>
                            {enquirySearch || enquiryStatusFilter !== 'all' || enquiryLeadStageFilter !== 'all' || enquiryColumnSort !== null
                              ? 'No promoter pool enquiries match your filters.'
                              : 'No unclaimed enquiries from promoters in the pool.'}
                          </td>
                        </tr>
                      ) : (
                        sortedPromoterEnquiries.map((enq) => (
                          <tr key={enq.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                            <td style={{ padding: '16px 20px' }}>
                              <div className="user-code-pill" style={{ color: '#38bdf8', marginBottom: '4px' }}>
                                {enq.enquiry_code}
                              </div>
                              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                                {new Date(enq.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                              </div>
                            </td>

                            <td style={{ padding: '16px 20px' }}>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{enq.institute_name || enq.institute_type}</div>
                              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                                {[enq.institute_type, enq.city, enq.country, enq.student_count ? `${enq.student_count} Students` : ''].filter(Boolean).join(' • ')}
                              </div>
                            </td>

                            <td style={{ padding: '16px 20px' }}>
                              <div className="badge-role promoter" style={{ fontSize: '0.72rem', display: 'inline-flex', padding: '2px 8px', marginBottom: '4px' }}>
                                {enq.promoter_code || 'PM-???'}
                              </div>
                              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                {enq.promoter_name || 'Promoter Partner'}
                              </div>
                            </td>

                            <td style={{ padding: '16px 20px' }}>
                              <span
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: '9999px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  textTransform: 'uppercase',
                                  background:
                                    enq.status === 'new'
                                      ? 'rgba(56, 189, 248, 0.15)'
                                      : enq.status === 'in_discussion'
                                        ? 'rgba(168, 85, 247, 0.15)'
                                        : enq.status === 'contacted'
                                          ? 'rgba(251, 191, 36, 0.15)'
                                          : enq.status === 'discarded'
                                            ? 'rgba(239, 68, 68, 0.15)'
                                            : 'rgba(52, 211, 153, 0.15)',
                                  color:
                                    enq.status === 'new'
                                      ? '#38bdf8'
                                      : enq.status === 'in_discussion'
                                        ? '#c084fc'
                                        : enq.status === 'contacted'
                                          ? '#fbbf24'
                                          : enq.status === 'discarded'
                                            ? '#f87171'
                                            : '#34d399',
                                  border: '1px solid var(--border-subtle)',
                                  whiteSpace: 'nowrap',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                <span>
                                  {enq.status === 'new'
                                    ? '✨'
                                    : enq.status === 'in_discussion'
                                      ? '💬'
                                      : enq.status === 'contacted'
                                        ? '📞'
                                        : enq.status === 'discarded'
                                          ? '✕'
                                          : '✅'}
                                </span>
                                <span>{enq.status === 'converted_to_lead' ? 'Converted to Lead' : enq.status.replace(/_/g, ' ')}</span>
                              </span>
                            </td>

                            <td style={{ padding: '16px 20px' }}>
                              {enq.lead_status ? (
                                <div>
                                  <span
                                    style={{
                                      padding: '4px 10px',
                                      borderRadius: '9999px',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      textTransform: 'uppercase',
                                      background: (enq.lead_status.toLowerCase() === 'won') ? 'rgba(52, 211, 153, 0.15)' : 'rgba(99, 102, 241, 0.15)',
                                      color: (enq.lead_status.toLowerCase() === 'won') ? '#34d399' : '#818cf8',
                                      border: '1px solid currentColor',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    <span>{(enq.lead_status.toLowerCase() === 'won') ? '🎉' : '🎯'}</span>
                                    <span>{(enq.lead_status.toLowerCase() === 'won') ? 'Won' : enq.lead_status.replace(/_/g, ' ')}</span>
                                  </span>
                                  {enq.lead_code && (
                                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                      <span>{enq.lead_code}</span>
                                      {enq.lead_demo_status && (() => {
                                        const dm = getDemoStatusMeta(resolveEffectiveDemoStatus(enq.lead_demo_status, enq.lead_status, Boolean(enq.lead_demo_date)));
                                        return (
                                          <span style={{ color: dm.color, fontWeight: 600 }}>
                                            • {dm.icon} {dm.shortLabel}
                                          </span>
                                        );
                                      })()}
                                    </div>
                                  )}
                                </div>
                              ) : enq.status === 'converted_to_lead' ? (
                                <span style={{ fontSize: '0.78rem', color: '#fbbf24', fontStyle: 'italic' }}>
                                  Assigning Manager...
                                </span>
                              ) : enq.status === 'discarded' ? (
                                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                                  N/A (Discarded)
                                </span>
                              ) : (
                                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                                  Pending Conversion
                                </span>
                              )}
                            </td>

                            <td style={{ padding: '16px 20px', textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', gap: '8px' }}>
                                <button
                                  onClick={() => setSelectedEnquiry(enq)}
                                  className="btn-secondary"
                                  style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                                >
                                  Details
                                </button>

                                <button
                                  onClick={() => handleClaimEnquiry(enq.id)}
                                  disabled={claimingId === enq.id}
                                  className="btn-primary"
                                  style={{
                                    padding: '6px 12px',
                                    fontSize: '0.8rem',
                                    background: 'linear-gradient(135deg, #f43f5e 0%, #e11d48 100%)',
                                    border: 'none',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                  }}
                                >
                                  <span>⚡</span>
                                  <span>{claimingId === enq.id ? 'Claiming...' : 'Grab Enquiry'}</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="glass-panel" style={{ overflow: 'hidden' }}>
                <div style={{ padding: '20px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>My Direct & Grabbed Enquiries</h2>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                      Your enquiries
                    </p>
                  </div>
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    Showing: <strong>{sortedDirectEnquiries.length}</strong> of {enquiries.length}
                  </span>
                </div>

                <div className="table-responsive">
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--border-subtle)', background: 'rgba(255, 255, 255, 0.02)' }}>
                        <th
                          onClick={() => handleToggleEnquiryColumnSort('code')}
                          style={{
                            padding: '14px 20px',
                            fontWeight: 600,
                            color: enquiryColumnSort?.column === 'code' ? '#818cf8' : 'var(--text-muted)',
                            fontSize: '0.78rem',
                            textTransform: 'uppercase',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          title="Click to sort by Code & Date"
                        >
                          Code & Date {enquiryColumnSort?.column === 'code' ? (enquiryColumnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                        </th>
                        <th
                          onClick={() => handleToggleEnquiryColumnSort('institute')}
                          style={{
                            padding: '14px 20px',
                            fontWeight: 600,
                            color: enquiryColumnSort?.column === 'institute' ? '#818cf8' : 'var(--text-muted)',
                            fontSize: '0.78rem',
                            textTransform: 'uppercase',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          title="Click to sort by Institution Info"
                        >
                          Institution Info {enquiryColumnSort?.column === 'institute' ? (enquiryColumnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                        </th>
                        <th
                          onClick={() => handleToggleEnquiryColumnSort('team')}
                          style={{
                            padding: '14px 20px',
                            fontWeight: 600,
                            color: enquiryColumnSort?.column === 'team' ? '#818cf8' : 'var(--text-muted)',
                            fontSize: '0.78rem',
                            textTransform: 'uppercase',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          title="Click to sort by Involved Team"
                        >
                          Involved Team {enquiryColumnSort?.column === 'team' ? (enquiryColumnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                        </th>
                        <th
                          onClick={() => handleToggleEnquiryColumnSort('enquiry_stage')}
                          style={{
                            padding: '14px 20px',
                            fontWeight: 600,
                            color: enquiryColumnSort?.column === 'enquiry_stage' ? '#818cf8' : 'var(--text-muted)',
                            fontSize: '0.78rem',
                            textTransform: 'uppercase',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          title="Click to sort by Enquiry Stage"
                        >
                          Enquiry Stage {enquiryColumnSort?.column === 'enquiry_stage' ? (enquiryColumnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                        </th>
                        <th
                          onClick={() => handleToggleEnquiryColumnSort('lead_stage')}
                          style={{
                            padding: '14px 20px',
                            fontWeight: 600,
                            color: enquiryColumnSort?.column === 'lead_stage' ? '#818cf8' : 'var(--text-muted)',
                            fontSize: '0.78rem',
                            textTransform: 'uppercase',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          title="Click to sort by Lead Stage"
                        >
                          Lead Stage {enquiryColumnSort?.column === 'lead_stage' ? (enquiryColumnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                        </th>
                        <th style={{ padding: '14px 20px', fontWeight: 600, color: 'var(--text-muted)', fontSize: '0.78rem', textTransform: 'uppercase', textAlign: 'right' }}>
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedDirectEnquiries.length === 0 ? (
                        <tr>
                          <td colSpan={6} style={{ padding: '48px', textAlign: 'center', color: 'var(--text-muted)' }}>
                            {enquirySearch || enquiryStatusFilter !== 'all' || enquiryLeadStageFilter !== 'all' || enquiryColumnSort !== null
                              ? 'No direct or grabbed enquiries match your filters.'
                              : 'No enquiries in your queue yet. Claim from the Promoter Pool or share your direct link!'}
                          </td>
                        </tr>
                      ) : (
                        sortedDirectEnquiries.map((enq) => (
                          <tr
                            key={enq.id}
                            style={{ borderBottom: '1px solid var(--border-subtle)' }}
                          >
                            <td style={{ padding: '16px 20px' }}>
                              <div className="user-code-pill" style={{ color: '#38bdf8', marginBottom: '4px' }}>
                                {enq.enquiry_code}
                              </div>
                              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                                {new Date(enq.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                              </div>
                            </td>

                            <td style={{ padding: '16px 20px' }}>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{enq.institute_name || enq.institute_type}</div>
                              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                                {[enq.institute_type, enq.city, enq.country, enq.student_count ? `${enq.student_count} Students` : ''].filter(Boolean).join(' • ')}
                              </div>
                            </td>

                            <td style={{ padding: '16px 20px' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '0.8rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', width: '64px' }}>Owner:</span>
                                  <span style={{ color: 'var(--text-secondary)' }}>
                                    {enq.owner_code ? `${enq.owner_name} (${enq.owner_code})` : '—'}
                                  </span>
                                </div>
                                {enq.promoter_code && (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', width: '64px' }}>Promoter:</span>
                                    <span className="badge-role promoter" style={{ fontSize: '0.7rem', padding: '1px 6px' }}>
                                      {enq.promoter_code}
                                    </span>
                                  </div>
                                )}
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', width: '64px' }}>Manager:</span>
                                  {enq.manager_name ? (
                                    <span style={{ color: 'var(--role-business-color)' }}>
                                      {enq.manager_name} ({enq.manager_code})
                                    </span>
                                  ) : (
                                    <span style={{ color: 'var(--text-muted)', fontStyle: 'italic', fontSize: '0.76rem' }}>
                                      {enq.status === 'converted_to_lead' ? 'Unassigned' : 'Pending Conversion'}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td style={{ padding: '16px 20px' }}>
                              <span
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: '9999px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  textTransform: 'uppercase',
                                  background:
                                    enq.status === 'new'
                                      ? 'rgba(56, 189, 248, 0.15)'
                                      : enq.status === 'in_discussion'
                                        ? 'rgba(168, 85, 247, 0.15)'
                                        : enq.status === 'contacted'
                                          ? 'rgba(251, 191, 36, 0.15)'
                                          : enq.status === 'discarded'
                                            ? 'rgba(239, 68, 68, 0.15)'
                                            : 'rgba(52, 211, 153, 0.15)',
                                  color:
                                    enq.status === 'new'
                                      ? '#38bdf8'
                                      : enq.status === 'in_discussion'
                                        ? '#c084fc'
                                        : enq.status === 'contacted'
                                          ? '#fbbf24'
                                          : enq.status === 'discarded'
                                            ? '#f87171'
                                            : '#34d399',
                                  border: '1px solid var(--border-subtle)',
                                  whiteSpace: 'nowrap',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                <span>
                                  {enq.status === 'new'
                                    ? '✨'
                                    : enq.status === 'in_discussion'
                                      ? '💬'
                                      : enq.status === 'contacted'
                                        ? '📞'
                                        : enq.status === 'discarded'
                                          ? '✕'
                                          : '✅'}
                                </span>
                                <span>{enq.status === 'converted_to_lead' ? 'Converted to Lead' : enq.status.replace(/_/g, ' ')}</span>
                              </span>
                            </td>

                            <td style={{ padding: '16px 20px' }}>
                              {enq.lead_status ? (
                                <div>
                                  <span
                                    style={{
                                      padding: '4px 10px',
                                      borderRadius: '9999px',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      textTransform: 'uppercase',
                                      background: (enq.lead_status.toLowerCase() === 'won') ? 'rgba(52, 211, 153, 0.15)' : 'rgba(99, 102, 241, 0.15)',
                                      color: (enq.lead_status.toLowerCase() === 'won') ? '#34d399' : '#818cf8',
                                      border: '1px solid currentColor',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    <span>{(enq.lead_status.toLowerCase() === 'won') ? '🎉' : '🎯'}</span>
                                    <span>{(enq.lead_status.toLowerCase() === 'won') ? 'Won' : enq.lead_status.replace(/_/g, ' ')}</span>
                                  </span>
                                  {enq.lead_code && (
                                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                      <span>{enq.lead_code}</span>
                                      {enq.lead_demo_status && (() => {
                                        const dm = getDemoStatusMeta(resolveEffectiveDemoStatus(enq.lead_demo_status, enq.lead_status, Boolean(enq.lead_demo_date)));
                                        return (
                                          <span style={{ color: dm.color, fontWeight: 600 }}>
                                            • {dm.icon} {dm.shortLabel}
                                          </span>
                                        );
                                      })()}
                                    </div>
                                  )}
                                </div>
                              ) : enq.status === 'converted_to_lead' ? (
                                <span style={{ fontSize: '0.78rem', color: '#fbbf24', fontStyle: 'italic' }}>
                                  Assigning Manager...
                                </span>
                              ) : enq.status === 'discarded' ? (
                                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                                  N/A (Discarded)
                                </span>
                              ) : (
                                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                                  Pending Conversion
                                </span>
                              )}
                            </td>

                            <td style={{ padding: '16px 20px', textAlign: 'right' }}>
                              <button
                                onClick={() => setSelectedEnquiry(enq)}
                                className="btn-secondary"
                                style={{ padding: '6px 14px', fontSize: '0.82rem' }}
                              >
                                Details
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: MY CREATED LEADS */}
        {activeTab === 'leads' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Lead Table Controls */}
            <LeadTableControls
              search={leadSearch}
              onSearchChange={setLeadSearch}
              selectedStatuses={selectedStatuses}
              onStatusesChange={setSelectedStatuses}
              demoFilter={demoFilter}
              onDemoFilterChange={setDemoFilter}
              sortBy={sortBy}
              onSortChange={setSortBy}
              onClearAll={handleClearAll}
              placeholder="Search by code, institute, city, SPOC, phone, email, manager..."
              totalCount={myLeads.length}
              filteredCount={sortedMyLeads.length}
            />

            <div className="glass-panel" style={{ overflow: 'hidden' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>My Pipeline Leads Tracker</h2>
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Total Created: <strong>{myLeads.length}</strong>
                </span>
              </div>

              <div className="table-responsive">
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-subtle)', background: 'rgba(255, 255, 255, 0.02)' }}>
                      <th
                        onClick={() => handleToggleColumnSort('lead_code')}
                        style={{
                          padding: '14px 20px',
                          fontWeight: 600,
                          color: columnSort?.column === 'lead_code' ? '#818cf8' : 'var(--text-muted)',
                          fontSize: '0.78rem',
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          userSelect: 'none',
                        }}
                        title="Click to sort by Lead Code"
                      >
                        Lead Code {columnSort?.column === 'lead_code' ? (columnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                      </th>
                      <th
                        onClick={() => handleToggleColumnSort('institute')}
                        style={{
                          padding: '14px 20px',
                          fontWeight: 600,
                          color: columnSort?.column === 'institute' ? '#818cf8' : 'var(--text-muted)',
                          fontSize: '0.78rem',
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          userSelect: 'none',
                        }}
                        title="Click to sort by Institution Name"
                      >
                        Institution {columnSort?.column === 'institute' ? (columnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                      </th>
                      <th
                        onClick={() => handleToggleColumnSort('slot')}
                        style={{
                          padding: '14px 20px',
                          fontWeight: 600,
                          color: columnSort?.column === 'slot' ? '#818cf8' : 'var(--text-muted)',
                          fontSize: '0.78rem',
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          userSelect: 'none',
                        }}
                        title="Click to sort by Demo Slot"
                      >
                        Demo {columnSort?.column === 'slot' ? (columnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                      </th>
                      <th
                        onClick={() => handleToggleColumnSort('status')}
                        style={{
                          padding: '14px 20px',
                          fontWeight: 600,
                          color: columnSort?.column === 'status' ? '#818cf8' : 'var(--text-muted)',
                          fontSize: '0.78rem',
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          userSelect: 'none',
                        }}
                        title="Click to sort by Stage Status"
                      >
                        Stage Status {columnSort?.column === 'status' ? (columnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                      </th>
                      <th
                        onClick={() => handleToggleColumnSort('manager')}
                        style={{
                          padding: '14px 20px',
                          fontWeight: 600,
                          color: columnSort?.column === 'manager' ? '#818cf8' : 'var(--text-muted)',
                          fontSize: '0.78rem',
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          userSelect: 'none',
                        }}
                        title="Click to sort by Lead Manager"
                      >
                        Lead Manager {columnSort?.column === 'manager' ? (columnSort.direction === 'asc' ? '▲' : '▼') : '↕'}
                      </th>
                      <th style={{ padding: '14px 20px', fontWeight: 600, color: 'var(--text-muted)', fontSize: '0.78rem', textTransform: 'uppercase', textAlign: 'right' }}>
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedMyLeads.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ padding: '48px', textAlign: 'center', color: 'var(--text-muted)' }}>
                          {selectedStatuses.length === 0
                            ? 'No stages selected in filter. Please check one or more stages in the Stage dropdown above.'
                            : 'No leads found matching your criteria. Convert an enquiry or click "+ Create Lead" to start!'}
                        </td>
                      </tr>
                    ) : (
                      sortedMyLeads.map((lead) => (
                        <tr key={lead.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td style={{ padding: '16px 20px' }}>
                            <span className="user-code-pill" style={{ color: '#818cf8' }}>{lead.lead_code}</span>
                          </td>

                          <td style={{ padding: '16px 20px' }}>
                            <div style={{ fontWeight: 600 }}>{lead.institute_name}</div>
                            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{lead.city} • {lead.institute_type}</div>
                          </td>

                          <td style={{ padding: '16px 20px' }}>
                            <DemoSlotCell lead={lead} />
                          </td>

                          <td style={{ padding: '16px 20px' }}>
                            {(() => {
                              const meta = getStatusMeta(lead.status);
                              return (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    whiteSpace: 'nowrap',
                                    padding: '4px 10px',
                                    borderRadius: '9999px',
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    color: meta.color,
                                    background: meta.bgColor,
                                    border: `1px solid ${meta.borderColor}`,
                                  }}
                                >
                                  {meta.label}
                                </span>
                              );
                            })()}
                          </td>

                          <td style={{ padding: '16px 20px' }}>
                            {lead.manager_name ? (
                              <div>
                                <strong>{lead.manager_name}</strong>
                                <span className="user-code-pill" style={{ marginLeft: '6px', fontSize: '0.75rem' }}>{lead.manager_code}</span>
                              </div>
                            ) : (
                              <span style={{ color: '#f59e0b', fontSize: '0.82rem', fontWeight: 600 }}>In Unassigned Pool</span>
                            )}
                          </td>

                          <td style={{ padding: '16px 20px', textAlign: 'right' }}>
                            <button
                              onClick={() => setSelectedLeadId(lead.id)}
                              className="btn-secondary"
                              style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                            >
                              View Details
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: MARKETING ASSETS */}
        {activeTab === 'assets' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: '20px' }}>
            {assets.map((asset) => {
              const hasMultiFiles = Array.isArray(asset.files) && asset.files.length > 0;
              const activeIndex = cardImageIndices[asset.id] || 0;
              const activeFile = hasMultiFiles ? asset.files![activeIndex] : null;
              const activeImageUrl = activeFile ? activeFile.url : asset.content_url;
              const bodyCopy = asset.body_text || (asset.file_type === 'text' ? asset.content_url : null);

              return (
                <div
                  key={asset.id}
                  className="glass-panel"
                  style={{
                    padding: '22px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '16px',
                    position: 'relative',
                    overflow: 'hidden',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                    {/* Category & Type Pills Header */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '4px 10px',
                          borderRadius: '6px',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          background: 'rgba(255, 255, 255, 0.06)',
                          color: '#c7d2fe',
                          border: '1px solid var(--border-subtle)',
                          textTransform: 'uppercase',
                        }}
                      >
                        <span>
                          {asset.file_type === 'image' ? '🖼️' : asset.file_type === 'pdf' ? '📄' : asset.file_type === 'video_link' ? '🎥' : '📝'}
                        </span>
                        <span>{asset.file_type.replace('_', ' ')}</span>
                      </span>

                      <span
                        style={{
                          fontSize: '0.75rem',
                          color: 'var(--text-muted)',
                          background: 'rgba(255, 255, 255, 0.03)',
                          padding: '3px 8px',
                          borderRadius: '4px',
                          fontWeight: 500,
                        }}
                      >
                        {asset.category}
                      </span>
                    </div>

                    {/* 1. DIRECT INLINE IMAGE PREVIEW WITH LEFT/RIGHT SCROLLERS (IF IMAGE TYPE) */}
                    {asset.file_type === 'image' && (
                      <div style={{ marginBottom: '14px', position: 'relative' }}>
                        <div
                          style={{
                            width: '100%',
                            height: '190px',
                            borderRadius: '8px',
                            overflow: 'hidden',
                            background: '#090d16',
                            border: '1px solid var(--border-subtle)',
                            position: 'relative',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <img
                            src={activeImageUrl}
                            alt={asset.title}
                            style={{
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover',
                              cursor: 'zoom-in',
                            }}
                            onClick={() => setLightboxData({ asset, index: activeIndex })}
                          />

                          {/* Floating Left Arrow on Card Image */}
                          {hasMultiFiles && asset.files!.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePrevImage(asset.id, asset.files!.length);
                              }}
                              style={{
                                position: 'absolute',
                                left: '8px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                width: '32px',
                                height: '32px',
                                borderRadius: '50%',
                                background: 'rgba(15, 23, 42, 0.75)',
                                backdropFilter: 'blur(4px)',
                                border: '1px solid rgba(255,255,255,0.2)',
                                color: '#ffffff',
                                fontSize: '1.2rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                boxShadow: '0 4px 10px rgba(0,0,0,0.5)',
                              }}
                            >
                              ‹
                            </button>
                          )}

                          {/* Floating Right Arrow on Card Image */}
                          {hasMultiFiles && asset.files!.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleNextImage(asset.id, asset.files!.length);
                              }}
                              style={{
                                position: 'absolute',
                                right: '8px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                width: '32px',
                                height: '32px',
                                borderRadius: '50%',
                                background: 'rgba(15, 23, 42, 0.75)',
                                backdropFilter: 'blur(4px)',
                                border: '1px solid rgba(255,255,255,0.2)',
                                color: '#ffffff',
                                fontSize: '1.2rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                boxShadow: '0 4px 10px rgba(0,0,0,0.5)',
                              }}
                            >
                              ›
                            </button>
                          )}

                          {/* Zoom button */}
                          <div
                            onClick={() => setLightboxData({ asset, index: activeIndex })}
                            style={{
                              position: 'absolute',
                              bottom: '8px',
                              right: '8px',
                              background: 'rgba(0,0,0,0.65)',
                              backdropFilter: 'blur(4px)',
                              padding: '3px 7px',
                              borderRadius: '4px',
                              fontSize: '0.72rem',
                              color: '#ffffff',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            🔍 Zoom
                          </div>
                        </div>

                        {/* Dots & Indicator */}
                        {hasMultiFiles && asset.files!.length > 1 && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px',
                              marginTop: '8px',
                            }}
                          >
                            {asset.files!.map((_, idx) => (
                              <button
                                key={idx}
                                onClick={() => setCardImageIndices({ ...cardImageIndices, [asset.id]: idx })}
                                style={{
                                  width: idx === activeIndex ? '18px' : '7px',
                                  height: '7px',
                                  borderRadius: '4px',
                                  background: idx === activeIndex ? '#818cf8' : 'rgba(255,255,255,0.2)',
                                  border: 'none',
                                  cursor: 'pointer',
                                  transition: 'all 0.2s ease',
                                }}
                              />
                            ))}
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginLeft: '6px' }}>
                              {activeIndex + 1}/{asset.files!.length}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Title */}
                    <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
                      {asset.title}
                    </h3>

                    {/* Usage Instructions (Internal note for reps) */}
                    {asset.description && (
                      <div style={{ marginBottom: '10px' }}>
                        <p
                          style={{
                            fontSize: '0.82rem',
                            color: 'var(--text-muted)',
                            lineHeight: '1.45',
                            margin: 0,
                            fontStyle: 'italic',
                            ...(expandedInstructions[asset.id]
                              ? { whiteSpace: 'pre-line' }
                              : {
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }),
                          }}
                        >
                          💡 {asset.description}
                        </p>
                        {(asset.description.length > 80 || asset.description.includes('\n')) && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedInstructions((prev) => ({
                                ...prev,
                                [asset.id]: !prev[asset.id],
                              }))
                            }
                            style={{
                              background: 'none',
                              border: 'none',
                              color: '#818cf8',
                              cursor: 'pointer',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              padding: '3px 0 0 0',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                            }}
                          >
                            {expandedInstructions[asset.id] ? 'Show less ▲' : 'Show full instructions ▼'}
                          </button>
                        )}
                      </div>
                    )}

                    {/* 2. STYLED MONOSPACE BODY TEXT BOX WITH COPY BUTTON (ACROSS ALL TYPES) */}
                    {bodyCopy && (
                      <div
                        style={{
                          position: 'relative',
                          padding: '12px 14px',
                          background: 'rgba(15, 23, 42, 0.85)',
                          border: '1px dashed rgba(99, 102, 241, 0.3)',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '0.8rem',
                          color: '#cbd5e1',
                          flex: asset.file_type === 'text' ? 1 : 'none',
                          minHeight: asset.file_type === 'text' ? '180px' : 'auto',
                          maxHeight: asset.file_type === 'text' ? '300px' : '110px',
                          overflowY: 'auto',
                          whiteSpace: 'pre-wrap',
                          fontFamily: 'monospace',
                          lineHeight: '1.5',
                          marginBottom: '6px',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => copyToClipboard(bodyCopy, 'outreach copy')}
                          title="Copy message copy"
                          style={{
                            position: 'sticky',
                            top: '0',
                            float: 'right',
                            marginLeft: '8px',
                            background: 'rgba(99, 102, 241, 0.25)',
                            color: '#c7d2fe',
                            border: '1px solid rgba(99, 102, 241, 0.4)',
                            borderRadius: '4px',
                            padding: '2px 8px',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            zIndex: 1,
                          }}
                        >
                          📋 Copy Text
                        </button>
                        {bodyCopy}
                      </div>
                    )}
                  </div>

                  {/* Card Action Buttons Bar */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '12px', borderTop: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', gap: '8px', width: '100%' }}>
                      {asset.file_type === 'image' ? (
                        <>
                          {hasMultiFiles && asset.files!.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => setDownloadPromptAsset(asset)}
                              className="btn-primary"
                              style={{ padding: '6px 12px', fontSize: '0.8rem', flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                            >
                              <span>📥</span>
                              <span>Download ({asset.files!.length})</span>
                            </button>
                          ) : (
                            <a
                              href={`${activeImageUrl}&download=true`}
                              download
                              className="btn-primary"
                              style={{ padding: '6px 12px', fontSize: '0.8rem', flex: 1, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                            >
                              <span>📥</span>
                              <span>Download</span>
                            </a>
                          )}

                          <button
                            onClick={() => setLightboxData({ asset, index: activeIndex })}
                            className="btn-secondary"
                            style={{ padding: '6px 14px', fontSize: '0.8rem' }}
                          >
                            👁️ View
                          </button>
                        </>
                      ) : asset.file_type === 'pdf' ? (
                        <>
                          <a
                            href={`${asset.content_url}?download=true`}
                            className="btn-primary"
                            style={{ padding: '6px 12px', fontSize: '0.8rem', flex: 1, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                            download
                          >
                            <span>📥</span>
                            <span>Download PDF</span>
                          </a>
                          <a
                            href={asset.content_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-secondary"
                            style={{ padding: '6px 14px', fontSize: '0.8rem', textDecoration: 'none' }}
                          >
                            👁️ Open ↗
                          </a>
                        </>
                      ) : asset.file_type === 'video_link' ? (
                        <>
                          <button
                            onClick={() => copyToClipboard(asset.content_url, 'video link')}
                            className="btn-secondary"
                            style={{ padding: '6px 12px', fontSize: '0.8rem', flex: 1 }}
                          >
                            🔗 Copy Link
                          </button>
                          <a
                            href={asset.content_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-primary"
                            style={{ padding: '6px 14px', fontSize: '0.8rem', textDecoration: 'none' }}
                          >
                            ▶ Watch ↗
                          </a>
                        </>
                      ) : (
                        <button
                          onClick={() => copyToClipboard(bodyCopy || '', 'pitch template')}
                          className="btn-primary"
                          style={{ padding: '6px 14px', fontSize: '0.82rem', width: '100%' }}
                        >
                          📋 Copy Pitch Script
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}


        {/* CREATE LEAD MODAL */}
        <CreateLeadModal
          isOpen={isLeadModalOpen}
          onClose={() => {
            setIsLeadModalOpen(false);
            setEnquiryToConvert(null);
            setPlaceToConvert(null);
          }}
          onSuccess={handleLeadSuccess}
          initialEnquiry={enquiryToConvert}
          initialPlace={placeToConvert}
        />

        {/* LEAD DETAIL MODAL */}
        <LeadDetailModal
          leadId={selectedLeadId}
          initialLeadPreview={selectedLeadPreview}
          onClose={() => setSelectedLeadId(null)}
          onLeadUpdated={() => {
            fetchMyLeads();
            setDashboardRefreshKey((k) => k + 1);
          }}
          currentUser={user}
        />

        {/* Multi-Download Choice Modal */}
        {downloadPromptAsset && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(5, 8, 16, 0.75)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10000,
              padding: '20px',
            }}
          >
            <div
              className="glass-panel"
              style={{
                width: '100%',
                maxWidth: '420px',
                padding: '28px',
                boxShadow: 'var(--shadow-lg)',
                animation: 'slideUp 0.2s ease',
              }}
            >
              <h3 style={{ fontSize: '1.2rem', fontWeight: 800, marginBottom: '8px' }}>Download Asset Images</h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginBottom: '20px' }}>
                This asset contains <strong>{downloadPromptAsset.files?.length || 1} images</strong>. Which would you like to download?
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <a
                  href={`${downloadPromptAsset.files?.[cardImageIndices[downloadPromptAsset.id] || 0]?.url || downloadPromptAsset.content_url}&download=true`}
                  download
                  onClick={() => setDownloadPromptAsset(null)}
                  className="btn-primary"
                  style={{ padding: '12px', textAlign: 'center', textDecoration: 'none', fontSize: '0.9rem' }}
                >
                  📥 Download Current Image ({(cardImageIndices[downloadPromptAsset.id] || 0) + 1})
                </a>

                <button
                  onClick={() => handleDownloadAll(downloadPromptAsset)}
                  className="btn-secondary"
                  style={{ padding: '12px', fontSize: '0.9rem', color: '#c7d2fe', borderColor: '#818cf8' }}
                >
                  📦 Download All ({downloadPromptAsset.files?.length || 1} Images)
                </button>

                <button
                  type="button"
                  onClick={() => setDownloadPromptAsset(null)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    fontSize: '0.85rem',
                    padding: '8px',
                    cursor: 'pointer',
                    marginTop: '4px',
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Lightbox Modal */}
        {lightboxData && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(3, 7, 18, 0.94)',
              backdropFilter: 'blur(12px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
              padding: '24px',
            }}
            onClick={() => setLightboxData(null)}
          >
            <div
              style={{
                position: 'relative',
                maxWidth: '90vw',
                maxHeight: '85vh',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <span style={{ color: '#ffffff', fontWeight: 700, fontSize: '1rem' }}>
                  {lightboxData.asset.title}
                  {Array.isArray(lightboxData.asset.files) && lightboxData.asset.files.length > 1 && (
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginLeft: '10px' }}>
                      ({lightboxData.index + 1} of {lightboxData.asset.files.length})
                    </span>
                  )}
                </span>
                <button
                  onClick={() => setLightboxData(null)}
                  style={{
                    background: 'rgba(255, 255, 255, 0.1)',
                    border: 'none',
                    color: '#ffffff',
                    fontSize: '1.2rem',
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    cursor: 'pointer',
                  }}
                >
                  ✕
                </button>
              </div>

              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <img
                  src={
                    lightboxData.asset.files && lightboxData.asset.files.length > 0
                      ? lightboxData.asset.files[lightboxData.index]?.url
                      : lightboxData.asset.content_url
                  }
                  alt={lightboxData.asset.title}
                  style={{
                    maxWidth: '85vw',
                    maxHeight: '75vh',
                    borderRadius: '10px',
                    boxShadow: '0 20px 50px rgba(0,0,0,0.8)',
                    objectFit: 'contain',
                  }}
                />

                {Array.isArray(lightboxData.asset.files) && lightboxData.asset.files.length > 1 && (
                  <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setLightboxData({
                          asset: lightboxData.asset,
                          index: (lightboxData.index - 1 + lightboxData.asset.files!.length) % lightboxData.asset.files!.length,
                        });
                      }}
                      style={{
                        position: 'absolute',
                        left: '-48px',
                        background: 'rgba(255, 255, 255, 0.15)',
                        border: 'none',
                        color: '#ffffff',
                        fontSize: '1.8rem',
                        width: '44px',
                        height: '44px',
                        borderRadius: '50%',
                        cursor: 'pointer',
                      }}
                    >
                      ‹
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setLightboxData({
                          asset: lightboxData.asset,
                          index: (lightboxData.index + 1) % lightboxData.asset.files!.length,
                        });
                      }}
                      style={{
                        position: 'absolute',
                        right: '-48px',
                        background: 'rgba(255, 255, 255, 0.15)',
                        border: 'none',
                        color: '#ffffff',
                        fontSize: '1.8rem',
                        width: '44px',
                        height: '44px',
                        borderRadius: '50%',
                        cursor: 'pointer',
                      }}
                    >
                      ›
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ENQUIRY DETAILS MODAL */}
        {selectedEnquiry && (

          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(5, 8, 16, 0.75)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1100,
              padding: '20px',
              animation: 'fadeIn 0.15s ease',
            }}
          >
            <div
              className="glass-panel"
              style={{
                width: '100%',
                maxWidth: '580px',
                maxHeight: '90vh',
                overflowY: 'auto',
                padding: '32px',
                boxShadow: 'var(--shadow-lg)',
                animation: 'slideUp 0.2s ease',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className="user-code-pill" style={{ color: '#38bdf8' }}>{selectedEnquiry.enquiry_code}</span>
                    {(selectedEnquiry as any).promoter_code && (
                      <span className="badge-role promoter" style={{ fontSize: '0.74rem' }}>
                        Promoter: {(selectedEnquiry as any).promoter_code} {(selectedEnquiry as any).promoter_name ? `(${(selectedEnquiry as any).promoter_name})` : ''}
                      </span>
                    )}
                    {selectedEnquiry.claimed_at && (
                      <span style={{ fontSize: '0.72rem', color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', padding: '2px 8px', borderRadius: '10px', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                        ⚡ Claimed Lead
                      </span>
                    )}
                  </div>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '6px' }}>Enquiry Details</h2>
                </div>
                <button onClick={() => setSelectedEnquiry(null)} style={{ color: 'var(--text-muted)', fontSize: '1.4rem' }}>
                  ✕
                </button>
              </div>

              {/* Unclaimed Promoter Lead Banner */}
              {selectedEnquiry.promoter_id &&
                (!selectedEnquiry.claimed_at || (selectedEnquiry as any).owner_id === (selectedEnquiry as any).promoter_id) &&
                selectedEnquiry.status !== 'converted_to_lead' &&
                selectedEnquiry.status !== 'discarded' && (
                  <div
                    style={{
                      padding: '14px',
                      borderRadius: 'var(--radius-md)',
                      background: 'linear-gradient(135deg, rgba(244, 63, 94, 0.15) 0%, rgba(225, 29, 72, 0.25) 100%)',
                      border: '1px solid rgba(244, 63, 94, 0.4)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '16px',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#fda4af', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>📢</span> Unclaimed Promoter Lead
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        Grab this lead to move it into your direct queue and claim attribution.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleClaimEnquiry(selectedEnquiry.id)}
                      disabled={claimingId === selectedEnquiry.id}
                      className="btn-primary"
                      style={{
                        padding: '7px 14px',
                        fontSize: '0.82rem',
                        background: '#f43f5e',
                        border: 'none',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <span>⚡</span>
                      <span>{claimingId === selectedEnquiry.id ? 'Claiming...' : 'Grab Lead'}</span>
                    </button>
                  </div>
                )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '0.9rem', marginBottom: '24px' }}>
                <div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem', display: 'block' }}>SPOC / Contact Person</span>
                  <strong style={{ color: 'var(--text-primary)', fontSize: '1rem' }}>{selectedEnquiry.spoc_name}</strong>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div style={{ padding: '10px 14px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '6px' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', display: 'block', marginBottom: '3px' }}>Phone Number</span>
                    <a href={`tel:${selectedEnquiry.phone}`} style={{ color: '#38bdf8', fontWeight: 600, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      📞 {selectedEnquiry.phone}
                    </a>
                  </div>
                  <div style={{ padding: '10px 14px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '6px' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', display: 'block', marginBottom: '3px' }}>Email Address</span>
                    {selectedEnquiry.email ? (
                      <a href={`mailto:${selectedEnquiry.email}`} style={{ color: '#818cf8', fontWeight: 600, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        ✉️ {selectedEnquiry.email}
                      </a>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>—</span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', display: 'block' }}>Institute Name & Type</span>
                    <strong>{selectedEnquiry.institute_name || selectedEnquiry.institute_type}</strong>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{selectedEnquiry.institute_type || 'School'}</div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', display: 'block' }}>Location & Size</span>
                    <strong>{[selectedEnquiry.city, selectedEnquiry.country || 'India'].filter(Boolean).join(', ')}</strong>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {selectedEnquiry.student_count ? `${selectedEnquiry.student_count} Students` : 'Size unspecified'}
                    </div>
                  </div>
                </div>

                {/* Team Involved */}
                <div style={{ padding: '12px 14px', background: 'rgba(99, 102, 241, 0.06)', border: '1px solid rgba(99, 102, 241, 0.2)', borderRadius: '6px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '0.82rem' }}>
                  <div>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem', textTransform: 'uppercase', display: 'block' }}>Owner</span>
                    <strong style={{ color: '#c7d2fe' }}>
                      {selectedEnquiry.owner_code ? `${selectedEnquiry.owner_name} (${selectedEnquiry.owner_code})` : 'Unclaimed / Pool'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem', textTransform: 'uppercase', display: 'block' }}>Manager</span>
                    <strong style={{ color: selectedEnquiry.manager_name ? '#34d399' : 'var(--text-muted)' }}>
                      {selectedEnquiry.manager_name ? `${selectedEnquiry.manager_name} (${selectedEnquiry.manager_code})` : 'Pending Conversion'}
                    </strong>
                  </div>
                </div>

                {selectedEnquiry.message && (
                  <div style={{ padding: '12px', background: 'rgba(255, 255, 255, 0.03)', borderRadius: 'var(--radius-sm)' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem', display: 'block', marginBottom: '4px' }}>Requirements / Message</span>
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: 0, whiteSpace: 'pre-line' }}>{selectedEnquiry.message}</p>
                  </div>
                )}

                {/* Qualification Stage Selector */}
                <div style={{ padding: '12px 14px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', textTransform: 'uppercase', fontWeight: 600 }}>Enquiry Stage</span>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Current: <strong style={{ color: '#ffffff', textTransform: 'capitalize' }}>{selectedEnquiry.status.replace(/_/g, ' ')}</strong>
                    </span>
                  </div>
                  {selectedEnquiry.status !== 'converted_to_lead' ? (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {(['new', 'contacted', 'in_discussion', 'discarded'] as const).map((st) => {
                        const isActive = selectedEnquiry.status === st;
                        const labels: Record<string, string> = {
                          new: '✨ New',
                          contacted: '📞 Contacted',
                          in_discussion: '💬 In Discussion',
                          discarded: '✕ Discard',
                        };
                        return (
                          <button
                            key={st}
                            type="button"
                            disabled={isActive}
                            onClick={() => handleUpdateStatus(selectedEnquiry.id, st)}
                            style={{
                              padding: '5px 12px',
                              fontSize: '0.78rem',
                              borderRadius: '16px',
                              fontWeight: 600,
                              cursor: isActive ? 'default' : 'pointer',
                              background: isActive ? 'rgba(99, 102, 241, 0.3)' : 'rgba(255, 255, 255, 0.05)',
                              border: isActive ? '1px solid #6366f1' : '1px solid var(--border-subtle)',
                              color: isActive ? '#ffffff' : 'var(--text-secondary)',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            {labels[st]}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.82rem', color: '#34d399', fontWeight: 600 }}>
                      ✅ Already Converted to Pipeline Lead {selectedEnquiry.lead_code ? `(${selectedEnquiry.lead_code})` : ''}
                    </div>
                  )}
                </div>

                {/* Internal Interaction & Follow-up Notes */}
                <div style={{ padding: '12px 14px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', textTransform: 'uppercase', fontWeight: 600 }}>Internal Notes</span>
                    <span style={{ fontSize: '0.72rem', color: '#fbbf24' }}>🔒 Internal Pre-Sales & Admin Only</span>
                  </div>
                  <textarea
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    rows={3}
                    placeholder="Record interaction notes, call feedback, client concerns, follow-up schedule..."
                    className="input-field"
                    style={{ width: '100%', fontSize: '0.85rem', resize: 'vertical', minHeight: '68px', padding: '8px 12px', boxSizing: 'border-box' }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                    <button
                      type="button"
                      onClick={handleSaveNotes}
                      disabled={isSavingNotes || notesDraft === (selectedEnquiry.internal_notes || '')}
                      className="btn-secondary"
                      style={{
                        padding: '5px 14px',
                        fontSize: '0.78rem',
                        opacity: notesDraft === (selectedEnquiry.internal_notes || '') ? 0.6 : 1,
                        cursor: notesDraft === (selectedEnquiry.internal_notes || '') ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {isSavingNotes ? 'Saving Notes...' : 'Save Notes'}
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', alignItems: 'center', flexWrap: 'wrap', borderTop: '1px solid var(--border-subtle)', paddingTop: '16px' }}>
                <button onClick={() => setSelectedEnquiry(null)} className="btn-secondary" style={{ padding: '8px 18px', fontSize: '0.86rem' }}>
                  Close
                </button>

                {selectedEnquiry.status !== 'converted_to_lead' && (
                  <button
                    onClick={() => {
                      const confirmed = window.confirm(
                        `Are you sure you want to convert enquiry ${selectedEnquiry.enquiry_code} (${selectedEnquiry.institute_name || selectedEnquiry.institute_type}) into an active pipeline lead?`
                      );
                      if (!confirmed) return;
                      const enq = selectedEnquiry;
                      setSelectedEnquiry(null);
                      setEnquiryToConvert(enq);
                      setIsLeadModalOpen(true);
                    }}
                    className="btn-primary"
                    style={{
                      background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                      padding: '8px 18px',
                      fontSize: '0.86rem',
                      fontWeight: 700,
                    }}
                  >
                    Convert to Lead ➔
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: BUSINESS & REWARDS */}
        {activeTab === 'business' && (
          <ActorBusinessLedger
            roleTitle={`${roleTitle} • Business & Rewards`}
            roleColor={roleColor}
          />
        )}

        {/* TAB 5: PLACES DATABASE & OUTREACH PIPELINE (Kept mounted after first visit for instant switching) */}
        {user?.has_database_access && visitedTabs.database && (
          <div style={{ display: activeTab === 'database' ? 'block' : 'none' }}>
            <ActorDatabaseWorkspace
              user={user}
              refreshTrigger={dbRefreshKey}
              onConvertToLead={(place) => {
                setPlaceToConvert(place);
                setEnquiryToConvert(null);
                setIsLeadModalOpen(true);
              }}
              onOpenLead={(leadId) => {
                setActiveTab('leads');
                setSelectedLeadId(leadId);
              }}
              onDatabaseUpdated={() => {
                setDashboardRefreshKey((k) => k + 1);
              }}
            />
          </div>
        )}
        {activeTab === 'database' && !user?.has_database_access && (
          <div className="glass-panel" style={{ padding: '48px', textAlign: 'center', maxWidth: '520px', margin: '40px auto' }}>
            <div style={{ fontSize: '2.5rem', marginBottom: '12px' }}>🔒</div>
            <h3 style={{ fontSize: '1.2rem', fontWeight: 800, marginBottom: '8px' }}>Places Database Access Required</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: '1.5' }}>
              Your account does not currently have Places Database access enabled. Please contact your system administrator to assign outreach database access to your profile.
            </p>
          </div>
        )}
      </div>
    </ActorShell>
  );
}
