import { Elysia, t } from "elysia";
import { and, count, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { aiGenerations, db, programs, trainingGoals, type TrainingGoalRow } from "@pt/db";
import { normalizeGoalName } from "@pt/shared";
import { ensureTrainingGoals } from "../lib/training-goals";
import { trainerContext } from "../lib/trainer-context";
import { ErrorBody } from "../models/shared";
import { TrainingGoalModel } from "../models/training-goals";

const lockedPreset = { error: "preset goals can't be renamed" };
const notFound = { error: "training goal not found" };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** goalId → number of this trainer's programs (any status) that carry it. */
async function usageCounts(trainerId: string, goalId?: string, q: typeof db | Tx = db): Promise<Map<string, number>> {
  const rows = await q
    .select({ id: programs.goalId, n: count() })
    .from(programs)
    .where(and(eq(programs.trainerId, trainerId), goalId ? eq(programs.goalId, goalId) : isNotNull(programs.goalId)))
    .groupBy(programs.goalId);
  return new Map(rows.map((r) => [r.id!, r.n]));
}

const toDto = (row: TrainingGoalRow, usedIn: number) => ({
  id: row.id,
  name: row.name,
  presetKey: row.presetKey,
  archivedAt: row.archivedAt?.toISOString() ?? null,
  usedIn,
});

async function nameTaken(trainerId: string, name: string, exceptId: string) {
  const [hit] = await db
    .select({ id: trainingGoals.id })
    .from(trainingGoals)
    .where(and(eq(trainingGoals.trainerId, trainerId), sql`${trainingGoals.nameKey} = lower(${name})`, ne(trainingGoals.id, exceptId)))
    .limit(1);
  return Boolean(hit);
}

/** The unique name refused this write (Postgres 23505): someone took the name after `nameTaken` looked. */
const lostTheName = (err: unknown): boolean => {
  const cause = (err as { cause?: { code?: string; constraint_name?: string } } | null)?.cause;
  return cause?.code === "23505" && cause.constraint_name === "training_goals_trainer_name_unique";
};

const taken = (name: string) => ({ error: `"${name}" is already a training goal` });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const trainingGoalRoutes = new Elysia({ prefix: "/v1/training-goals", tags: ["training-goals"] })
  .use(trainerContext)
  /** Every goal the trainer has (archived included, flagged), missing presets seeded on read. */
  // A view as this trainer, or an assistant, never seeds the presets: the missing ones come back unsaved.
  .get(
    "/",
    async ({ trainerId, impersonating, can }) => {
      const [rows, uses] = await Promise.all([
        ensureTrainingGoals(trainerId, { write: !impersonating && can("library.write") }),
        usageCounts(trainerId),
      ]);
      return rows.map((r) => toDto(r, uses.get(r.id) ?? 0));
    },
    { response: t.Array(TrainingGoalModel.dto) }
  )
  .post(
    "/",
    async ({ body, status, trainerId }) => {
      const name = normalizeGoalName(body.name);
      if (!name) return status(422, { error: "name is required" });
      await ensureTrainingGoals(trainerId); // presets first, so a custom goal can't take a preset's name
      // the unique name decides, so of two adds of one name at once the second is a 409 too
      const [created] = await db.insert(trainingGoals).values({ trainerId, name }).onConflictDoNothing().returning();
      if (!created) return status(409, taken(name));
      return status(201, toDto(created, 0));
    },
    {
      requires: "library.write",
      body: TrainingGoalModel.create,
      response: { 201: TrainingGoalModel.dto, 409: ErrorBody, 422: ErrorBody },
    }
  )
  /** Rename or archive/restore; presets only archive/restore. A rename reaches every program that carries the goal. */
  .patch(
    "/:id",
    async ({ params, body, status, trainerId }) => {
      const [existing] = await db
        .select()
        .from(trainingGoals)
        .where(and(eq(trainingGoals.id, params.id), eq(trainingGoals.trainerId, trainerId)));
      if (!existing) return status(404, notFound);
      if (existing.presetKey && body.name !== undefined) return status(409, lockedPreset);

      const updates: Partial<typeof trainingGoals.$inferInsert> = {};
      if (body.name !== undefined) {
        const name = normalizeGoalName(body.name);
        if (!name) return status(422, { error: "name is required" });
        if (await nameTaken(trainerId, name, existing.id)) return status(409, taken(name));
        updates.name = name;
      }
      if (body.archived !== undefined) updates.archivedAt = body.archived ? (existing.archivedAt ?? new Date()) : null;

      const write = () =>
        db.transaction(async (tx) => {
          const [renamed] = await tx.update(trainingGoals).set(updates).where(eq(trainingGoals.id, existing.id)).returning();
          if (renamed && updates.name !== undefined) {
            await tx
              .update(programs)
              .set({ goalName: updates.name })
              .where(and(eq(programs.trainerId, trainerId), eq(programs.goalId, existing.id)));
          }
          return renamed;
        });
      let row: TrainingGoalRow | undefined = existing;
      try {
        if (Object.keys(updates).length) row = await write();
      } catch (err) {
        if (updates.name !== undefined && lostTheName(err)) return status(409, taken(updates.name));
        throw err;
      }
      if (!row) return status(404, notFound);
      return toDto(row, (await usageCounts(trainerId, row.id)).get(row.id) ?? 0);
    },
    {
      requires: "library.write",
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      body: TrainingGoalModel.update,
      response: { 200: TrainingGoalModel.dto, 404: ErrorBody, 409: ErrorBody, 422: ErrorBody },
    }
  )
  /** Delete for good — only the trainer's own goals, and only while no program or waiting draft uses one. */
  .delete(
    "/:id",
    async ({ params, status, trainerId }) =>
      db.transaction(async (tx) => {
        // locked, so a program or draft picking the goal right now is counted below
        const [existing] = await tx
          .select()
          .from(trainingGoals)
          .where(and(eq(trainingGoals.id, params.id), eq(trainingGoals.trainerId, trainerId)))
          .for("update");
        if (!existing) return status(404, notFound);
        if (existing.presetKey) return status(409, { error: "preset goals can only be archived" });
        const uses = (await usageCounts(trainerId, existing.id, tx)).get(existing.id) ?? 0;
        if (uses) return status(409, { error: `used in ${plural(uses, "program", "programs")} — archive it instead` });
        const [{ drafts }] = await tx
          .select({ drafts: count() })
          .from(aiGenerations)
          .where(
            and(
              eq(aiGenerations.trainerId, trainerId),
              eq(aiGenerations.goalId, existing.id),
              inArray(aiGenerations.status, ["pending", "validated"])
            )
          );
        if (drafts) return status(409, { error: `used in ${plural(drafts, "AI draft", "AI drafts")} not approved yet — archive it instead` });
        await tx.delete(trainingGoals).where(eq(trainingGoals.id, existing.id));
        return status(204);
      }),
    { requires: "library.write", params: t.Object({ id: t.String({ format: "uuid" }) }) }
  );
