-- Platform roles: admin or support; null = an ordinary trainer (every row today, no backfill).
-- Expand only: a nullable column the previous API never reads or writes, so it keeps working.
ALTER TABLE "trainers" ADD COLUMN "platform_role" text;
