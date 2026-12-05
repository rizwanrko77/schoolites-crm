import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { VALID_DEMO_MODES, resolveEffectiveDemoStatus } from '@/lib/leadStatuses';
import {
  combinePhoneWithDialCode,
  sanitizeStoredPhone,
  splitPhoneByCountry,
  validatePhoneNumber,
} from '@/lib/countries';
import { compareDemoSlots, isDemoOverdue, isDemoTodayIST, isDemoUpcomingIST, sanitizeHttpUrl, toSlotDateKey } from '@/lib/slotFormat';

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized: Session required.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const view = searchParams.get('view') || 'all'; // 'unassigned', 'my', 'all', 'created_by_me'
    const statusParam = searchParams.get('statuses') || searchParams.get('status');
    const demoFilter = (searchParams.get('demo_filter') || 'all').toLowerCase().trim();
    const sortBy = searchParams.get('sort_by') || 'created_desc';
    const search = searchParams.get('search')?.toLowerCase().trim() || '';

    let leads;

    if (user.role === 'pre_sales' || user.role === 'referral' || view === 'created_by_me') {
      // Scoped to leads created or promoted by the current user
      leads = await sql`
        SELECT l.id, l.lead_code, l.owner_id, l.promoter_id, l.manager_id, l.source_enquiry_id,
               l.institute_type, l.institute_name, l.country, l.city, l.student_strength,
               l.current_erp, l.current_erp_name,
               l.spoc_name, l.spoc_role, l.spoc_phone, l.spoc_email,
               l.dm_same_as_spoc, l.dm_name, l.dm_role, l.dm_phone, l.dm_email,
               l.additional_contact_name, l.additional_contact_role, l.additional_contact_phone, l.additional_contact_email,
               l.decision_flow, l.preferred_slot_date, l.preferred_slot_time, l.preferred_slot_mode,
               l.demo_meet_url, l.demo_status, l.demo_status_reason, l.demo_updated_at, l.demo_updated_by, l.demo_completed_at,
               l.expected_start_date, l.additional_details,
               l.status, l.deal_value, l.is_duplicate, l.duplicate_of_lead_id, l.duplicate_flag_cleared,
               l.created_at, l.updated_at,
               u_owner.name as owner_name, u_owner.user_code as owner_code, u_owner.role as owner_role,
               u_mgr.name as manager_name, u_mgr.user_code as manager_code,
               u_prom.name as promoter_name, u_prom.user_code as promoter_code,
               lc.contract_amount, lc.status as contract_status
        FROM leads l
        LEFT JOIN users u_owner ON l.owner_id = u_owner.id
        LEFT JOIN users u_mgr ON l.manager_id = u_mgr.id
        LEFT JOIN users u_prom ON l.promoter_id = u_prom.id
        LEFT JOIN lead_contracts lc ON l.id = lc.lead_id
        WHERE (l.owner_id = ${user.id} OR l.promoter_id = ${user.id})
        ORDER BY l.created_at DESC
      `;
    } else if (user.role === 'promoter') {
      // Promoter sees only leads originated from their promotions with masked contact data
      const rawLeads = await sql`
        SELECT l.id, l.lead_code, l.owner_id, l.promoter_id, l.manager_id, l.source_enquiry_id,
               l.institute_type, l.institute_name, l.country, l.city, l.student_strength,
               l.current_erp, l.current_erp_name,
               l.spoc_name, l.spoc_role, l.spoc_phone, l.spoc_email,
               l.decision_flow, l.preferred_slot_date, l.preferred_slot_time, l.preferred_slot_mode,
               l.demo_status, l.demo_updated_at, l.demo_completed_at,
               l.expected_start_date, l.additional_details,
               l.status, l.deal_value, l.is_duplicate, l.duplicate_of_lead_id, l.duplicate_flag_cleared,
               l.created_at, l.updated_at,
               u_owner.name as owner_name, u_owner.user_code as owner_code, u_owner.role as owner_role,
               u_mgr.name as manager_name, u_mgr.user_code as manager_code,
               u_prom.name as promoter_name, u_prom.user_code as promoter_code,
               lc.contract_amount, lc.status as contract_status
        FROM leads l
        LEFT JOIN users u_owner ON l.owner_id = u_owner.id
        LEFT JOIN users u_mgr ON l.manager_id = u_mgr.id
        LEFT JOIN users u_prom ON l.promoter_id = u_prom.id
        LEFT JOIN lead_contracts lc ON l.id = lc.lead_id
        WHERE l.promoter_id = ${user.id}
        ORDER BY l.created_at DESC
      `;
      leads = rawLeads.map((l: any) => ({
        ...l,
        spoc_phone: l.spoc_phone ? `${l.spoc_phone.slice(0, 3)}*****${l.spoc_phone.slice(-2)}` : '—',
        spoc_email: l.spoc_email ? l.spoc_email.replace(/(?<=^.).(?=.*@)/g, '*') : null,
        dm_phone: null,
        dm_email: null,
        additional_contact_phone: null,
        additional_contact_email: null,
      }));
    } else if (view === 'my') {
      // Leads assigned to current manager
      leads = await sql`
        SELECT l.id, l.lead_code, l.owner_id, l.promoter_id, l.manager_id, l.source_enquiry_id,
               l.institute_type, l.institute_name, l.country, l.city, l.student_strength,
               l.current_erp, l.current_erp_name,
               l.spoc_name, l.spoc_role, l.spoc_phone, l.spoc_email,
               l.dm_same_as_spoc, l.dm_name, l.dm_role, l.dm_phone, l.dm_email,
               l.additional_contact_name, l.additional_contact_role, l.additional_contact_phone, l.additional_contact_email,
               l.decision_flow, l.preferred_slot_date, l.preferred_slot_time, l.preferred_slot_mode,
               l.demo_meet_url, l.demo_status, l.demo_status_reason, l.demo_updated_at, l.demo_updated_by, l.demo_completed_at,
               l.expected_start_date, l.additional_details,
               l.status, l.deal_value, l.is_duplicate, l.duplicate_of_lead_id, l.duplicate_flag_cleared,
               l.created_at, l.updated_at,
               u_owner.name as owner_name, u_owner.user_code as owner_code, u_owner.role as owner_role,
               u_mgr.name as manager_name, u_mgr.user_code as manager_code,
               u_prom.name as promoter_name, u_prom.user_code as promoter_code,
               lc.contract_amount, lc.status as contract_status
        FROM leads l
        LEFT JOIN users u_owner ON l.owner_id = u_owner.id
        LEFT JOIN users u_mgr ON l.manager_id = u_mgr.id
        LEFT JOIN users u_prom ON l.promoter_id = u_prom.id
        LEFT JOIN lead_contracts lc ON l.id = lc.lead_id
        WHERE l.manager_id = ${user.id}
        ORDER BY l.created_at DESC
      `;
    } else if (view === 'unassigned') {
      // Unassigned leads pool
      leads = await sql`
        SELECT l.id, l.lead_code, l.owner_id, l.promoter_id, l.manager_id, l.source_enquiry_id,
               l.institute_type, l.institute_name, l.country, l.city, l.student_strength,
               l.current_erp, l.current_erp_name,
               l.spoc_name, l.spoc_role, l.spoc_phone, l.spoc_email,
               l.dm_same_as_spoc, l.dm_name, l.dm_role, l.dm_phone, l.dm_email,
               l.additional_contact_name, l.additional_contact_role, l.additional_contact_phone, l.additional_contact_email,
               l.decision_flow, l.preferred_slot_date, l.preferred_slot_time, l.preferred_slot_mode,
               l.demo_meet_url, l.demo_status, l.demo_status_reason, l.demo_updated_at, l.demo_updated_by, l.demo_completed_at,
               l.expected_start_date, l.additional_details,
               l.status, l.deal_value, l.is_duplicate, l.duplicate_of_lead_id, l.duplicate_flag_cleared,
               l.created_at, l.updated_at,
               u_owner.name as owner_name, u_owner.user_code as owner_code, u_owner.role as owner_role,
               u_mgr.name as manager_name, u_mgr.user_code as manager_code,
               u_prom.name as promoter_name, u_prom.user_code as promoter_code,
               lc.contract_amount, lc.status as contract_status
        FROM leads l
        LEFT JOIN users u_owner ON l.owner_id = u_owner.id
        LEFT JOIN users u_mgr ON l.manager_id = u_mgr.id
        LEFT JOIN users u_prom ON l.promoter_id = u_prom.id
        LEFT JOIN lead_contracts lc ON l.id = lc.lead_id
        WHERE (l.manager_id IS NULL OR l.status = 'unassigned')
        ORDER BY l.created_at DESC
      `;
    } else {
      // All leads view (Admin / BR overall view)
      leads = await sql`
        SELECT l.id, l.lead_code, l.owner_id, l.promoter_id, l.manager_id, l.source_enquiry_id,
               l.institute_type, l.institute_name, l.country, l.city, l.student_strength,
               l.current_erp, l.current_erp_name,
               l.spoc_name, l.spoc_role, l.spoc_phone, l.spoc_email,
               l.dm_same_as_spoc, l.dm_name, l.dm_role, l.dm_phone, l.dm_email,
               l.additional_contact_name, l.additional_contact_role, l.additional_contact_phone, l.additional_contact_email,
               l.decision_flow, l.preferred_slot_date, l.preferred_slot_time, l.preferred_slot_mode,
               l.demo_meet_url, l.demo_status, l.demo_status_reason, l.demo_updated_at, l.demo_updated_by, l.demo_completed_at,
               l.expected_start_date, l.additional_details,
               l.status, l.deal_value, l.is_duplicate, l.duplicate_of_lead_id, l.duplicate_flag_cleared,
               l.created_at, l.updated_at,
               u_owner.name as owner_name, u_owner.user_code as owner_code, u_owner.role as owner_role,
               u_mgr.name as manager_name, u_mgr.user_code as manager_code,
               u_prom.name as promoter_name, u_prom.user_code as promoter_code,
               lc.contract_amount, lc.status as contract_status
        FROM leads l
        LEFT JOIN users u_owner ON l.owner_id = u_owner.id
        LEFT JOIN users u_mgr ON l.manager_id = u_mgr.id
        LEFT JOIN users u_prom ON l.promoter_id = u_prom.id
        LEFT JOIN lead_contracts lc ON l.id = lc.lead_id
        ORDER BY l.created_at DESC
      `;
    }

    // Multi-status filtering (gracefully include legacy demo_scheduled/demo_completed during rollout)
    if (statusParam && statusParam !== 'all') {
      const activeStatuses = statusParam.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (activeStatuses.length > 0) {
        leads = leads.filter((l: any) => {
          let eff = (l.status || '').toLowerCase();
          if (eff === 'demo_scheduled') eff = l.manager_id ? 'assigned' : 'unassigned';
          if (eff === 'demo_completed') eff = l.manager_id ? 'in_discussion' : 'unassigned';
          return activeStatuses.includes(eff) || activeStatuses.includes((l.status || '').toLowerCase());
        });
      }
    }

    // Demo status & urgency filtering
    if (demoFilter && demoFilter !== 'all') {
      leads = leads.filter((l: any) => {
        const effDemo = resolveEffectiveDemoStatus(l.demo_status, l.status, Boolean(l.preferred_slot_date));
        if (demoFilter === 'overdue') {
          return isDemoOverdue(l.preferred_slot_date, l.preferred_slot_time, effDemo, l.status);
        }
        if (demoFilter === 'upcoming') {
          return isDemoUpcomingIST(l.preferred_slot_date, l.preferred_slot_time, effDemo, l.status);
        }
        if (demoFilter === 'today') {
          return isDemoTodayIST(l.preferred_slot_date, effDemo);
        }
        return effDemo === demoFilter;
      });
    }

    // Comprehensive search covering all fields collected in create lead form + owner and manager
    if (search) {
      leads = leads.filter((l: any) => {
        const matchField = (val?: string | null) => (val ? val.toLowerCase().includes(search) : false);
        const effDemo = resolveEffectiveDemoStatus(l.demo_status, l.status, Boolean(l.preferred_slot_date));

        return (
          matchField(l.lead_code) ||
          matchField(l.institute_name) ||
          matchField(l.institute_type) ||
          matchField(l.city) ||
          matchField(l.country) ||
          matchField(l.student_strength) ||
          matchField(l.current_erp_name) ||
          matchField(l.current_erp) ||
          matchField(l.spoc_name) ||
          matchField(l.spoc_role) ||
          matchField(l.spoc_phone) ||
          matchField(l.spoc_email) ||
          matchField(l.dm_name) ||
          matchField(l.dm_role) ||
          matchField(l.dm_phone) ||
          matchField(l.dm_email) ||
          matchField(l.additional_contact_name) ||
          matchField(l.additional_contact_role) ||
          matchField(l.additional_contact_phone) ||
          matchField(l.additional_contact_email) ||
          matchField(l.decision_flow) ||
          matchField(toSlotDateKey(l.preferred_slot_date)) ||
          matchField(l.preferred_slot_time) ||
          matchField(l.preferred_slot_mode) ||
          matchField(effDemo) ||
          matchField(l.expected_start_date) ||
          matchField(l.additional_details) ||
          matchField(l.owner_name) ||
          matchField(l.owner_code) ||
          matchField(l.manager_name) ||
          matchField(l.manager_code) ||
          matchField(l.status)
        );
      });
    }

    // Sort leads according to sortBy query
    leads.sort((a: any, b: any) => {
      const aCreated = new Date(a.created_at).getTime();
      const bCreated = new Date(b.created_at).getTime();
      const aUpdated = new Date(a.updated_at || a.created_at).getTime();
      const bUpdated = new Date(b.updated_at || b.created_at).getTime();

      switch (sortBy) {
        case 'demo_asc': {
          const cmp = compareDemoSlots(a.preferred_slot_date, a.preferred_slot_time, b.preferred_slot_date, b.preferred_slot_time, 'asc');
          return cmp !== 0 ? cmp : bCreated - aCreated;
        }
        case 'demo_desc': {
          const cmp = compareDemoSlots(a.preferred_slot_date, a.preferred_slot_time, b.preferred_slot_date, b.preferred_slot_time, 'desc');
          return cmp !== 0 ? cmp : bCreated - aCreated;
        }
        case 'created_asc':
          return aCreated - bCreated;
        case 'updated_desc':
          return bUpdated - aUpdated;
        case 'updated_asc':
          return aUpdated - bUpdated;
        case 'created_desc':
        default:
          return bCreated - aCreated;
      }
    });

    return NextResponse.json({ leads });
  } catch (err: any) {
    console.error('Error in GET /api/leads:', err);
    return NextResponse.json({ error: err.message || 'Failed to fetch leads' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized: Session required.' }, { status: 401 });
    }

    if (user.role === 'promoter') {
      return NextResponse.json(
        { error: 'Promoters cannot create leads directly. Inbound enquiries are qualified and converted by the Pre-Sales and Business Relations team.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      institute_type,
      institute_name,
      country,
      city,
      student_strength,
      current_erp,
      current_erp_name,
      spoc_name,
      spoc_role,
      spoc_phone,
      spoc_email,
      dm_same_as_spoc,
      dm_name,
      dm_role,
      dm_phone,
      dm_email,
      additional_contact_name,
      additional_contact_role,
      additional_contact_phone,
      additional_contact_email,
      decision_flow,
      preferred_slot_date,
      preferred_slot_time,
      preferred_slot_mode,
      demo_meet_url,
      expected_start_date,
      additional_details,
      deal_value,
      source_enquiry_id,
    } = body;

    // Basic Validation
    if (!institute_name || !institute_name.trim()) {
      return NextResponse.json({ error: 'Institute Name is required.' }, { status: 400 });
    }
    if (!spoc_name || !spoc_name.trim()) {
      return NextResponse.json({ error: 'SPOC Name is required.' }, { status: 400 });
    }
    if (!spoc_phone) {
      return NextResponse.json({ error: 'SPOC Mobile/WhatsApp is required.' }, { status: 400 });
    }

    let resolvedPromoterId: string | null = body.promoter_id || null;
    let lockedEnquirySpocPhone: string | null = null;
    if (source_enquiry_id) {
      const enqRes = await sql`
        SELECT promoter_id, phone, country
        FROM enquiries
        WHERE id = ${source_enquiry_id}
        LIMIT 1
      `;
      if (enqRes.length > 0) {
        if (!resolvedPromoterId && enqRes[0].promoter_id) {
          resolvedPromoterId = enqRes[0].promoter_id;
        }
        if (enqRes[0].phone && String(enqRes[0].phone).replace(/\D/g, '').length >= 7) {
          const splitEnq = splitPhoneByCountry(enqRes[0].phone, enqRes[0].country || country);
          lockedEnquirySpocPhone = splitEnq.localNumber
            ? combinePhoneWithDialCode(splitEnq.dialCode, splitEnq.localNumber)
            : sanitizeStoredPhone(enqRes[0].phone);
        }
      }
    }

    const storedSpocPhone = lockedEnquirySpocPhone || sanitizeStoredPhone(spoc_phone);
    const cleanSpocPhone = storedSpocPhone.replace(/[^0-9]/g, '');
    const spocPhoneErr = validatePhoneNumber(storedSpocPhone, country, 'SPOC Phone');
    if (spocPhoneErr) {
      return NextResponse.json({ error: spocPhoneErr }, { status: 400 });
    }
    if (!dm_same_as_spoc && dm_phone) {
      const dmPhoneErr = validatePhoneNumber(sanitizeStoredPhone(dm_phone), country, 'DM Phone');
      if (dmPhoneErr) {
        return NextResponse.json({ error: dmPhoneErr }, { status: 400 });
      }
    }
    if (additional_contact_phone) {
      const addPhoneErr = validatePhoneNumber(
        sanitizeStoredPhone(additional_contact_phone),
        country,
        'Additional Contact Phone'
      );
      if (addPhoneErr) {
        return NextResponse.json({ error: addPhoneErr }, { status: 400 });
      }
    }

    // Dynamic requirement check against form_field_configs
    try {
      const requiredFields = await sql`
        SELECT field_key, label 
        FROM form_field_configs 
        WHERE form_type = 'lead' AND is_visible = TRUE AND is_required = TRUE
      `;
      for (const rf of requiredFields) {
        const key = rf.field_key;
        if (Boolean(dm_same_as_spoc) && key.startsWith('dm_')) continue;
        if (key.startsWith('additional_contact_') && !additional_contact_name && !additional_contact_phone) continue;
        if (key === 'demo_meet_url' && preferred_slot_mode !== 'Virtual Meet') continue;
        const val = (body as any)[key];
        if (val === undefined || val === null || String(val).trim() === '') {
          return NextResponse.json({ error: `${rf.label} is required.` }, { status: 400 });
        }
      }
    } catch (cfgErr) {
      console.warn('Could not validate dynamic lead configs:', cfgErr);
    }

    // Resolve Decision Maker details if same_as_spoc is true
    const finalDmName = dm_same_as_spoc ? spoc_name : (dm_name || spoc_name);
    const finalDmRole = dm_same_as_spoc ? spoc_role : (dm_role || spoc_role);
    const finalDmPhone = dm_same_as_spoc
      ? storedSpocPhone
      : sanitizeStoredPhone(dm_phone) || storedSpocPhone;
    const finalDmEmail = dm_same_as_spoc ? spoc_email : (dm_email || null);
    const finalAdditionalPhone = additional_contact_phone ? sanitizeStoredPhone(additional_contact_phone) || null : null;

    // Normalize enum fields to match database check constraints
    const rawErp = current_erp ? String(current_erp).toLowerCase().trim() : 'unsure';
    const finalCurrentErp = ['yes', 'no', 'unsure'].includes(rawErp) ? rawErp : 'unsure';

    const rawMode = preferred_slot_mode ? String(preferred_slot_mode).trim() : null;
    const validModes: readonly string[] = VALID_DEMO_MODES;
    const finalSlotMode = rawMode && validModes.includes(rawMode) ? rawMode : null;
    const rawMeetUrl =
      finalSlotMode === 'Virtual Meet' && demo_meet_url && String(demo_meet_url).trim()
        ? String(demo_meet_url).trim()
        : null;
    const finalMeetUrl = rawMeetUrl ? sanitizeHttpUrl(rawMeetUrl) : null;
    if (rawMeetUrl && !finalMeetUrl) {
      return NextResponse.json(
        { error: 'Demo Meeting URL must be a valid link starting with http:// or https://.' },
        { status: 400 }
      );
    }

    if (!preferred_slot_date || !String(preferred_slot_date).trim()) {
      return NextResponse.json({ error: 'Demo Slot Date is required.' }, { status: 400 });
    }
    if (!preferred_slot_time || !String(preferred_slot_time).trim()) {
      return NextResponse.json({ error: 'Demo Slot Time is required.' }, { status: 400 });
    }
    if (!finalSlotMode) {
      return NextResponse.json({ error: 'Demo Mode is required.' }, { status: 400 });
    }
    if (finalSlotMode === 'Virtual Meet' && !finalMeetUrl) {
      return NextResponse.json({ error: 'Demo Meeting URL is required for Virtual Meet demos.' }, { status: 400 });
    }

    const hasDemoSlot = Boolean(preferred_slot_date && String(preferred_slot_date).trim());
    const initialDemoStatus = hasDemoSlot ? 'scheduled' : 'not_scheduled';
    const demoUpdatedAt = hasDemoSlot ? new Date().toISOString() : null;
    const demoUpdatedBy = hasDemoSlot ? user.id : null;


    // 1. Robust Duplicate Detection Check
    // Checks if phone (normalized digits / last 10 digits), email, or institute name + city already exists in leads table
    const normalizedSpocEmail = spoc_email ? spoc_email.trim().toLowerCase() : null;
    const cleanLast10Phone = cleanSpocPhone.length >= 10 ? cleanSpocPhone.slice(-10) : cleanSpocPhone;
    const normalizedInstitute = institute_name.trim().toLowerCase();
    const normalizedCity = city ? city.trim().toLowerCase() : '';
    let duplicateOfLeadId: string | null = null;
    let isDuplicate = false;

    const existingMatch = await sql`
      SELECT id, lead_code, institute_name, created_at
      FROM leads
      WHERE (
        regexp_replace(spoc_phone, '[^0-9]', '', 'g') = ${cleanSpocPhone}
        OR (LENGTH(regexp_replace(spoc_phone, '[^0-9]', '', 'g')) >= 10 AND RIGHT(regexp_replace(spoc_phone, '[^0-9]', '', 'g'), 10) = ${cleanLast10Phone})
        OR (${normalizedSpocEmail}::text IS NOT NULL AND spoc_email IS NOT NULL AND LOWER(TRIM(spoc_email)) = ${normalizedSpocEmail})
        OR (LOWER(TRIM(institute_name)) = ${normalizedInstitute} AND (${normalizedCity}::text != '' AND LOWER(TRIM(city)) = ${normalizedCity}))
      )
      LIMIT 1
    `;

    if (existingMatch.length > 0) {
      isDuplicate = true;
      duplicateOfLeadId = existingMatch[0].id;
    }

    // 2. Generate Lead Code
    const seqRes = await sql`SELECT nextval('lead_code_seq') as seq`;
    const leadCode = `LD-${seqRes[0].seq}`;

    // 3. Determine Initial Manager & Status:
    // If created by a Business Relations member, they can self-assign; otherwise 'unassigned'
    let initialManagerId: string | null = null;
    let initialStatus = 'unassigned';

    if (user.role === 'business_relations') {
      initialManagerId = user.id;
      initialStatus = 'assigned';
    }

    // 4. Insert Lead
    const insertRes = await sql`
      INSERT INTO leads (
        lead_code, owner_id, promoter_id, manager_id, source_enquiry_id,
        institute_type, institute_name, country, city, student_strength,
        current_erp, current_erp_name,
        spoc_name, spoc_role, spoc_phone, spoc_email,
        dm_same_as_spoc, dm_name, dm_role, dm_phone, dm_email,
        additional_contact_name, additional_contact_role, additional_contact_phone, additional_contact_email,
        decision_flow, preferred_slot_date, preferred_slot_time, preferred_slot_mode,
        demo_meet_url, demo_status, demo_updated_at, demo_updated_by,
        expected_start_date, additional_details,
        status, deal_value, is_duplicate, duplicate_of_lead_id
      ) VALUES (
        ${leadCode}, ${user.id}, ${resolvedPromoterId}, ${initialManagerId}, ${source_enquiry_id || null},
        ${institute_type || 'School'}, ${institute_name.trim()}, ${country || 'India'}, ${city || 'Unknown'}, ${student_strength || 'Unsure'},
        ${finalCurrentErp}, ${current_erp_name || null},
        ${spoc_name.trim()}, ${spoc_role ? spoc_role.trim() : 'SPOC'}, ${storedSpocPhone}, ${normalizedSpocEmail},
        ${Boolean(dm_same_as_spoc)}, ${finalDmName.trim()}, ${finalDmRole ? finalDmRole.trim() : 'Decision Maker'}, ${finalDmPhone}, ${finalDmEmail},
        ${additional_contact_name || null}, ${additional_contact_role || null}, ${finalAdditionalPhone}, ${additional_contact_email || null},
        ${decision_flow || null}, ${preferred_slot_date || null}, ${preferred_slot_time || null}, ${finalSlotMode},
        ${finalMeetUrl}, ${initialDemoStatus}, ${demoUpdatedAt}, ${demoUpdatedBy},
        ${expected_start_date || null}, ${additional_details || null},
        ${initialStatus}, ${deal_value ? parseFloat(deal_value) : 0.00}, ${isDuplicate}, ${duplicateOfLeadId}
      )
      RETURNING *
    `;

    const newLead = insertRes[0];

    // If converted from an enquiry, update enquiry status
    if (source_enquiry_id) {
      try {
        await sql`
          UPDATE enquiries 
          SET status = 'converted_to_lead', converted_lead_id = ${newLead.id} 
          WHERE id = ${source_enquiry_id}
        `;
      } catch (enqErr) {
        console.warn('Failed to update source enquiry converted status:', enqErr);
      }
    }

    // 5. Audit Log
    try {
      await sql`
        INSERT INTO audit_logs (record_type, record_id, actor_id, actor_name, action, metadata)
        VALUES ('lead', ${newLead.id}, ${user.id}, ${user.name}, 'lead_created', ${JSON.stringify({
          lead_code: leadCode,
          institute_name: newLead.institute_name,
          owner_code: user.user_code,
          is_duplicate: isDuplicate,
          duplicate_of: existingMatch.length > 0 ? existingMatch[0].lead_code : null,
          from_enquiry: Boolean(source_enquiry_id),
          demo_status: initialDemoStatus,
          demo_slot_date: preferred_slot_date || null,
          demo_slot_time: preferred_slot_time || null,
          demo_slot_mode: finalSlotMode,
        })})
      `;

      if (hasDemoSlot) {
        await sql`
          INSERT INTO audit_logs (record_type, record_id, actor_id, actor_name, action, metadata)
          VALUES ('lead', ${newLead.id}, ${user.id}, ${user.name}, 'demo_scheduled', ${JSON.stringify({
            lead_code: leadCode,
            to: {
              date: preferred_slot_date || null,
              time: preferred_slot_time || null,
              mode: finalSlotMode,
              meet_url: finalMeetUrl,
            },
          })})
        `;
      }
    } catch (auditErr) {
      console.warn('Failed to write audit log for lead creation:', auditErr);
    }

    return NextResponse.json({
      success: true,
      lead: newLead,
      duplicate_warning: isDuplicate
        ? `Note: Lead marked with Duplicate Flag matching ${existingMatch[0].lead_code} (${existingMatch[0].institute_name}).`
        : null,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to create lead' }, { status: 500 });
  }
}
