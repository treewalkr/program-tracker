import { Elysia, t } from "elysia";
import { and, count, desc, eq, inArray, ne, notExists, sql } from "drizzle-orm";
import { z } from "zod";
import { db, programExamples, programs, sessionLogs, trainers } from "@pt/db";
import { localDateOf, Phasing, ProgramWeeksWrite, repeatedSessionIds, startsOnIssue, withSoundIds } from "@pt/shared";
import { trainerContext } from "../lib/trainer-context";
import { recordProgramEdit } from "../lib/llm-feedback";
import { resolveGoal } from "../lib/training-goals";
import { ProgramModel } from "../models/programs";
import { ErrorBody } from "../models/shared";

/** Write boundary: raw jsonb weeks are only accepted if they pass the shared schema and the cardio workload rule. */
const WeeksDoc = ProgramWeeksWrite;

const STALE_SAVE = "This program changed since you opened it. Reload to see the latest.";

export function toProgramDto(row: typeof programs.$inferSelect) {
  const { sessions, ...rest } = row;
  return { ...rest, weeks: sessions };
}

/**
 * A program as the program page reads it: the DTO plus the approver's name (teams: a teammate the
 * web can't look up otherwise). Every route the page writes through answers this, so "Approved by"
 * never drops after a save. One query, only when someone approved it.
 */
async function toProgramDetail(row: typeof programs.$inferSelect) {
  const [by] = row.approvedBy ? await db.select({ name: trainers.name }).from(trainers).where(eq(trainers.id, row.approvedBy)) : [];
  return { ...toProgramDto(row), approvedByName: by?.name ?? null };
}

/** null clears the phasing; a malformed document is a 422. */
function parsePhasing(raw: unknown): { ok: true; value: Phasing | null } | { ok: false; issues: unknown } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  const parsed = Phasing.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: z.treeifyError(parsed.error) };
  return { ok: true, value: parsed.data };
}

export const programRoutes = new Elysia({ prefix: "/v1/programs", tags: ["programs"] })
  .use(trainerContext)
  .get("/", async ({ query, trainerId }) => {
    const rows = query.clientId
      ? await db
          .select()
          .from(programs)
          .where(and(eq(programs.trainerId, trainerId), eq(programs.clientId, query.clientId)))
          .orderBy(desc(programs.createdAt))
      : await db
          .select()
          .from(programs)
          .where(eq(programs.trainerId, trainerId))
          .orderBy(desc(programs.createdAt));
    return rows.map(toProgramDto);
  }, { response: t.Array(ProgramModel.dto) })
  .get(
    "/:id",
    async ({ params, status }) => {
      // the approver's name rides along (teams: a teammate the web can't look up otherwise)
      const [found] = await db
        .select({ row: programs, approvedByName: trainers.name })
        .from(programs)
        .leftJoin(trainers, eq(trainers.id, programs.approvedBy))
        .where(eq(programs.id, params.id));
      if (!found) return status(404, { error: "program not found" });
      return { ...toProgramDto(found.row), approvedByName: found.approvedByName };
    },
    { params: t.Object({ id: t.String() }), response: { 200: ProgramModel.detail, 404: ErrorBody } }
  )
  .post(
    "/",
    async ({ body, status, trainerId }) => {
      const parsed = WeeksDoc.safeParse(body.weeks);
      if (!parsed.success) {
        return status(422, { error: "invalid weeks document", issues: z.treeifyError(parsed.error) });
      }
      const phasing = parsePhasing(body.phasing);
      if (!phasing.ok) {
        return status(422, { error: "invalid phasing document", issues: phasing.issues });
      }
      return db.transaction(async (tx) => {
        const [source] = body.createdFromProgramId
          ? await tx
              .select({ goalId: programs.goalId })
              .from(programs)
              .where(and(eq(programs.id, body.createdFromProgramId), eq(programs.trainerId, trainerId)))
          : [];
        const picked = await resolveGoal(tx, trainerId, body.goalId, source ?? null);
        if (!picked.ok) return status(picked.status, { error: picked.error });
        const [created] = await tx
          .insert(programs)
          .values({
            trainerId,
            clientId: body.clientId ?? null,
            name: body.name,
            description: body.description ?? null,
            sessions: withSoundIds(parsed.data),
            phasing: phasing.value,
            direction: body.direction ?? null,
            ...picked.goal,
            aiAssisted: body.aiAssisted ?? false,
            createdFromProgramId: body.createdFromProgramId ?? null,
          })
          .returning();
        return status(201, toProgramDto(created));
      });
    },
    {
      requires: "programs.write",
      body: ProgramModel.create,
      response: { 201: ProgramModel.dto, 404: ErrorBody, 422: ErrorBody },
    }
  )
  /** Replace the whole weeks document (trainer edited an active program) → version++.
   *  An absent phasing leaves it untouched; explicit null clears it.
   *  A `baseVersion` other than the stored one is a 409 (another tab or an AI fill saved first). */
  .put(
    "/:id",
    async ({ params, body, status, trainerId, personId, impersonating }) => {
      const parsed = WeeksDoc.safeParse(body.weeks);
      if (!parsed.success) {
        return status(422, { error: "invalid weeks document", issues: z.treeifyError(parsed.error) });
      }
      const [current] = await db.select().from(programs).where(eq(programs.id, params.id));
      if (!current) return status(404, { error: "program not found" });
      if (body.baseVersion !== undefined && body.baseVersion !== current.version) {
        return status(409, { error: STALE_SAVE });
      }

      const repeated = repeatedSessionIds(parsed.data);
      const logged = repeated.length
        ? await db
            .selectDistinct({ id: sessionLogs.programSessionId })
            .from(sessionLogs)
            .where(and(eq(sessionLogs.programId, params.id), inArray(sessionLogs.programSessionId, repeated)))
        : [];
      const sessions = withSoundIds(parsed.data, undefined, new Set(logged.map((l) => l.id!)));
      const update: Record<string, unknown> = { sessions, version: current.version + 1 };
      if (body.phasing !== undefined) {
        const phasing = parsePhasing(body.phasing);
        if (!phasing.ok) {
          return status(422, { error: "invalid phasing document", issues: phasing.issues });
        }
        update.phasing = phasing.value;
      }
      if (body.direction !== undefined) {
        update.direction = body.direction;
      }
      // an edit to a live program puts new content live: its editor is the approver now. A view as
      // the trainer never stamps (the admin isn't the account's person), so what was there stays.
      if (current.status === "active" && !impersonating) update.approvedBy = personId;

      // Conditional on the version read above, so of two saves racing from one version only the first lands.
      const [updated] = await db
        .update(programs)
        .set(update)
        .where(
          body.baseVersion === undefined
            ? eq(programs.id, params.id)
            : and(eq(programs.id, params.id), eq(programs.version, current.version))
        )
        .returning();
      if (!updated) return body.baseVersion === undefined ? status(404, { error: "program not found" }) : status(409, { error: STALE_SAVE });
      await recordProgramEdit(trainerId, current, updated);
      return toProgramDetail(updated);
    },
    {
      requires: "programs.write",
      params: t.Object({ id: t.String() }),
      body: ProgramModel.replace,
      response: { 200: ProgramModel.detail, 404: ErrorBody, 409: ErrorBody, 422: ErrorBody },
    }
  )
  .patch(
    "/:id/direction",
    async ({ params, body, status }) => {
      const [current] = await db.select().from(programs).where(eq(programs.id, params.id));
      if (!current) return status(404, { error: "program not found" });

      const [updated] = await db
        .update(programs)
        .set({ direction: body.direction })
        .where(eq(programs.id, params.id))
        .returning();
      return toProgramDetail(updated);
    },
    {
      requires: "programs.write",
      params: t.Object({ id: t.String() }),
      body: ProgramModel.direction,
      response: { 200: ProgramModel.detail, 404: ErrorBody },
    }
  )
  /** Set or clear the training goal. The weeks don't change: no version bump (a week draft waiting for
   *  review stays good) and nobody is stamped as the approver. */
  .patch(
    "/:id/goal",
    async ({ params, body, status, trainerId }) =>
      db.transaction(async (tx) => {
        const [current] = await tx.select().from(programs).where(eq(programs.id, params.id)).for("update");
        if (!current) return status(404, { error: "program not found" });
        // Unchanged: nothing to write. This row is locked, so a rename in flight updates it after us or has
        // already; taking the goal's lock here too would wait on that rename while it waits on this row.
        if (body.goalId === current.goalId) return toProgramDetail(current);
        const picked = await resolveGoal(tx, trainerId, body.goalId, null);
        if (!picked.ok) return status(picked.status, { error: picked.error });
        const [updated] = await tx.update(programs).set(picked.goal).where(eq(programs.id, params.id)).returning();
        return toProgramDetail(updated);
      }),
    {
      requires: "programs.write",
      params: t.Object({ id: t.String() }),
      body: ProgramModel.goal,
      response: { 200: ProgramModel.detail, 404: ErrorBody, 422: ErrorBody },
    }
  )
  /** Status transitions; activating a program archives the client's other active ones
   *  and stamps activated_at on FIRST activation only (block-week anchor). */
  .patch(
    "/:id/status",
    async ({ params, body, status, personId, impersonating }) => {
      const [current] = await db.select().from(programs).where(eq(programs.id, params.id));
      if (!current) return status(404, { error: "program not found" });
      if (body.startsOn !== undefined) {
        if (body.status !== "active") return status(422, { error: "startsOn is set on activation only" });
        const issue = startsOnIssue(body.startsOn, current.sessions.length, localDateOf(Date.now()));
        if (issue) return status(422, { error: issue });
      }

      const stamp = body.status === "active" && !current.activatedAt ? { activatedAt: new Date() } : {};
      // activating is the approval gate: who put this content live (teams: the person, not the account);
      // during a view as the trainer nothing is stamped — what was there stays
      const approved = body.status === "active" && !impersonating ? { approvedBy: personId } : {};
      const start = body.startsOn !== undefined ? { startsOn: body.startsOn } : {};
      const updated = await db.transaction(async (tx) => {
        if (body.status === "active" && current.clientId) {
          // Activations for one member queue on this lock, so the later one archives the earlier.
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${current.clientId} || ':active-program'))`);
          await tx
            .update(programs)
            .set({ status: "archived" })
            .where(and(eq(programs.clientId, current.clientId), eq(programs.status, "active"), ne(programs.id, current.id)));
        }
        const [row] = await tx
          .update(programs)
          .set({ status: body.status, ...stamp, ...start, ...approved })
          .where(eq(programs.id, params.id))
          .returning();
        return row;
      });
      return toProgramDetail(updated);
    },
    {
      requires: "programs.write",
      params: t.Object({ id: t.String() }),
      body: ProgramModel.status,
      response: { 200: ProgramModel.detail, 404: ErrorBody, 422: ErrorBody },
    }
  )
  /** Delete a program that was never used. Session logs cascade from programs, so one with any logs
   *  (the member's history) or one that is live is refused — archive those instead. A program kept in the
   *  example library is refused too: its example row would go with it. */
  .delete(
    "/:id",
    async ({ params, status, trainerId }) => {
      const [current] = await db
        .select()
        .from(programs)
        .where(and(eq(programs.id, params.id), eq(programs.trainerId, trainerId)));
      if (!current) return status(404, { error: "program not found" });
      if (current.status === "active") {
        return status(409, { error: "This program is active. Archive it first (activate another block), then it can be deleted if it was never logged." });
      }
      const [{ logs }] = await db.select({ logs: count() }).from(sessionLogs).where(eq(sessionLogs.programId, current.id));
      if (logs > 0) {
        return status(409, { error: "This program has logged sessions, so it can't be deleted. Archive it instead to keep the history." });
      }
      const [{ examples }] = await db.select({ examples: count() }).from(programExamples).where(eq(programExamples.programId, current.id));
      if (examples > 0) {
        return status(409, { error: "This program is in the example library. Remove it from the library first." });
      }
      // The same checks in the delete itself: a log or activation landing after the reads above keeps the program.
      const [deleted] = await db
        .delete(programs)
        .where(
          and(
            eq(programs.id, current.id),
            eq(programs.trainerId, trainerId),
            ne(programs.status, "active"),
            notExists(db.select({ one: sql`1` }).from(sessionLogs).where(eq(sessionLogs.programId, current.id))),
            notExists(db.select({ one: sql`1` }).from(programExamples).where(eq(programExamples.programId, current.id)))
          )
        )
        .returning({ id: programs.id });
      if (!deleted) return status(409, { error: "This program changed while you were deleting it. Reload and try again." });
      return { id: deleted.id };
    },
    {
      requires: "programs.write",
      params: t.Object({ id: t.String() }),
      response: { 200: t.Object({ id: t.String() }), 404: ErrorBody, 409: ErrorBody },
      detail: { summary: "Delete a draft or never-logged program; active or logged ones answer 409 (archive instead)" },
    }
  )
  /** Move Week 1's start on an active program; every block week follows (logs keep their dates). */
  .patch(
    "/:id/starts-on",
    async ({ params, body, status }) => {
      const [current] = await db.select().from(programs).where(eq(programs.id, params.id));
      if (!current) return status(404, { error: "program not found" });
      if (current.status !== "active") return status(422, { error: "only an active program's start date can change" });
      const issue = startsOnIssue(body.startsOn, current.sessions.length, localDateOf(Date.now()));
      if (issue) return status(422, { error: issue });
      const [updated] = await db
        .update(programs)
        .set({ startsOn: body.startsOn })
        .where(eq(programs.id, params.id))
        .returning();
      return toProgramDetail(updated);
    },
    {
      requires: "programs.write",
      params: t.Object({ id: t.String() }),
      body: ProgramModel.startsOn,
      response: { 200: ProgramModel.detail, 404: ErrorBody, 422: ErrorBody },
    }
  );
