import path from 'path';
import dotenv from 'dotenv';
import { pool } from '../lib/db';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

/**
 * Migration for replacing "Preferred Connect Slot" with the unified "Demo Slot" & Demo Status lifecycle.
 *
 * Modes:
 *   Default (additive, zero-downtime safe for live app):
 *     - Adds demo_status, demo_meet_url, demo_status_reason, demo_updated_at, demo_updated_by to leads
 *     - Expands leads_preferred_slot_mode_check to include 'In-Person Visit'
 *     - Keeps 'demo_scheduled' and 'demo_completed' in leads_status_check temporarily for zero-downtime live compat
 *     - Backfills demo_status for existing leads
 *     - Updates form_field_configs labels & adds demo_meet_url
 *
 *   --finalize (run ONLY after new app code is live on production):
 *     - Maps legacy leads.status = 'demo_scheduled' -> 'assigned' (or 'unassigned' if manager_id IS NULL)
 *     - Maps legacy leads.status = 'demo_completed' -> 'in_discussion'
 *     - Tightens leads_status_check to the 9 commercial pipeline statuses
 */
async function main() {
  const finalize = process.argv.includes('--finalize');
  const client = await pool.connect();

  try {
    console.log(finalize ? '🔒 Running FINALIZE Demo Slot migration...' : '🚀 Running ADDITIVE Demo Slot migration (live-safe)...');

    if (!finalize) {
      // 1. Add demo columns to leads
      await client.query(`
        ALTER TABLE leads ADD COLUMN IF NOT EXISTS demo_status VARCHAR(50) NOT NULL DEFAULT 'not_scheduled';
        ALTER TABLE leads ADD COLUMN IF NOT EXISTS demo_meet_url TEXT;
        ALTER TABLE leads ADD COLUMN IF NOT EXISTS demo_status_reason TEXT;
        ALTER TABLE leads ADD COLUMN IF NOT EXISTS demo_updated_at TIMESTAMP WITH TIME ZONE;
        ALTER TABLE leads ADD COLUMN IF NOT EXISTS demo_updated_by UUID REFERENCES users(id);
      `);
      console.log('✓ Added demo_status, demo_meet_url, demo_status_reason, demo_updated_at, demo_updated_by columns.');

      // 2. Add demo_completed_at & demo_status CHECK constraint (with followup_scheduled)
      await client.query(`
        ALTER TABLE leads ADD COLUMN IF NOT EXISTS demo_completed_at TIMESTAMP WITH TIME ZONE;
      `);
      await client.query(`ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_demo_status_check;`);
      await client.query(`
        ALTER TABLE leads ADD CONSTRAINT leads_demo_status_check CHECK (
          demo_status IN ('not_scheduled', 'scheduled', 'rescheduled', 'followup_scheduled', 'completed', 'cancelled')
        );
      `);
      await client.query(`
        UPDATE leads l
        SET demo_completed_at = sub.completed_at
        FROM (
          SELECT DISTINCT ON (record_id) record_id, created_at AS completed_at
          FROM audit_logs
          WHERE record_type = 'lead' AND action = 'demo_completed'
          ORDER BY record_id, created_at DESC
        ) sub
        WHERE l.id = sub.record_id AND l.demo_completed_at IS NULL;
      `);
      await client.query(`
        UPDATE leads
        SET demo_completed_at = COALESCE(demo_updated_at, updated_at, created_at)
        WHERE demo_status = 'completed' AND demo_completed_at IS NULL;
      `);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_leads_demo_status ON leads(demo_status);`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_leads_preferred_slot_date ON leads(preferred_slot_date);`);
      console.log('✓ Added leads_demo_status_check constraint and indexes.');

      // 3. Expand preferred_slot_mode CHECK constraint while keeping legacy values
      await client.query(`ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_preferred_slot_mode_check;`);
      await client.query(`
        ALTER TABLE leads ADD CONSTRAINT leads_preferred_slot_mode_check CHECK (
          preferred_slot_mode IN ('Virtual Meet', 'Phone/WhatsApp Call', 'In-Person Visit', 'Unsure', 'Call', 'Meeting', 'Other')
        );
      `);
      console.log('✓ Updated leads_preferred_slot_mode_check constraint.');

      // 4. Backfill demo_status on existing rows where still 'not_scheduled'
      const completedRes = await client.query(`
        UPDATE leads
        SET demo_status = 'completed', demo_updated_at = COALESCE(demo_updated_at, updated_at, NOW())
        WHERE demo_status = 'not_scheduled' AND status = 'demo_completed'
        RETURNING lead_code;
      `);
      const scheduledRes = await client.query(`
        UPDATE leads
        SET demo_status = 'scheduled', demo_updated_at = COALESCE(demo_updated_at, updated_at, NOW())
        WHERE demo_status = 'not_scheduled' AND (status = 'demo_scheduled' OR preferred_slot_date IS NOT NULL)
        RETURNING lead_code;
      `);
      console.log(`✓ Backfilled demo_status: ${completedRes.rowCount} completed, ${scheduledRes.rowCount} scheduled.`);

      // 5. Update form_field_configs for Demo Slot
      await client.query(`
        UPDATE form_field_configs
        SET label = 'Demo Slot Date'
        WHERE form_type = 'lead' AND field_key = 'preferred_slot_date';
      `);
      await client.query(`
        UPDATE form_field_configs
        SET label = 'Demo Slot Time'
        WHERE form_type = 'lead' AND field_key = 'preferred_slot_time';
      `);
      await client.query(`
        UPDATE form_field_configs
        SET label = 'Demo Mode',
            options = '["Virtual Meet", "Phone/WhatsApp Call", "In-Person Visit", "Unsure"]'::jsonb
        WHERE form_type = 'lead' AND field_key = 'preferred_slot_mode';
      `);
      await client.query(`
        UPDATE form_field_configs SET display_order = 25 WHERE form_type = 'lead' AND field_key = 'expected_start_date';
        UPDATE form_field_configs SET display_order = 26 WHERE form_type = 'lead' AND field_key = 'additional_details';
      `);
      await client.query(`
        INSERT INTO form_field_configs (form_type, field_key, label, category, field_type, options, is_visible, is_required, display_order)
        VALUES ('lead', 'demo_meet_url', 'Demo Meeting URL', 'pipeline', 'text', '[]'::jsonb, TRUE, FALSE, 24)
        ON CONFLICT (form_type, field_key) DO UPDATE
        SET label = EXCLUDED.label, category = EXCLUDED.category, field_type = EXCLUDED.field_type, display_order = EXCLUDED.display_order;
      `);
      console.log('✓ Updated form_field_configs for Demo Slot & Demo Meeting URL.');
    } else {
      // FINALIZE STEP (Run only after production app no longer emits demo_scheduled/demo_completed in leads.status)
      await client.query('BEGIN');
      const migSched = await client.query(`
        UPDATE leads
        SET
          demo_status = CASE WHEN demo_status = 'not_scheduled' THEN 'scheduled' ELSE demo_status END,
          status = CASE WHEN manager_id IS NULL THEN 'unassigned' ELSE 'assigned' END,
          updated_at = NOW()
        WHERE status = 'demo_scheduled'
        RETURNING lead_code;
      `);
      const migComp = await client.query(`
        UPDATE leads
        SET
          demo_status = 'completed',
          status = CASE WHEN manager_id IS NULL THEN 'unassigned' ELSE 'in_discussion' END,
          updated_at = NOW()
        WHERE status = 'demo_completed'
        RETURNING lead_code;
      `);
      await client.query(`ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_status_check;`);
      await client.query(`
        ALTER TABLE leads ADD CONSTRAINT leads_status_check CHECK (
          status IN (
            'unassigned', 'assigned', 'in_discussion', 'following_up',
            'proposal_sent', 'onboarding_initiated', 'onboarding_completed', 'won', 'lost'
          )
        );
      `);
      await client.query('COMMIT');
      console.log(`✓ Finalized: migrated ${migSched.rowCount} demo_scheduled and ${migComp.rowCount} demo_completed leads.`);
      console.log('✓ Tightened leads_status_check to 9 pipeline statuses.');
    }
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch {}
    console.error('❌ Migration failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main();
