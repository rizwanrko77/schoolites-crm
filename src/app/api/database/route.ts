import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { VALID_PATCH_OUTREACH_STATUSES } from '@/lib/placeStatuses';
import { buildPlacesSearchCondition, pushParam, type SqlValue } from '@/lib/queryParams';

async function fetchActorMetrics(userId: string) {
  const metricsRes = await sql`
    SELECT
      COUNT(*) FILTER (WHERE b.status IN ('new', 'fresh', 'unassigned', 'assigned'))::int as unworked_count,
      COUNT(*) FILTER (WHERE b.status NOT IN ('fresh', 'unassigned', 'new', 'assigned', 'converted_to_lead'))::int as active_outreach_count,
      COUNT(*) FILTER (WHERE b.status = 'converted_to_lead')::int as converted_count,
      COUNT(*) FILTER (WHERE b.status = 'converted_to_lead' AND l.demo_status IN ('scheduled', 'rescheduled', 'followup_scheduled'))::int as demo_scheduled_count,
      COUNT(*)::int as total_assigned,
      COUNT(*) FILTER (WHERE b.status IN ('new', 'fresh', 'unassigned', 'assigned'))::int as new_count,
      COUNT(*) FILTER (WHERE b.status = 'interested')::int as interested_count,
      COUNT(*) FILTER (WHERE b.status IN ('contact_later', 'callback'))::int as contact_later_count,
      COUNT(*) FILTER (WHERE b.status = 'following_up')::int as following_up_count,
      COUNT(*) FILTER (WHERE b.status = 'rnr')::int as rnr_count,
      COUNT(*) FILTER (WHERE b.status = 'switched_off')::int as switched_off_count,
      COUNT(*) FILTER (WHERE b.status = 'has_own_erp')::int as has_own_erp_count,
      COUNT(*) FILTER (WHERE b.status = 'has_3rd_party_erp')::int as has_3rd_party_erp_count,
      COUNT(*) FILTER (WHERE b.status = 'not_interested')::int as not_interested_count,
      COUNT(*) FILTER (WHERE b.status = 'not_relevant')::int as not_relevant_count
    FROM db_businesses b
    LEFT JOIN leads l ON b.converted_lead_id = l.id
    WHERE b.assigned_to_user_id = ${userId};
  `;

  const m = (metricsRes && metricsRes[0]) || {};
  return {
    unworked_count: Number(m.unworked_count) || 0,
    active_outreach_count: Number(m.active_outreach_count) || 0,
    converted_count: Number(m.converted_count) || 0,
    total_assigned: Number(m.total_assigned) || 0,
    status_counts: {
      new: Number(m.new_count) || 0,
      interested: Number(m.interested_count) || 0,
      contact_later: Number(m.contact_later_count) || 0,
      following_up: Number(m.following_up_count) || 0,
      rnr: Number(m.rnr_count) || 0,
      switched_off: Number(m.switched_off_count) || 0,
      has_own_erp: Number(m.has_own_erp_count) || 0,
      has_3rd_party_erp: Number(m.has_3rd_party_erp_count) || 0,
      not_interested: Number(m.not_interested_count) || 0,
      not_relevant: Number(m.not_relevant_count) || 0,
      demo_scheduled: Number(m.demo_scheduled_count) || 0,
      converted_to_lead: Number(m.converted_count) || 0,
    },
  };
}

export async function GET(req: NextRequest) {
  try {
    const currentUser = await getSessionUser();
    if (!currentUser) {
      return NextResponse.json({ error: 'Unauthorized: Session required.' }, { status: 401 });
    }

    if (!currentUser.has_database_access && currentUser.role !== 'admin') {
      return NextResponse.json({
        error: 'Forbidden: You do not have Places Database Access enabled. Contact your administrator.',
      }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const tab = searchParams.get('tab') || 'assigned'; // 'all', 'new', or 'assigned'
    const status = searchParams.get('status') || 'all';
    const city = searchParams.get('city') || 'all';
    const sort = searchParams.get('sort') || 'callbacks_first';
    const search = searchParams.get('search')?.trim() || '';
    const parsedLimit = parseInt(searchParams.get('limit') || '50', 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 10), 200) : 50;
    const parsedOffset = parseInt(searchParams.get('offset') || '0', 10);
    const offset = Number.isFinite(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;

    // Fetch queue metrics, pending batch request, and cities concurrently
    const [metricsData, pendingReqRes, citiesRes] = await Promise.all([
      fetchActorMetrics(currentUser.id),
      sql`
        SELECT id, remaining_count, requested_count, preferred_city, status, created_at
        FROM db_pipeline_requests
        WHERE user_id = ${currentUser.id} AND status = 'pending'
        ORDER BY created_at DESC
        LIMIT 1;
      `,
      sql`
        SELECT DISTINCT city
        FROM db_businesses
        WHERE assigned_to_user_id = ${currentUser.id} AND city IS NOT NULL AND TRIM(city) != ''
        ORDER BY city ASC;
      `,
    ]);

    const params: SqlValue[] = [];
    const conditions: string[] = [`b.assigned_to_user_id = ${pushParam(params, currentUser.id)}::uuid`];

    if (tab === 'new') {
      conditions.push(`b.status IN ('new', 'fresh', 'unassigned', 'assigned')`);
    } else if (tab === 'assigned') {
      conditions.push(`b.status NOT IN ('new', 'fresh', 'unassigned', 'assigned')`);
      if (status !== 'all') {
        if (status === 'contact_later') {
          conditions.push(`b.status IN ('contact_later', 'callback')`);
        } else if (status === 'demo_scheduled') {
          conditions.push(`b.status = 'converted_to_lead' AND l.demo_status IN ('scheduled', 'rescheduled', 'followup_scheduled')`);
        } else {
          conditions.push(`b.status = ${pushParam(params, status)}`);
        }
      }
    } else {
      // tab === 'all'
      if (status !== 'all') {
        if (status === 'new') {
          conditions.push(`b.status IN ('new', 'fresh', 'unassigned', 'assigned')`);
        } else if (status === 'contact_later') {
          conditions.push(`b.status IN ('contact_later', 'callback')`);
        } else if (status === 'demo_scheduled') {
          conditions.push(`b.status = 'converted_to_lead' AND l.demo_status IN ('scheduled', 'rescheduled', 'followup_scheduled')`);
        } else {
          conditions.push(`b.status = ${pushParam(params, status)}`);
        }
      }
    }

    if (city !== 'all') {
      conditions.push(`LOWER(b.city) = ${pushParam(params, city.toLowerCase())}`);
    }

    if (search) {
      const searchCond = buildPlacesSearchCondition(
        search,
        [
          'b.name',
          'b.city',
          'b.area',
          'b.street_address',
          'b.formatted_address',
          'b.place_id',
          'b.notes',
          'b.search_keyword',
        ],
        ['b.primary_phone', 'b.alternative_phone'],
        params
      );
      if (searchCond) conditions.push(searchCond);
    }

    let orderBySql = `CASE WHEN b.callback_at IS NOT NULL AND b.callback_at >= NOW() THEN 0 ELSE 1 END, b.updated_at DESC`;
    switch (sort) {
      case 'updated_desc':
        orderBySql = `b.updated_at DESC NULLS LAST`;
        break;
      case 'updated_asc':
        orderBySql = `b.updated_at ASC NULLS FIRST`;
        break;
      case 'assigned_desc':
        orderBySql = `b.assigned_at DESC NULLS LAST, b.created_at DESC`;
        break;
      case 'assigned_asc':
        orderBySql = `b.assigned_at ASC NULLS LAST, b.created_at ASC`;
        break;
      case 'name_asc':
        orderBySql = `LOWER(b.name) ASC`;
        break;
      case 'callbacks_first':
      default:
        break;
    }

    const whereClause = conditions.join(' AND ');
    const countParams = [...params];

    const notesUserParam = pushParam(params, currentUser.id);
    const isAdminParam = pushParam(params, currentUser.role === 'admin');
    const limitParamSql = pushParam(params, limit);
    const offsetParamSql = pushParam(params, offset);

    const [countRes, records] = await Promise.all([
      sql.query(
        `
        SELECT COUNT(*)::int as total_matching
        FROM db_businesses b
        LEFT JOIN leads l ON b.converted_lead_id = l.id
        WHERE ${whereClause}
        `,
        countParams
      ),
      sql.query(
        `
        SELECT 
          b.id,
          b.place_id,
          b.name,
          b.primary_phone,
          b.alternative_phone,
          b.website,
          b.maps_url,
          b.rating,
          b.rating_count,
          b.primary_type,
          b.type_tags,
          b.formatted_address,
          b.street_address,
          b.area,
          b.city,
          b.state,
          b.postal_code,
          b.country,
          b.business_status,
          b.regular_opening_hours,
          b.search_keyword,
          b.search_city,
          b.search_area,
          b.status,
          b.assigned_to_user_id,
          b.assigned_at,
          b.last_contacted_at,
          b.callback_at,
          b.notes,
          b.converted_lead_id,
          b.created_at,
          b.updated_at,
          l.lead_code as converted_lead_code,
          l.status as converted_lead_status,
          l.demo_status as converted_demo_status,
          l.preferred_slot_date as converted_demo_date,
          l.preferred_slot_time as converted_demo_time,
          l.preferred_slot_mode as converted_demo_mode,
          l.demo_meet_url as converted_demo_meet_url,
          l.demo_completed_at as converted_demo_completed_at,
          l.demo_updated_at as converted_demo_updated_at,
          (
            SELECT COUNT(*)::int
            FROM record_notes rn
            WHERE rn.record_type = 'db_record'
              AND rn.record_id = b.id
              AND (${isAdminParam}::boolean = TRUE OR (rn.visibility = 'personal' AND rn.author_id = ${notesUserParam}::uuid))
          ) as notes_count
        FROM db_businesses b
        LEFT JOIN leads l ON b.converted_lead_id = l.id
        WHERE ${whereClause}
        ORDER BY ${orderBySql}
        LIMIT ${limitParamSql} OFFSET ${offsetParamSql}
        `,
        params
      ),
    ]);

    const totalMatching = Number(countRes[0]?.total_matching) || 0;

    return NextResponse.json({
      records,
      pagination: {
        total: totalMatching,
        offset,
        limit,
        hasMore: offset + records.length < totalMatching,
      },
      metrics: metricsData,
      pendingRequest: pendingReqRes[0] || null,
      cities: citiesRes.map((r: any) => r.city),
    });
  } catch (err: any) {
    console.error('Error in GET /api/database:', err);
    return NextResponse.json({ error: err.message || 'Failed to fetch assigned places' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const currentUser = await getSessionUser();
    if (!currentUser) {
      return NextResponse.json({ error: 'Unauthorized: Session required.' }, { status: 401 });
    }

    if (!currentUser.has_database_access && currentUser.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden: Places Database access disabled.' }, { status: 403 });
    }

    const body = await req.json();
    const { place_id, status, notes, callback_at } = body;

    if (!place_id) {
      return NextResponse.json({ error: 'place_id is required' }, { status: 400 });
    }

    const validStatuses: readonly string[] = VALID_PATCH_OUTREACH_STATUSES;

    if (status && status === 'converted_to_lead') {
      return NextResponse.json(
        { error: 'Direct status change to "converted_to_lead" is not permitted. Please use the "Convert to Lead" button to qualify and create a CRM lead.' },
        { status: 400 }
      );
    }

    if (status && !validStatuses.includes(status)) {
      return NextResponse.json({ error: 'Invalid outreach status' }, { status: 400 });
    }

    const existing = await sql`
      SELECT id, place_id, name, status, notes, callback_at, assigned_to_user_id, converted_lead_id 
      FROM db_businesses 
      WHERE (id::text = ${place_id} OR place_id = ${place_id})
      LIMIT 1;
    `;

    if (existing.length === 0) {
      return NextResponse.json({ error: 'Place record not found' }, { status: 404 });
    }

    const place = existing[0];
    if (place.assigned_to_user_id !== currentUser.id && currentUser.role !== 'admin') {
      return NextResponse.json({ error: 'You are not assigned to this record' }, { status: 403 });
    }

    if ((place.status === 'converted_to_lead' || place.converted_lead_id) && status && status !== place.status && currentUser.role !== 'admin') {
      return NextResponse.json(
        { error: 'This school has already been converted to a CRM Lead. Its outreach status cannot be reverted.' },
        { status: 400 }
      );
    }

    const oldStatus = place.status;
    const newStatus = (place.status === 'converted_to_lead' && currentUser.role !== 'admin') ? 'converted_to_lead' : (status || oldStatus);
    const trimmedIncomingNote = typeof notes === 'string' ? notes.trim() : '';
    const updatedNotes = trimmedIncomingNote ? trimmedIncomingNote : place.notes;

    let callbackTimestamp: string | null = place.callback_at || null;
    if (callback_at !== undefined) {
      if (callback_at && typeof callback_at === 'string' && callback_at.trim()) {
        const d = new Date(callback_at);
        callbackTimestamp = !isNaN(d.getTime()) ? d.toISOString() : null;
      } else {
        callbackTimestamp = null;
      }
    }

    await sql`
      UPDATE db_businesses
      SET
        status = ${newStatus},
        notes = ${updatedNotes},
        callback_at = ${callbackTimestamp},
        last_contacted_at = NOW(),
        updated_at = NOW()
      WHERE id = ${place.id};
    `;

    // Append to Personal Notes (record_notes) whenever a non-empty note is submitted
    if (trimmedIncomingNote) {
      await sql`
        INSERT INTO record_notes (record_type, record_id, author_id, visibility, content, status_context)
        VALUES ('db_record', ${place.id}, ${currentUser.id}, 'personal', ${trimmedIncomingNote}, ${status ? newStatus : null});
      `;
    }

    // Record audit trail
    await sql`
      INSERT INTO db_place_history (
        place_id,
        business_id,
        actor_id,
        action,
        old_status,
        new_status,
        notes,
        metadata
      ) VALUES (
        ${place.place_id},
        ${place.id},
        ${currentUser.id},
        ${newStatus !== oldStatus ? 'status_changed' : 'note_added'},
        ${oldStatus},
        ${newStatus},
        ${trimmedIncomingNote || `Status changed from ${oldStatus} to ${newStatus}`},
        ${JSON.stringify({ callback_at: callbackTimestamp, actor_name: currentUser.name })}
      );
    `;

    const isAdmin = currentUser.role === 'admin';
    const [enrichedRes, metricsData] = await Promise.all([
      sql`
        SELECT
          b.*,
          l.lead_code as converted_lead_code,
          l.status as converted_lead_status,
          l.demo_status as converted_demo_status,
          l.preferred_slot_date as converted_demo_date,
          l.preferred_slot_time as converted_demo_time,
          l.preferred_slot_mode as converted_demo_mode,
          l.demo_meet_url as converted_demo_meet_url,
          l.demo_completed_at as converted_demo_completed_at,
          l.demo_updated_at as converted_demo_updated_at,
          (
            SELECT COUNT(*)::int
            FROM record_notes rn
            WHERE rn.record_type = 'db_record'
              AND rn.record_id = b.id
              AND (${isAdmin} = TRUE OR (rn.visibility = 'personal' AND rn.author_id = ${currentUser.id}))
          ) as notes_count
        FROM db_businesses b
        LEFT JOIN leads l ON b.converted_lead_id = l.id
        WHERE b.id = ${place.id}
        LIMIT 1;
      `,
      fetchActorMetrics(place.assigned_to_user_id || currentUser.id),
    ]);

    return NextResponse.json({
      success: true,
      place: enrichedRes[0],
      metrics: metricsData,
      message: 'Outreach update saved successfully',
    });
  } catch (err: any) {
    console.error('Error in PATCH /api/database:', err);
    return NextResponse.json({ error: err.message || 'Failed to update outreach record' }, { status: 500 });
  }
}
