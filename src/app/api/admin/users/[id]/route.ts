import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { getTodayMidnightISTIso } from '@/lib/slotFormat';
import { classifyDbOutreachSplit } from '@/lib/searchMatch';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getSessionUser();
    if (!currentUser || currentUser.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized: Admin access required.' }, { status: 403 });
    }

    const { id: userId } = await params;

    // 1. Fetch user record
    const userResult = await sql`
      SELECT id, user_code, name, email, role, commission_rate, date_of_joining, description, is_active, has_database_access, created_at
      FROM users
      WHERE id = ${userId}
    `;

    if (!userResult || userResult.length === 0) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const user = userResult[0];

    // 2. Fetch actor's associated enquiries
    const enquiries = await sql`
      SELECT e.id, e.enquiry_code, e.owner_id, e.promoter_id, e.spoc_name, e.phone, e.email,
             e.institute_type, e.institute_name, e.country, e.city, e.student_count, e.website, e.message,
             e.status, e.converted_lead_id, e.created_at, e.internal_notes, e.claimed_at,
             u_owner.name as owner_name, u_owner.user_code as owner_code,
             u_prom.name as promoter_name, u_prom.user_code as promoter_code,
             l.lead_code, l.status as lead_status, l.deal_value as lead_deal_value,
             u_mgr.name as manager_name, u_mgr.user_code as manager_code
      FROM enquiries e
      LEFT JOIN users u_owner ON e.owner_id = u_owner.id
      LEFT JOIN users u_prom ON e.promoter_id = u_prom.id
      LEFT JOIN leads l ON e.converted_lead_id = l.id
      LEFT JOIN users u_mgr ON l.manager_id = u_mgr.id
      WHERE e.promoter_id = ${userId} OR e.owner_id = ${userId}
      ORDER BY e.created_at DESC
    `;

    // 3. Fetch actor's associated leads
    const leads = await sql`
      SELECT l.id, l.lead_code, l.institute_name, l.institute_type, l.city, l.country,
             l.status, l.deal_value, l.preferred_slot_date, l.preferred_slot_time, l.preferred_slot_mode,
             l.demo_status, l.demo_meet_url,
             l.manager_id, l.owner_id, l.promoter_id, l.created_at,
             u_mgr.name as manager_name, u_mgr.user_code as manager_code,
             u_owner.name as owner_name, u_owner.user_code as owner_code,
             u_prom.name as promoter_name, u_prom.user_code as promoter_code,
             lc.id as contract_id, lc.contract_amount, lc.status as contract_status, lc.start_date, lc.end_date,
             lc.promoter_rate, lc.owner_rate, lc.manager_rate
      FROM leads l
      LEFT JOIN users u_mgr ON l.manager_id = u_mgr.id
      LEFT JOIN users u_owner ON l.owner_id = u_owner.id
      LEFT JOIN users u_prom ON l.promoter_id = u_prom.id
      LEFT JOIN lead_contracts lc ON l.id = lc.lead_id
      WHERE l.manager_id = ${userId} OR l.owner_id = ${userId} OR l.promoter_id = ${userId}
         OR l.id IN (SELECT converted_lead_id FROM enquiries WHERE promoter_id = ${userId} AND converted_lead_id IS NOT NULL)
      ORDER BY l.created_at DESC
    `;

    // 4. Fetch invoices & payment clearance across their deals
    const invoices = await sql`
      SELECT ci.id, ci.contract_id, ci.lead_id, ci.invoice_number, ci.amount, ci.raise_date,
             ci.due_date, ci.status, ci.cleared_at, ci.payment_method, ci.payment_reference, ci.notes,
             l.lead_code, l.institute_name
      FROM contract_invoices ci
      JOIN leads l ON ci.lead_id = l.id
      WHERE l.manager_id = ${userId} OR l.owner_id = ${userId} OR l.promoter_id = ${userId}
         OR l.id IN (SELECT converted_lead_id FROM enquiries WHERE promoter_id = ${userId} AND converted_lead_id IS NOT NULL)
      ORDER BY ci.created_at DESC
    `;

    // 5. Fetch actor commission payouts for this specific user
    const payouts = await sql`
      SELECT
        acp.id,
        acp.invoice_id,
        acp.contract_id,
        acp.lead_id,
        acp.user_id,
        acp.actor_role,
        acp.commission_rate,
        acp.invoice_amount,
        acp.payout_amount,
        acp.invoice_status,
        acp.payout_status,
        acp.paid_at,
        acp.payment_method,
        acp.payment_reference,
        acp.notes,
        ci.invoice_number,
        ci.raise_date,
        ci.due_date,
        ci.cleared_at as invoice_cleared_at,
        l.lead_code,
        l.institute_name,
        l.city
      FROM actor_commission_payouts acp
      JOIN contract_invoices ci ON acp.invoice_id = ci.id
      JOIN leads l ON acp.lead_id = l.id
      WHERE acp.user_id = ${userId}
      ORDER BY ci.created_at DESC
    `;

    // 6. Aggregate performance stats & payout stats
    const totalEnquiries = enquiries.length;
    const newEnquiries = enquiries.filter((e: any) => e.status === 'new').length;
    const qualifiedEnquiries = enquiries.filter((e: any) => e.status === 'converted_to_lead').length;
    const totalLeads = leads.length;
    const wonLeads = leads.filter((l: any) => String(l.status).toLowerCase() === 'won').length;
    const activePipeline = leads.filter((l: any) => String(l.status).toLowerCase() !== 'won' && String(l.status).toLowerCase() !== 'lost').length;

    const totalContractValue = leads.reduce((acc: number, curr: any) => {
      const val = parseFloat(curr.contract_amount || curr.deal_value || '0');
      return acc + (isNaN(val) ? 0 : val);
    }, 0);

    const clearedPayments = invoices.reduce((acc: number, curr: any) => {
      if (curr.status === 'cleared') {
        const val = parseFloat(curr.amount || '0');
        return acc + (isNaN(val) ? 0 : val);
      }
      return acc;
    }, 0);

    const pendingInvoices = invoices.reduce((acc: number, curr: any) => {
      if (curr.status === 'raised' || curr.status === 'pending') {
        const val = parseFloat(curr.amount || '0');
        return acc + (isNaN(val) ? 0 : val);
      }
      return acc;
    }, 0);

    const conversionRate = totalEnquiries > 0
      ? Math.round((wonLeads / totalEnquiries) * 100)
      : totalLeads > 0
      ? Math.round((wonLeads / totalLeads) * 100)
      : 0;

    // Full contract potential across won or contracted deals for this actor
    const wonOrContractedLeads = leads.filter((l: any) => String(l.status).toLowerCase() === 'won' || Boolean(l.contract_id));
    const totalCommissionPotential = wonOrContractedLeads.reduce((acc: number, l: any) => {
      const contractVal = parseFloat(l.contract_amount || l.deal_value || '0');
      if (isNaN(contractVal) || contractVal <= 0) return acc;

      let rate = 0;
      if (l.manager_id === userId) {
        rate = l.manager_rate !== null ? parseFloat(l.manager_rate) : parseFloat(user.commission_rate || '10.0');
      } else if (l.owner_id === userId) {
        // Closer Priority: If owner is also manager, owner duplicate is waived to 0%
        const isOwnerCloser = Boolean(l.owner_id && l.manager_id && l.owner_id === l.manager_id);
        rate = isOwnerCloser
          ? 0
          : (l.owner_rate !== null ? parseFloat(l.owner_rate) : parseFloat(user.commission_rate || '10.0'));
      } else if (l.promoter_id === userId) {
        rate = l.promoter_rate !== null ? parseFloat(l.promoter_rate) : parseFloat(user.commission_rate || '10.0');
      }

      return acc + (contractVal * (rate / 100));
    }, 0);

    // Invoice-level payout stats from actor_commission_payouts
    const totalCommissionEarned = payouts.reduce((acc: number, p: any) => {
      return p.invoice_status === 'cleared' ? acc + parseFloat(p.payout_amount || '0') : acc;
    }, 0);
    const totalCommissionPaid = payouts.reduce((acc: number, p: any) => {
      return p.payout_status === 'paid' ? acc + parseFloat(p.payout_amount || '0') : acc;
    }, 0);
    const totalCommissionPendingPayout = payouts.reduce((acc: number, p: any) => {
      return (p.invoice_status === 'cleared' && p.payout_status !== 'paid') ? acc + parseFloat(p.payout_amount || '0') : acc;
    }, 0);
    const totalCommissionPendingInvoice = payouts.reduce((acc: number, p: any) => {
      return p.invoice_status !== 'cleared' ? acc + parseFloat(p.payout_amount || '0') : acc;
    }, 0);
    const totalCommissionUnbilled = Math.max(0, totalCommissionPotential - (totalCommissionEarned + totalCommissionPendingInvoice));

    // 6. Fetch database metrics & assigned businesses for database-eligible actors (pre_sales, referral, or explicit access)
    const isDbActor = Boolean(user.has_database_access || user.role === 'pre_sales' || user.role === 'referral');
    let databaseMetrics = null;
    let assignedBusinesses: any[] = [];

    if (isDbActor) {
      const todayMidnightIST = getTodayMidnightISTIso();

      // A. Query today's status change actions by this actor + today's CRM lead/demo follow-ups concurrently
      const [todayLogs, crmActivityRows] = await Promise.all([
        sql`
          SELECT h.id, h.place_id, h.business_id, h.action, h.old_status, h.new_status, h.notes, h.metadata, h.created_at,
                 b.name as business_name, b.city as business_city, b.area as business_area
          FROM db_place_history h
          LEFT JOIN db_businesses b ON h.place_id = b.place_id
          WHERE h.actor_id = ${userId}
            AND h.created_at >= ${todayMidnightIST}::timestamptz
          ORDER BY h.created_at ASC
        `,
        sql`
          SELECT record_type, record_id, action
          FROM audit_logs
          WHERE actor_id = ${userId}
            AND record_type IN ('lead', 'enquiry')
            AND action NOT IN ('lead_created', 'enquiry_created')
            AND created_at >= ${todayMidnightIST}::timestamptz
          UNION ALL
          SELECT record_type, record_id, 'note_added' as action
          FROM record_notes
          WHERE author_id = ${userId}
            AND record_type = 'lead'
            AND created_at >= ${todayMidnightIST}::timestamptz
        `,
      ]);

      // Compute dialing pace & consecutive time differences + classify New Outreach vs Follow-ups
      const split = classifyDbOutreachSplit(todayLogs);
      let prevTime: number | null = null;
      let prevPlaceId: string | null = null;
      const enrichedLogs = split.annotated
        .filter((log: any) => log.is_outreach)
        .map((log: any) => {
        const curTime = new Date(log.created_at).getTime();
        let elapsedSeconds: number | null = null;
        if (prevTime !== null) {
          const diffSec = Math.round((curTime - prevTime) / 1000);
          // If within 45 minutes, consider it active continuous dialing
          // Ignore sub-10 second duplicate saves on the same place to prevent skewing pacing metrics
          if (diffSec >= 10 && diffSec <= 45 * 60) {
            elapsedSeconds = diffSec;
          } else if (diffSec < 10 && log.place_id !== prevPlaceId && diffSec >= 4) {
            elapsedSeconds = diffSec;
          }
        }
        prevTime = curTime;
        prevPlaceId = log.place_id;
        return {
          id: log.id,
          place_id: log.place_id,
          business_id: log.business_id,
          action: log.action,
          old_status: log.old_status,
          new_status: log.new_status,
          notes: log.notes,
          metadata: log.metadata,
          created_at: log.created_at,
          business_name: log.business_name,
          business_city: log.business_city,
          business_area: log.business_area,
          elapsed_seconds: elapsedSeconds,
          activity_type: log.activity_type,
        };
      });

      // Breakdown of status transitions today
      const todayStatusBreakdown: Record<string, number> = {};
      enrichedLogs.forEach((log: any) => {
        if (log.action === 'assigned' || log.action === 'bulk_assigned') return;
        let st = (log.new_status || log.action || 'updated').toLowerCase();
        if (st === 'contact_later') st = 'callback';
        // If note was added without changing status from new/fresh/assigned, categorize as note_added rather than fresh/assigned
        if (log.action === 'note_added' && (st === 'new' || st === 'fresh' || st === 'assigned')) {
          st = 'note_added';
        }
        todayStatusBreakdown[st] = (todayStatusBreakdown[st] || 0) + 1;
      });

      const validPacingSecs = enrichedLogs
        .map((l: any) => l.elapsed_seconds)
        .filter((sec: any): sec is number => typeof sec === 'number' && sec > 0);

      const averagePacingMinutes = validPacingSecs.length > 0
        ? Number((validPacingSecs.reduce((a: number, b: number) => a + b, 0) / validPacingSecs.length / 60).toFixed(1))
        : null;

      const activeWorkingMinutes = validPacingSecs.length > 0
        ? Math.round(validPacingSecs.reduce((a: number, b: number) => a + b, 0) / 60)
        : 0;

      const uniqueCrmRecordsToday = new Set(crmActivityRows.map((r: any) => `${r.record_type}:${r.record_id}`));

      databaseMetrics = {
        hasAccess: Boolean(user.has_database_access),
        todayChangesCount: split.outreachActionsCount,
        workedTodayUnique: split.workedTodayUnique,
        newLeadsWorkedToday: split.newLeadsWorkedToday,
        dbFollowupsWorkedToday: split.dbFollowupsWorkedToday,
        crmFollowupsTodayUnique: uniqueCrmRecordsToday.size,
        crmActionsTodayCount: crmActivityRows.length,
        todayStatusBreakdown,
        averagePacingMinutes,
        activeWorkingMinutes,
        firstActivityToday: enrichedLogs.length > 0 ? enrichedLogs[0].created_at : null,
        lastActivityToday: enrichedLogs.length > 0 ? enrichedLogs[enrichedLogs.length - 1].created_at : null,
        todayLogs: [...enrichedLogs].reverse(), // Reverse for reverse-chronological UI timeline
      };

      // B. Fetch all assigned businesses for this actor
      assignedBusinesses = await sql`
        SELECT b.id, b.place_id, b.name, b.city, b.area, b.primary_phone, b.alternative_phone,
               b.rating, b.rating_count, b.status, b.assigned_at, b.last_contacted_at,
               b.callback_at, b.notes, b.converted_lead_id, l.lead_code as converted_lead_code,
               l.status as converted_lead_status, l.demo_status as converted_demo_status,
               l.preferred_slot_date as converted_demo_date, l.preferred_slot_time as converted_demo_time,
               b.maps_url, b.created_at, b.updated_at
        FROM db_businesses b
        LEFT JOIN leads l ON b.converted_lead_id = l.id
        WHERE b.assigned_to_user_id = ${userId}
        ORDER BY b.updated_at DESC
      `;
    }

    return NextResponse.json({
      user,
      stats: {
        totalEnquiries,
        newEnquiries,
        qualifiedEnquiries,
        totalLeads,
        activePipeline,
        wonLeads,
        totalContractValue,
        clearedPayments,
        pendingInvoices,
        conversionRate,
      },
      payoutStats: {
        totalCommissionPotential: Number(totalCommissionPotential.toFixed(2)),
        totalCommissionEarned: Number(totalCommissionEarned.toFixed(2)),
        totalCommissionPaid: Number(totalCommissionPaid.toFixed(2)),
        totalCommissionPendingPayout: Number(totalCommissionPendingPayout.toFixed(2)),
        totalCommissionPendingInvoice: Number(totalCommissionPendingInvoice.toFixed(2)),
        totalCommissionUnbilled: Number(totalCommissionUnbilled.toFixed(2)),
      },
      databaseMetrics,
      assignedBusinesses,
      enquiries,
      leads,
      invoices,
      payouts,
    });
  } catch (err: any) {
    console.error('Error in GET /api/admin/users/[id]:', err);
    return NextResponse.json({ error: err.message || 'Failed to fetch user performance' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getSessionUser();
    if (!currentUser || currentUser.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized: Admin access required.' }, { status: 403 });
    }

    const { id: userId } = await params;
    const body = await req.json();

    const existingUser = await sql`
      SELECT id, user_code, name, email, role, commission_rate, description, date_of_joining, has_database_access
      FROM users WHERE id = ${userId} LIMIT 1
    `;
    if (existingUser.length === 0) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const current = existingUser[0];
    const name = body.name !== undefined ? String(body.name).trim() : current.name;
    const email = body.email !== undefined ? String(body.email).trim().toLowerCase() : current.email;
    const description = body.description !== undefined ? String(body.description).trim() : current.description;
    const doj = body.date_of_joining !== undefined ? body.date_of_joining : current.date_of_joining;
    const commissionRate = body.commission_rate !== undefined && body.commission_rate !== null && body.commission_rate !== ''
      ? parseFloat(body.commission_rate)
      : current.commission_rate;
    const isEligibleForDb = current.role === 'pre_sales' || current.role === 'referral';
    const hasDatabaseAccess = isEligibleForDb
      ? (body.has_database_access !== undefined
          ? (body.has_database_access === true || body.has_database_access === 'true')
          : current.has_database_access)
      : false;

    if (!name) {
      return NextResponse.json({ error: 'Name cannot be empty' }, { status: 400 });
    }

    const updated = await sql`
      UPDATE users
      SET
        name = ${name},
        email = ${email},
        commission_rate = ${commissionRate},
        description = ${description},
        date_of_joining = ${doj},
        has_database_access = ${hasDatabaseAccess},
        updated_at = NOW()
      WHERE id = ${userId}
      RETURNING id, user_code, name, email, role, commission_rate, date_of_joining, description, is_active, has_database_access, updated_at
    `;

    // Audit log
    await sql`
      INSERT INTO audit_logs (record_type, record_id, actor_id, actor_name, action, metadata)
      VALUES (
        'user',
        ${userId},
        ${currentUser.id},
        ${currentUser.name},
        'USER_PROFILE_UPDATED',
        ${JSON.stringify({
          old_rate: current.commission_rate,
          new_rate: commissionRate,
          changes: {
            name: name !== current.name ? { from: current.name, to: name } : undefined,
            commission_rate: commissionRate !== current.commission_rate ? { from: current.commission_rate, to: commissionRate } : undefined,
          }
        })}
      )
    `;

    return NextResponse.json({ success: true, user: updated[0] });
  } catch (err: any) {
    console.error('Error in PATCH /api/admin/users/[id]:', err);
    return NextResponse.json({ error: err.message || 'Failed to update user' }, { status: 500 });
  }
}

