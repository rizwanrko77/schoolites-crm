import dotenv from 'dotenv';
import { Pool } from '@neondatabase/serverless';

dotenv.config({ path: '.env.local' });

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('❌ Missing DATABASE_URL in .env.local');
  process.exit(1);
}

/**
 * Live-safe additive migration:
 * 1. Adds nullable `status_context` column to `record_notes` for Places DB notes status badges.
 * 2. Backfills existing single-string `db_businesses.notes` into `record_notes` (visibility='personal',
 *    record_type='db_record') where no `record_notes` row exists yet, preserving historical notes.
 */
async function run() {
  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    console.log('🚀 Running additive Places Personal Notes migration...');
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE record_notes
      ADD COLUMN IF NOT EXISTS status_context VARCHAR(50);
    `);

    const backfill = await client.query(`
      INSERT INTO record_notes (record_type, record_id, author_id, visibility, content, status_context, created_at)
      SELECT
        'db_record',
        b.id,
        COALESCE(b.assigned_to_user_id, b.assigned_by, (SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1)),
        'personal',
        TRIM(b.notes),
        NULLIF(b.status, ''),
        COALESCE(b.last_contacted_at, b.updated_at, b.created_at, NOW())
      FROM db_businesses b
      WHERE b.notes IS NOT NULL
        AND TRIM(b.notes) != ''
        AND COALESCE(b.assigned_to_user_id, b.assigned_by, (SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1)) IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM record_notes rn
          WHERE rn.record_type = 'db_record' AND rn.record_id = b.id
        );
    `);

    await client.query('COMMIT');
    console.log(`✓ Added record_notes.status_context column.`);
    console.log(`✓ Backfilled ${backfill.rowCount || 0} existing db_businesses notes into Personal Notes.`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('❌ Migration failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

run();
