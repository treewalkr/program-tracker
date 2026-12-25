/** Training goals — request/response schemas derived from the Drizzle table. See ./shared.ts. */
import { t } from "elysia";
import { trainingGoals } from "@pt/db/schema";
import { TRAINING_GOAL_NAME_MAX } from "@pt/shared";
import { createInsertSchema, createSelectSchema, spread } from "../utility";
import { str } from "./shared";

const TrainingGoalInsert = createInsertSchema(trainingGoals, { name: str({ minLength: 1, maxLength: TRAINING_GOAL_NAME_MAX }) });
const TrainingGoalSelect = createSelectSchema(trainingGoals);

export const TrainingGoalModel = {
  /** The trainer's own goals only: presets are seeded, never created. */
  create: t.Pick(TrainingGoalInsert, ["name"]),
  update: t.Object({
    ...spread(t.Partial(t.Pick(TrainingGoalInsert, ["name"]))),
    archived: t.Optional(t.Boolean()),
  }),
  dto: t.Object({
    /** `presetKey` set = a locked preset (archive/restore only); null = the trainer's own goal. */
    ...spread(t.Pick(TrainingGoalSelect, ["id", "name", "presetKey"])),
    /** ISO time; null = live. */
    archivedAt: t.Nullable(t.String()),
    /** Programs (any status) that carry it. Not a column. */
    usedIn: t.Integer(),
  }),
};
