import { and, asc, eq } from "drizzle-orm";
import { db, trainingGoals, type AiGenerationRow, type TrainingGoalRow } from "@pt/db";
import { TRAINING_GOAL_PRESETS } from "@pt/shared";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The account's goals, seeding any preset it doesn't have yet (first read, or a
 * preset added later). A preset whose name one of the trainer's own goals
 * already holds is skipped: names are unique per trainer.
 * `write: false` (a view as this trainer, or an assistant) never inserts: the
 * missing presets come back as unsaved rows after the stored ones.
 */
export async function ensureTrainingGoals(
  trainerId: string,
  { write = true, q = db }: { write?: boolean; q?: typeof db | Tx } = {}
): Promise<TrainingGoalRow[]> {
  const list = () =>
    q.select().from(trainingGoals).where(eq(trainingGoals.trainerId, trainerId)).orderBy(asc(trainingGoals.createdAt), asc(trainingGoals.name));
  const existing = await list();
  const keys = new Set(existing.map((r) => r.presetKey));
  const names = new Set(existing.map((r) => r.nameKey));
  const missing = TRAINING_GOAL_PRESETS.filter((p) => !keys.has(p.key) && !names.has(p.name.toLowerCase()));
  if (missing.length === 0) return existing;
  // one statement, staggered timestamps so the presets keep their order; a concurrent seed
  // loses on the (trainer, lower-case name) constraint
  const now = Date.now();
  const rows = missing.map((p, i) => ({ trainerId, name: p.name, presetKey: p.key, createdAt: new Date(now + i) }));
  if (!write) return [...existing, ...rows.map((r) => ({ ...r, id: crypto.randomUUID(), nameKey: r.name.toLowerCase(), archivedAt: null }))];
  await q.insert(trainingGoals).values(rows).onConflictDoNothing();
  return list();
}

/** A goal as a program stores it: the reference and the name it shows. */
export interface ProgramGoal {
  goalId: string | null;
  goalName: string | null;
}

export const NO_GOAL: ProgramGoal = { goalId: null, goalName: null };

export const ARCHIVED_GOAL = "That training goal is archived. Restore it or pick another.";

export type GoalResolution = { ok: true; goal: ProgramGoal } | { ok: false; status: 404 | 422; error: string };

/**
 * The goal a program or block draft ends up with.
 * - `picked` absent: inherit `from` (the program it was copied or built from);
 * - null: no goal, on purpose;
 * - an id: that goal, which must be live — unless it is the one `from` already
 *   has: a goal archived since is kept when nobody changed it.
 * The name always comes from the goal row, never from `from`: a rename may have
 * committed since that was read. The row is share-locked, so inside the
 * transaction that stores the pick a rename or delete waits and then sees it.
 */
export async function resolveGoal(
  q: typeof db | Tx,
  trainerId: string,
  picked: string | null | undefined,
  from: Pick<ProgramGoal, "goalId"> | null
): Promise<GoalResolution> {
  if (picked === undefined || (picked && picked === from?.goalId)) {
    return { ok: true, goal: await draftGoal(q, from?.goalId ?? null) };
  }
  if (!picked) return { ok: true, goal: NO_GOAL };
  const [row] = await q.select().from(trainingGoals).where(and(eq(trainingGoals.id, picked), eq(trainingGoals.trainerId, trainerId))).for("share");
  if (!row) return { ok: false, status: 404, error: "training goal not found" };
  if (row.archivedAt) return { ok: false, status: 422, error: ARCHIVED_GOAL };
  return { ok: true, goal: { goalId: row.id, goalName: row.name } };
}

/**
 * A goal already picked (by a draft, or by the program being copied), under its
 * name now: it may have been renamed since. Archived or not: it was picked while live.
 */
export async function draftGoal(q: typeof db | Tx, goalId: string | null): Promise<ProgramGoal> {
  if (!goalId) return NO_GOAL;
  const [row] = await q.select().from(trainingGoals).where(eq(trainingGoals.id, goalId)).for("share");
  return row ? { goalId: row.id, goalName: row.name } : NO_GOAL;
}

/**
 * The goal name a turn on this draft plans under: a block draft's own pick, else
 * (week, fill) the goal its program has now (`programGoal` from loadContext).
 */
export async function goalNameFor(gen: Pick<AiGenerationRow, "kind" | "goalId">, programGoal: string | null): Promise<string | null> {
  return gen.kind === "block" ? (await draftGoal(db, gen.goalId)).goalName : programGoal;
}
