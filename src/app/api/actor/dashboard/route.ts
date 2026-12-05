import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { getTodayMidnightISTIso } from '@/lib/slotFormat';
import { classifyDbOutreachSplit } from '@/lib/searchMatch';

/**
 * GET /api/actor/dashboard
 * Session-scoped operational overview for Pre-Sales, Referral Partners, and Business Relations.
 */
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized: Session required.' }, { status: 401 });
    }

    const isBR = user.role === 'business_relations';
    const isPartner = user.role === 'pre_sales' || user.role === 'referral';
    if (!isBR && !isPartner && user.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden: Role does not have a dashboard.' }, { status: 403 });
    }

    const hasDbAccess = Boolean(user.has_database_access) && isPartner;
    const todayMidnightIST = getTodayMidnightISTIso();

    const [
      leadStatsRes,
      enquiryStatsRes,
      payoutStatsRes,
      poolStatsRes,
      demosRes,
      dbOverviewRes,
      todayLogsRes,
      callbacksRes,
      crmActivityRes,
    ] = await Promise.all([
      // 1. Lead stats (BR tracks assigned leads + self-generated; Partners track originated leads)
      sql`
        SELECT
          COUNT(*) FILTER (WHERE ${isBR} = TRUE AND manager_id = ${user.id})::int as managed_total,
          COUNT(*) FILTER (WHERE ${isBR} = TRUE AND manager_id = ${user.id} AND status NOT IN ('won', 'lost'))::int as managed_active,
          COUNT(*) FILTER (WHERE ${isBR} = TRUE AND manager_id = ${user.id} AND status = 'won')::int as managed_won,
          COUNT(*) FILTER (WHERE owner_id = ${user.id})::int as owned_total,
          COUNT(*) FILTER (WHERE owner_id = ${user.id} AND status NOT IN ('won', 'lost'))::int as owned_active,
          COUNT(*) FILTER (WHERE owner_id = ${user.id} AND status = 'won')::int as owned_won
        FROM leads;
      `,
      // 2. Enquiries owned by actor
      sql`
        SELECT
          COUNT(*)::int as total_enquiries,
          COUNT(*) FILTER (WHERE status IN ('new', 'contacted', 'qualified'))::int as open_enquiries,
          COUNT(*) FILTER (WHERE status = 'converted_to_lead')::int as converted_enquiries
        FROM enquiries
        WHERE owner_id = ${user.id};
      `,
      // 3. Payouts summary for actor
      sql`
        SELECT
          COALESCE(SUM(CASE WHEN invoice_status = 'cleared' THEN payout_amount ELSE 0 END), 0)::numeric as earned_cleared,
          COALESCE(SUM(CASE WHEN payout_status = 'paid' THEN payout_amount ELSE 0 END), 0)::numeric as disbursed_paid,
          COALESCE(SUM(CASE WHEN invoice_status != 'cleared' THEN payout_amount ELSE 0 END), 0)::numeric as pending_invoice
        FROM actor_commission_payouts
        WHERE user_id = ${user.id};
      `,
      // 4. Unassigned pool count (used for BR quick card)
      isBR
        ? sql`SELECT COUNT(*)::int as pool_count FROM leads WHERE manager_id IS NULL OR status = 'unassigned';`
        : Promise.resolve([{ pool_count: 0 }]),
      // 5. Demo schedule items scoped to actor (BR -> assigned manager; Partners -> lead owner)
      isBR
        ? sql`
            SELECT
              l.id, l.lead_code, l.institute_name, l.city, l.spoc_name, l.spoc_phone,
              l.status, l.demo_status, l.preferred_slot_date, l.preferred_slot_time,
              l.preferred_slot_mode, l.demo_meet_url, l.demo_completed_at, l.demo_updated_at,
              u_own.name as owner_name, u_mgr.name as manager_name
            FROM leads l
            LEFT JOIN users u_own ON l.owner_id = u_own.id
            LEFT JOIN users u_mgr ON l.manager_id = u_mgr.id
            WHERE l.manager_id = ${user.id}
              AND l.status NOT IN ('won', 'lost')
              AND (l.preferred_slot_date IS NOT NULL OR l.demo_status IN ('scheduled', 'rescheduled', 'followup_scheduled'))
            ORDER BY l.preferred_slot_date ASC NULLS LAST, l.preferred_slot_time ASC NULLS LAST
            LIMIT 60;
          `
        : sql`
            SELECT
              l.id, l.lead_code, l.institute_name, l.city, l.spoc_name, l.spoc_phone,
              l.status, l.demo_status, l.preferred_slot_date, l.preferred_slot_time,
              l.preferred_slot_mode, l.demo_meet_url, l.demo_completed_at, l.demo_updated_at,
              u_own.name as owner_name, u_mgr.name as manager_name
            FROM leads l
            LEFT JOIN users u_own ON l.owner_id = u_own.id
            LEFT JOIN users u_mgr ON l.manager_id = u_mgr.id
            WHERE l.owner_id = ${user.id}
              AND (l.preferred_slot_date IS NOT NULL OR l.demo_status IN ('scheduled', 'rescheduled', 'followup_scheduled', 'completed'))
            ORDER BY l.preferred_slot_date ASC NULLS LAST, l.preferred_slot_time ASC NULLS LAST
            LIMIT 60;
          `,
      // 6. Places DB portfolio metrics (when has_database_access)
      hasDbAccess
        ? sql`
            SELECT
              COUNT(*)::int as total_assigned,
              COUNT(*) FILTER (WHERE status IN ('new', 'fresh', 'unassigned', 'assigned'))::int as unworked_count,
              COUNT(*) FILTER (WHERE status NOT IN ('fresh', 'unassigned', 'new', 'assigned', 'converted_to_lead'))::int as active_outreach_count,
              COUNT(*) FILTER (WHERE status = 'converted_to_lead')::int as converted_count,
              COUNT(*) FILTER (
                WHERE status NOT IN ('fresh', 'unassigned', 'new', 'assigned')
                  AND last_contacted_at >= ${todayMidnightIST}::timestamptz
              )::int as worked_today_count
            FROM db_businesses
            WHERE assigned_to_user_id = ${user.id};
          `
        : Promise.resolve([]),
      // 7. Places outreach actions performed Today (IST)
      hasDbAccess
        ? sql`
            SELECT place_id, business_id, action, old_status, new_status
            FROM db_place_history
            WHERE actor_id = ${user.id}
              AND created_at >= ${todayMidnightIST}::timestamptz
            ORDER BY created_at ASC;
          `
        : Promise.resolve([]),
      // 8. Upcoming & due callbacks from Places DB
      hasDbAccess
        ? sql`
            SELECT id, place_id, name, city, area, primary_phone, status, callback_at, notes
            FROM db_businesses
            WHERE assigned_to_user_id = ${user.id}
              AND status != 'converted_to_lead'
              AND (status IN ('contact_later', 'callback') OR callback_at IS NOT NULL)
            ORDER BY
              CASE WHEN callback_at IS NOT NULL THEN 0 ELSE 1 END,
              callback_at ASC NULLS LAST,
              updated_at DESC
            LIMIT 25;
          `
        : Promise.resolve([]),
      // 9. Today's CRM Lead / Demo / Enquiry follow-up updates
      isPartner
        ? sql`
            SELECT
              (SELECT COUNT(*)::int FROM audit_logs WHERE actor_id = ${user.id} AND record_type IN ('lead', 'enquiry') AND action NOT IN ('lead_created', 'enquiry_created') AND created_at >= ${todayMidnightIST}::timestamptz) +
              (SELECT COUNT(*)::int FROM record_notes WHERE author_id = ${user.id} AND record_type = 'lead' AND created_at >= ${todayMidnightIST}::timestamptz) as actions_count;
          `
        : Promise.resolve([{ actions_count: 0 }]),
    ]);

    const ls = leadStatsRes[0] || {};
    const es = enquiryStatsRes[0] || {};
    const ps = payoutStatsRes[0] || {};
    const poolCount = Number(poolStatsRes[0]?.pool_count) || 0;

    const totalLeads = isBR ? Number(ls.managed_total) || 0 : Number(ls.owned_total) || 0;
    const activePipeline = isBR ? Number(ls.managed_active) || 0 : Number(ls.owned_active) || 0;
    const wonLeads = isBR ? Number(ls.managed_won) || 0 : Number(ls.owned_won) || 0;
    const conversionRate = totalLeads > 0 ? Math.round((wonLeads / totalLeads) * 100) : 0;

    const todayOutcomeBreakdown: Record<string, number> = {};
    const split = classifyDbOutreachSplit(todayLogsRes);
    if (hasDbAccess) {
      for (const row of split.annotated) {
        if (!row.is_outreach) continue;
        let st = String(row.new_status || row.action || 'updated').toLowerCase();
        if (st === 'contact_later') st = 'callback';
        if (row.action === 'note_added' && (st === 'new' || st === 'fresh' || st === 'assigned')) {
          st = 'note_added';
        }
        todayOutcomeBreakdown[st] = (todayOutcomeBreakdown[st] || 0) + 1;
      }
    }

    const dbOv = dbOverviewRes[0] || {};
    const crmActionsTodayCount = Number(crmActivityRes[0]?.actions_count) || 0;
    const workedTodayCount = Math.max(Number(dbOv.worked_today_count) || 0, split.workedTodayUnique);

    return NextResponse.json({
      role: user.role,
      hasDatabaseAccess: hasDbAccess,
      kpis: {
        totalEnquiries: Number(es.total_enquiries) || 0,
        openEnquiries: Number(es.open_enquiries) || 0,
        totalLeads,
        activePipeline,
        wonLeads,
        conversionRate,
        earnedCleared: Number(ps.earned_cleared) || 0,
        disbursedPaid: Number(ps.disbursed_paid) || 0,
        pendingInvoiceRewards: Number(ps.pending_invoice) || 0,
        unassignedPoolCount: poolCount,
        myGeneratedLeadsCount: Number(ls.owned_total) || 0,
      },
      demos: demosRes,
      outreach: hasDbAccess
        ? {
            totalAssigned: Number(dbOv.total_assigned) || 0,
            unworkedCount: Number(dbOv.unworked_count) || 0,
            activeOutreachCount: Number(dbOv.active_outreach_count) || 0,
            convertedCount: Number(dbOv.converted_count) || 0,
            workedTodayCount,
            newLeadsWorkedToday: split.newLeadsWorkedToday,
            dbFollowupsWorkedToday: split.dbFollowupsWorkedToday,
            crmActionsTodayCount,
            actionsTodayCount: split.outreachActionsCount,
            todayOutcomeBreakdown,
            callbacks: callbacksRes,
          }
        : null,
    });
  } catch (err: unknown) {
    console.error('Error in GET /api/actor/dashboard:', err);
    const message = err instanceof Error ? err.message : 'Failed to load dashboard data';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
