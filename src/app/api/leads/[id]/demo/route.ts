import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { VALID_DEMO_MODES, resolveEffectiveDemoStatus } from '@/lib/leadStatuses';
import { formatSlotDate, formatSlotTime, sanitizeHttpUrl } from '@/lib/slotFormat';

type DemoAction = 'complete' | 'reschedule' | 'cancel';

/**
 * Dedicated endpoint for Demo Slot lifecycle actions (Mark Completed, Reschedule, Cancel).
 * Direct slot date/time edits are blocked from general profile PATCH so every demo update
 * captures actor authorization, structured reason, and immutable audit history.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized: Session required.' }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json();
    const action = (body.action || '') as DemoAction;

    if (!['complete', 'reschedule', 'cancel'].includes(action)) {
      return NextResponse.json({ error: 'Invalid demo action.' }, { status: 400 });
    }

    const existingRes = await sql`SELECT * FROM leads WHERE id = ${id} LIMIT 1`;
    if (existingRes.length === 0) {
      return NextResponse.json({ error: 'Lead not found.' }, { status: 404 });
    }
    const existing = existingRes[0];

    const isAdmin = user.role === 'admin';
    const isOwner = existing.owner_id === user.id;
    const isManager = existing.manager_id === user.id;

    if ((existing.status === 'won' || existing.status === 'lost') && !isAdmin) {
      return NextResponse.json(
        { error: 'Deal is finalized (Won/Lost). Only an Administrator can modify demo status.' },
        { status: 403 }
      );
    }

    if (!isAdmin && !isOwner && !isManager) {
      return NextResponse.json(
        { error: 'Only the Lead Creator, Assigned BR Manager, or Administrator can manage this demo.' },
        { status: 403 }
      );
    }

    const currentDemoStatus = resolveEffectiveDemoStatus(
      existing.demo_status,
      existing.status,
      Boolean(existing.preferred_slot_date)
    );

    // 1. MARK DEMO COMPLETED (Admin or Assigned BR Manager only)
    if (action === 'complete') {
      if (!isAdmin && !isManager) {
        return NextResponse.json(
          { error: 'Only the assigned Business Relations Manager or an Administrator can mark a demo as Completed.' },
          { status: 403 }
        );
      }

      const wasFollowup = currentDemoStatus === 'followup_scheduled';
      const reason = body.reason ? String(body.reason).trim() : null;
      const shouldAdvanceStage =
        Boolean(existing.manager_id) &&
        (existing.status === 'assigned' || existing.status === 'demo_scheduled');
      const nextLeadStatus = shouldAdvanceStage ? 'in_discussion' : existing.status;

      const updated = await sql`
        UPDATE leads
        SET
          demo_status = 'completed',
          demo_status_reason = ${reason || null},
          demo_completed_at = NOW(),
          demo_updated_at = NOW(),
          demo_updated_by = ${user.id},
          status = ${nextLeadStatus},
          updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;

      const completedAt = updated[0]?.demo_completed_at || new Date().toISOString();

      try {
        await sql`
          INSERT INTO audit_logs (record_type, record_id, actor_id, actor_name, action, metadata)
          VALUES ('lead', ${id}, ${user.id}, ${user.name}, 'demo_completed', ${JSON.stringify({
            lead_code: existing.lead_code,
            from_demo_status: currentDemoStatus,
            to_demo_status: 'completed',
            is_followup: wasFollowup,
            completed_at: completedAt,
            notes: reason,
            slot_date: existing.preferred_slot_date,
            slot_time: existing.preferred_slot_time,
            slot_mode: existing.preferred_slot_mode,
          })})
        `;

        if (shouldAdvanceStage && existing.status !== nextLeadStatus) {
          await sql`
            INSERT INTO audit_logs (record_type, record_id, actor_id, actor_name, action, metadata)
            VALUES ('lead', ${id}, ${user.id}, ${user.name}, 'lead_status_changed', ${JSON.stringify({
              from: existing.status,
              to: nextLeadStatus,
              lead_code: existing.lead_code,
              trigger: 'demo_completed',
            })})
          `;
        }
      } catch (auditErr) {
        console.warn('Failed to write demo_completed audit log:', auditErr);
      }

      if (reason) {
        try {
          const prefix = wasFollowup ? '✅ Follow-up Demo Completed' : '✅ Demo Completed';
          const remark = `[${prefix}] ${reason}`;
          await sql`
            INSERT INTO record_notes (record_type, record_id, author_id, visibility, content)
            VALUES ('lead', ${id}, ${user.id}, 'global', ${remark})
          `;
        } catch (noteErr) {
          console.warn('Failed to mirror demo_completed note to global remarks:', noteErr);
        }
      }

      return NextResponse.json({ success: true, lead: updated[0] });
    }

    // 2. RESCHEDULE DEMO (Allowed from any demo_status, including completed/cancelled)
    if (action === 'reschedule') {
      const nextDate = body.date ? String(body.date).trim() : '';
      const nextTime = body.time ? String(body.time).trim() : '';
      const rawMode = body.mode ? String(body.mode).trim() : existing.preferred_slot_mode || 'Virtual Meet';
      const reason = body.reason ? String(body.reason).trim() : '';

      if (!nextDate || !nextTime) {
        return NextResponse.json({ error: 'New Demo Date and Demo Time are required to reschedule.' }, { status: 400 });
      }
      if (!reason) {
        return NextResponse.json({ error: 'Please provide a reason for rescheduling the demo.' }, { status: 400 });
      }

      const validModeList: readonly string[] = VALID_DEMO_MODES;
      const nextMode = validModeList.includes(rawMode) ? rawMode : existing.preferred_slot_mode || 'Virtual Meet';
      const rawMeetUrl =
        nextMode === 'Virtual Meet'
          ? body.meet_url !== undefined
            ? (String(body.meet_url).trim() || null)
            : existing.demo_meet_url || null
          : null;
      const nextMeetUrl = rawMeetUrl ? sanitizeHttpUrl(rawMeetUrl) : null;
      if (nextMode === 'Virtual Meet' && body.meet_url !== undefined && rawMeetUrl && !nextMeetUrl) {
        return NextResponse.json(
          { error: 'Demo Meeting URL must be a valid link starting with http:// or https://.' },
          { status: 400 }
        );
      }

      // Respect Admin config if demo_meet_url is marked mandatory for Virtual Meet
      if (nextMode === 'Virtual Meet' && !nextMeetUrl) {
        try {
          const urlCfg = await sql`
            SELECT is_visible, is_required FROM form_field_configs
            WHERE form_type = 'lead' AND field_key = 'demo_meet_url'
            LIMIT 1
          `;
          if (urlCfg.length > 0 && urlCfg[0].is_visible && urlCfg[0].is_required) {
            return NextResponse.json({ error: 'Demo Meeting URL is required for Virtual Meet demos.' }, { status: 400 });
          }
        } catch {}
      }

      const nextLeadStatus =
        existing.status === 'demo_scheduled'
          ? (existing.manager_id ? 'assigned' : 'unassigned')
          : existing.status;

      // Distinguish Follow-up Demo (scheduled after at least one completed demo) from normal Reschedule
      const hasPriorCompletion =
        Boolean(existing.demo_completed_at) ||
        currentDemoStatus === 'completed' ||
        existing.status === 'demo_completed';
      const nextDemoStatus = hasPriorCompletion ? 'followup_scheduled' : 'rescheduled';
      const isInitialFollowupSchedule =
        hasPriorCompletion && currentDemoStatus !== 'followup_scheduled';
      const auditAction = isInitialFollowupSchedule ? 'demo_followup_scheduled' : 'demo_rescheduled';

      const updated = await sql`
        UPDATE leads
        SET
          preferred_slot_date = ${nextDate},
          preferred_slot_time = ${nextTime},
          preferred_slot_mode = ${nextMode},
          demo_meet_url = ${nextMeetUrl},
          demo_status = ${nextDemoStatus},
          demo_status_reason = ${reason},
          demo_updated_at = NOW(),
          demo_updated_by = ${user.id},
          status = ${nextLeadStatus},
          updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;

      try {
        await sql`
          INSERT INTO audit_logs (record_type, record_id, actor_id, actor_name, action, metadata)
          VALUES ('lead', ${id}, ${user.id}, ${user.name}, ${auditAction}, ${JSON.stringify({
            lead_code: existing.lead_code,
            from_demo_status: currentDemoStatus,
            to_demo_status: nextDemoStatus,
            is_followup: hasPriorCompletion,
            prior_completed_at: existing.demo_completed_at || null,
            reason,
            from: {
              date: existing.preferred_slot_date,
              time: existing.preferred_slot_time,
              mode: existing.preferred_slot_mode,
              meet_url: existing.demo_meet_url,
            },
            to: {
              date: nextDate,
              time: nextTime,
              mode: nextMode,
              meet_url: nextMeetUrl,
            },
          })})
        `;
      } catch (auditErr) {
        console.warn(`Failed to write ${auditAction} audit log:`, auditErr);
      }

      try {
        const slotSummary = [formatSlotDate(nextDate), formatSlotTime(nextTime)].filter(Boolean).join(' at ');
        const remarkTag = isInitialFollowupSchedule
          ? '🔁 Follow-up Demo Scheduled'
          : hasPriorCompletion
          ? '🔄 Follow-up Demo Rescheduled'
          : '🔄 Demo Rescheduled';
        const remark = `[${remarkTag} ➔ ${slotSummary} (${nextMode})] Reason: ${reason}`;
        await sql`
          INSERT INTO record_notes (record_type, record_id, author_id, visibility, content)
          VALUES ('lead', ${id}, ${user.id}, 'global', ${remark})
        `;
      } catch (noteErr) {
        console.warn('Failed to mirror demo reschedule reason to global remarks:', noteErr);
      }

      return NextResponse.json({ success: true, lead: updated[0] });
    }

    // 3. CANCEL DEMO (Does not mark deal as lost)
    if (currentDemoStatus === 'cancelled') {
      return NextResponse.json({ error: 'This demo is already cancelled.' }, { status: 400 });
    }
    if (currentDemoStatus === 'completed') {
      return NextResponse.json({ error: 'A completed demo cannot be cancelled. Use Reschedule if another demo is needed.' }, { status: 400 });
    }

    const cancelReason = body.reason ? String(body.reason).trim() : '';
    if (!cancelReason) {
      return NextResponse.json({ error: 'Please provide a reason for cancelling the demo.' }, { status: 400 });
    }

    const cancelLeadStatus =
      existing.status === 'demo_scheduled'
        ? (existing.manager_id ? 'assigned' : 'unassigned')
        : existing.status;

    const updated = await sql`
      UPDATE leads
      SET
        demo_status = 'cancelled',
        demo_status_reason = ${cancelReason},
        demo_updated_at = NOW(),
        demo_updated_by = ${user.id},
        status = ${cancelLeadStatus},
        updated_at = NOW()
      WHERE id = ${id}
      RETURNING *
    `;

    const isFollowupCancel = currentDemoStatus === 'followup_scheduled';

    try {
      await sql`
        INSERT INTO audit_logs (record_type, record_id, actor_id, actor_name, action, metadata)
        VALUES ('lead', ${id}, ${user.id}, ${user.name}, 'demo_cancelled', ${JSON.stringify({
          lead_code: existing.lead_code,
          from_demo_status: currentDemoStatus,
          to_demo_status: 'cancelled',
          is_followup: isFollowupCancel,
          reason: cancelReason,
          cancelled_slot: {
            date: existing.preferred_slot_date,
            time: existing.preferred_slot_time,
            mode: existing.preferred_slot_mode,
          },
        })})
      `;
    } catch (auditErr) {
      console.warn('Failed to write demo_cancelled audit log:', auditErr);
    }

    try {
      const cancelTag = isFollowupCancel ? '❌ Follow-up Demo Cancelled' : '❌ Demo Cancelled';
      const remark = `[${cancelTag}] Reason: ${cancelReason}`;
      await sql`
        INSERT INTO record_notes (record_type, record_id, author_id, visibility, content)
        VALUES ('lead', ${id}, ${user.id}, 'global', ${remark})
      `;
    } catch (noteErr) {
      console.warn('Failed to mirror demo_cancelled reason to global remarks:', noteErr);
    }

    return NextResponse.json({ success: true, lead: updated[0] });
  } catch (err: any) {
    console.error('Error in POST /api/leads/[id]/demo:', err);
    return NextResponse.json({ error: err.message || 'Failed to update demo status' }, { status: 500 });
  }
}
