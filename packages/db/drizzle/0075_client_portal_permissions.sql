-- Per-client portal permissions (log, nextWeek, history): a partial jsonb merged over the
-- defaults; null = every permission on, today's portal (every row today, no backfill).
-- Expand only: a nullable column the previous API never reads or writes, so it keeps working.
ALTER TABLE "clients" ADD COLUMN "portal_permissions" jsonb;
