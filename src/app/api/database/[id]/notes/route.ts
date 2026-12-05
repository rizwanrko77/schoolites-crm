import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';

async function verifyPlaceNotesAccess(placeIdOrUuid: string, currentUser: NonNullable<Awaited<ReturnType<typeof getSessionUser>>>) {
  if (!currentUser.has_database_access && currentUser.role !== 'admin') {
    return {
      error: NextResponse.json({ error: 'Forbidden: Places Database access disabled.' }, { status: 403 }),
    };
  }

  const existing = await sql`
    SELECT id, place_id, name, status, assigned_to_user_id
    FROM db_businesses
    WHERE id::text = ${placeIdOrUuid} OR place_id = ${placeIdOrUuid}
    LIMIT 1;
  `;

  if (existing.length === 0) {
    return {
      error: NextResponse.json({ error: 'Place record not found.' }, { status: 404 }),
    };
  }

  const place = existing[0];
  if (place.assigned_to_user_id !== currentUser.id && currentUser.role !== 'admin') {
    return {
      error: NextResponse.json(
        { error: 'Personal notes on this prospect are restricted to its assigned owner and Admin.' },
        { status: 403 }
      ),
    };
  }

  return { place };
}

/**
 * GET /api/database/[id]/notes
 * Returns personal notes for a Places DB prospect in reverse chronological order (newest on top).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getSessionUser();
    if (!currentUser) {
      return NextResponse.json({ error: 'Unauthorized: Session required.' }, { status: 401 });
    }

    const { id } = await params;
    const access = await verifyPlaceNotesAccess(id, currentUser);
    if ('error' in access) return access.error;
    const { place } = access;

    const isAdmin = currentUser.role === 'admin';
    const notes = isAdmin
      ? await sql`
          SELECT n.id, n.author_id, n.visibility, n.content, n.status_context, n.created_at,
                 u.name as author_name, u.user_code as author_code, u.role as author_role
          FROM record_notes n
          JOIN users u ON n.author_id = u.id
          WHERE n.record_type = 'db_record' AND n.record_id = ${place.id}
          ORDER BY n.created_at DESC;
        `
      : await sql`
          SELECT n.id, n.author_id, n.visibility, n.content, n.status_context, n.created_at,
                 u.name as author_name, u.user_code as author_code, u.role as author_role
          FROM record_notes n
          JOIN users u ON n.author_id = u.id
          WHERE n.record_type = 'db_record'
            AND n.record_id = ${place.id}
            AND n.visibility = 'personal'
            AND n.author_id = ${currentUser.id}
          ORDER BY n.created_at DESC;
        `;

    return NextResponse.json({ notes });
  } catch (err: any) {
    console.error('Error in GET /api/database/[id]/notes:', err);
    return NextResponse.json({ error: err.message || 'Failed to load personal notes' }, { status: 500 });
  }
}

/**
 * POST /api/database/[id]/notes
 * Appends a personal note to `record_notes` (latest on top), updates `db_businesses.notes` preview,
 * and logs an entry in `db_place_history`.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getSessionUser();
    if (!currentUser) {
      return NextResponse.json({ error: 'Unauthorized: Session required.' }, { status: 401 });
    }

    const { id } = await params;
    const access = await verifyPlaceNotesAccess(id, currentUser);
    if ('error' in access) return access.error;
    const { place } = access;

    const body = await req.json();
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content) {
      return NextResponse.json({ error: 'Note content cannot be empty.' }, { status: 400 });
    }

    const statusContext =
      typeof body.status_context === 'string' && body.status_context.trim()
        ? body.status_context.trim()
        : null;

    const inserted = await sql`
      INSERT INTO record_notes (record_type, record_id, author_id, visibility, content, status_context)
      VALUES ('db_record', ${place.id}, ${currentUser.id}, 'personal', ${content}, ${statusContext})
      RETURNING id, author_id, visibility, content, status_context, created_at;
    `;

    const isAssignedOwner = place.assigned_to_user_id === currentUser.id;
    const isRepNote = currentUser.role !== 'admin' || isAssignedOwner;
    await sql`
      UPDATE db_businesses
      SET
        notes = ${content},
        last_contacted_at = CASE WHEN ${isRepNote} = TRUE THEN NOW() ELSE last_contacted_at END,
        updated_at = NOW()
      WHERE id = ${place.id};
    `;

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
        'note_added',
        ${place.status},
        ${place.status},
        ${content},
        ${JSON.stringify({ actor_name: currentUser.name, status_context: statusContext })}
      );
    `;

    const isAdmin = currentUser.role === 'admin';
    const countRes = await sql`
      SELECT COUNT(*)::int as cnt
      FROM record_notes
      WHERE record_type = 'db_record'
        AND record_id = ${place.id}
        AND (${isAdmin} = TRUE OR (visibility = 'personal' AND author_id = ${currentUser.id}));
    `;

    return NextResponse.json({
      success: true,
      note: {
        ...inserted[0],
        author_name: currentUser.name,
        author_code: currentUser.user_code,
        author_role: currentUser.role,
      },
      notes_count: Number(countRes[0]?.cnt) || 1,
    });
  } catch (err: any) {
    console.error('Error in POST /api/database/[id]/notes:', err);
    return NextResponse.json({ error: err.message || 'Failed to add personal note' }, { status: 500 });
  }
}
