-- Per-trainer features (docs/permissions-plan.md phase 2): the platform admin's override of one
-- feature for one trainer. No row = inherit the global value, so an empty table changes nothing.
-- Expand only: a new table the previous API never reads or writes.
CREATE TABLE "trainer_features" (
	"trainer_id" uuid NOT NULL,
	"feature" text NOT NULL,
	"value" text NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trainer_features_trainer_id_feature_pk" PRIMARY KEY("trainer_id","feature")
);
--> statement-breakpoint
ALTER TABLE "trainer_features" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "trainer_features" ADD CONSTRAINT "trainer_features_trainer_id_trainers_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."trainers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainer_features" ADD CONSTRAINT "trainer_features_updated_by_trainers_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;
