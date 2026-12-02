import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized: Session required.' }, { status: 401 });
    }

    if (user.role === 'promoter') {
      return NextResponse.json({ error: 'Unauthorized: Promoters cannot add internal notes.' }, { status: 403 });
    }

    const { id } = await params;
    const body = await req.json();
    const { content, visibility } = body;

    if (!content || !content.trim()) {
      return NextResponse.json({ error: 'Note content cannot be empty.' }, { status: 400 });
    }

    const leadRes = await sql`SELECT id, owner_id, manager_id FROM leads WHERE id = ${id} LIMIT 1`;
    if (leadRes.length === 0) {
      return NextResponse.json({ error: 'Lead not found.' }, { status: 404 });
    }
    const lead = leadRes[0];

    const validVisibility = ['personal', 'global'];
    const finalVisibility = validVisibility.includes(visibility) ? visibility : 'personal';

    // Personal notes are restricted to Admin, Lead Creator (owner), or Assigned Lead Manager
    if (
      finalVisibility === 'personal' &&
      user.role !== 'admin' &&
      lead.owner_id !== user.id &&
      lead.manager_id !== user.id
    ) {
      return NextResponse.json(
        { error: 'Please grab/claim this lead before adding Personal Notes.' },
        { status: 403 }
      );
    }

    const insertRes = await sql`
      INSERT INTO record_notes (record_type, record_id, author_id, visibility, content)
      VALUES ('lead', ${id}, ${user.id}, ${finalVisibility}, ${content.trim()})
      RETURNING id, author_id, visibility, content, created_at
    `;

    const note = insertRes[0];

    // Audit log
    try {
      await sql`
        INSERT INTO audit_logs (record_type, record_id, actor_id, actor_name, action, metadata)
        VALUES ('lead', ${id}, ${user.id}, ${user.name}, 'note_added', ${JSON.stringify({
          visibility: finalVisibility,
          author_code: user.user_code,
        })})
      `;
    } catch (auditErr) {
      console.warn('Failed to write audit log for note:', auditErr);
    }

    return NextResponse.json({
      success: true,
      note: {
        ...note,
        author_name: user.name,
        author_code: user.user_code,
        author_role: user.role,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to add note' }, { status: 500 });
  }
}
