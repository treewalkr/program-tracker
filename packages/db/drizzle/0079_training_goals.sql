-- Training goals (docs/assessment-plan.md, R1): each program can carry one goal, a preset or the
-- trainer's own, and a block draft carries the goal its program will take.
-- Expand only: a new table and three nullable columns, no backfill. The previous API never reads or
-- writes them: its inserts leave them null, which reads as "no goal", and no row points at a goal it
-- could delete. The new API seeds each trainer's presets on first read.
--
-- One goal per name per trainer, in any letter case: a UNIQUE on the generated lower-case name, made
-- with the table (nothing the previous API could violate, so no contract step).
CREATE TABLE "training_goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trainer_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_key" text GENERATED ALWAYS AS (lower("name")) STORED NOT NULL,
	"preset_key" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_goals_trainer_name_unique" UNIQUE("trainer_id","name_key")
);
--> statement-breakpoint
ALTER TABLE "training_goals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "training_goals" ADD CONSTRAINT "training_goals_trainer_id_trainers_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."trainers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "goal_id" uuid;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "goal_name" text;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_goal_id_training_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."training_goals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_generations" ADD COLUMN "goal_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_generations" ADD CONSTRAINT "ai_generations_goal_id_training_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."training_goals"("id") ON DELETE set null ON UPDATE no action;
