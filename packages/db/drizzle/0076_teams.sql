-- Teams of trainers (docs/teams-plan.md, phase 4a). A team is an account with `team_name` set;
-- members are `team_members` rows; a session remembers which account it works in.
-- Expand only: every column is nullable or defaulted and the table is new. The previous API never
-- reads them, so a session with a workspace set reads as the person's own account there.
ALTER TABLE "trainers" ADD COLUMN "team_name" text;--> statement-breakpoint
ALTER TABLE "trainers" ADD COLUMN "member_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN "workspace_trainer_id" uuid;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_workspace_trainer_id_trainers_id_fk" FOREIGN KEY ("workspace_trainer_id") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_logs" ADD COLUMN "entered_by" uuid;--> statement-breakpoint
ALTER TABLE "session_logs" ADD CONSTRAINT "session_logs_entered_by_trainers_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_items" ADD COLUMN "workspace_trainer_id" uuid;--> statement-breakpoint
ALTER TABLE "feedback_items" ADD CONSTRAINT "feedback_items_workspace_trainer_id_trainers_id_fk" FOREIGN KEY ("workspace_trainer_id") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- One row per person per team: the composite primary key (the lint refuses UNIQUE, even here).
CREATE TABLE "team_members" (
	"workspace_trainer_id" uuid NOT NULL,
	"member_trainer_id" uuid NOT NULL,
	"role" text DEFAULT 'coach' NOT NULL,
	"added_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_members_workspace_trainer_id_member_trainer_id_pk" PRIMARY KEY("workspace_trainer_id","member_trainer_id")
);
--> statement-breakpoint
ALTER TABLE "team_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_workspace_trainer_id_trainers_id_fk" FOREIGN KEY ("workspace_trainer_id") REFERENCES "public"."trainers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_member_trainer_id_trainers_id_fk" FOREIGN KEY ("member_trainer_id") REFERENCES "public"."trainers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_added_by_trainers_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "team_members_member_idx" ON "team_members" ("member_trainer_id");
