-- Teams phase 4c (docs/teams-plan.md): an owner's invite waits for the person to accept it.
-- Expand only: one nullable column. Every existing row (the admin's adds) is null = a member, as
-- before. The previous API never reads it, so on a rollback an invite still waiting would count as
-- a member (the owner asked for them; a platform account's invite stays dead under the 4a rule).
ALTER TABLE "team_members" ADD COLUMN "invited_at" timestamp with time zone;
