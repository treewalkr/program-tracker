-- Teams phase 4b (docs/teams-plan.md): who put a program live, and a history of member changes.
-- Expand only: one nullable column and a new table. The previous API never reads either.
ALTER TABLE "programs" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_approved_by_trainers_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- One row per change to a team (made, renamed, closed; a member added, removed, re-roled, made
-- team-only or not). The member's email and name are copied so a row still reads after the
-- person is deleted.
CREATE TABLE "team_member_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_trainer_id" uuid NOT NULL,
	"member_trainer_id" uuid,
	"member_email" text,
	"member_name" text,
	"action" text NOT NULL,
	"from_value" text,
	"to_value" text,
	"actor_trainer_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "team_member_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "team_member_events" ADD CONSTRAINT "team_member_events_workspace_trainer_id_trainers_id_fk" FOREIGN KEY ("workspace_trainer_id") REFERENCES "public"."trainers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_member_events" ADD CONSTRAINT "team_member_events_member_trainer_id_trainers_id_fk" FOREIGN KEY ("member_trainer_id") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_member_events" ADD CONSTRAINT "team_member_events_actor_trainer_id_trainers_id_fk" FOREIGN KEY ("actor_trainer_id") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "team_member_events_workspace_idx" ON "team_member_events" ("workspace_trainer_id","created_at");
