import { Elysia, t } from "elysia";
import { z } from "zod";
import { and, eq, gte, inArray } from "drizzle-orm";
import { db, clients, sessionLogs, setLogs, exercises } from "@pt/db";
import { addDays, localDateOf } from "@pt/shared";
import { trainerContext } from "../lib/trainer-context";
import { buildHistory } from "../lib/history";
import { assistantMayDelete, createSessionLog, deleteSessionLog, loadLogsWithSets, restoreSessionLog, SessionLogInput } from "../lib/log-service";
import { openSealedLog, sealLog } from "../lib/log-restore";
import { ROLE_FORBIDDEN } from "../lib/permissions";
import { loadLogPrograms, timedIdsOf, timedSlotIdsOf } from "../lib/signals-service";
import { LogModel } from "../models/logs";
import { ErrorBody } from "../models/shared";

/** Logs carry no trainer_id — scope them through the trainer's clients. */
const ofTrainer = (trainerId: string) =>
  inArray(sessionLogs.clientId, db.select({ id: clients.id }).from(clients).where(eq(clients.trainerId, trainerId)));

/** The body of an Undo after Replace, as far as this server reads it (see `log-restore`). */
const LogRestoreBody = z.object({ restore: z.string() });

export const logRoutes = new Elysia({ prefix: "/v1/logs", tags: ["logs"] })
  .use(trainerContext)
  /** Log a completed session on behalf of a client (trainer-entered in MVP). */
  .post(
    "/sessions",
    async ({ body, status, trainerId, personId, can }) => {
      // the review is the coach's word to the member (clients.write): without it (an assistant) an
      // Undo may only put back the review a log of this session carries now, never write a new one
      const reviewPolicy = can("clients.write") ? "write" : "restore";
      // Undo after Replace: the log this server removed, from its own signed copy. Nothing else in the
      // body is read, so a save can't claim who logged it, and today's limits don't refuse an old log.
      // A copy that doesn't open (too old, changed, signed with a key since replaced) counts for nothing:
      // the body is then an ordinary save, so the Undo still gives the sets back, as the trainer's log.
      const undo = LogRestoreBody.safeParse(body);
      const old = undo.success ? openSealedLog(trainerId, undo.data.restore) : null;
      if (old) {
        const back = await restoreSessionLog(trainerId, old, reviewPolicy);
        if (!back) return status(422, { error: "the replaced log can't be put back any more" });
        return status(201, { ...back.log, sets: back.sets, replaced: [] });
      }
      const parsed = SessionLogInput.safeParse(body);
      if (!parsed.success) {
        return status(422, { error: "invalid log", issues: z.treeifyError(parsed.error) });
      }
      // never in the future: the portal's rule too. A trainer's phone can be a day ahead of the
      // server (Thai time), so — like the portal for an app that sends no date — a day of slack.
      if (parsed.data.date > addDays(localDateOf(Date.now()), 1)) return status(422, { error: "date is in the future" });
      // the same for Replace: it deletes a log, and an assistant deletes only what they entered
      const replacePolicy = can("clients.write") ? "any" : "entered";
      const result = await createSessionLog({ trainerId, personId, input: parsed.data, reviewPolicy, replacePolicy });
      switch (result.outcome) {
        case "program_not_found":
          return status(404, { error: "program not found" });
        case "program_mismatch":
          return status(422, { error: "program does not belong to client" });
        case "unknown_exercises":
          return status(422, { error: "unknown exercises", ids: result.ids });
        case "prep_sets":
          return status(422, { error: "movement prep is a checklist: log sets on main work only", ids: result.ids });
        case "invalid":
          return status(422, { error: "invalid log", issues: result.issues });
        case "not_yours":
          return status(403, { error: "Only a coach can replace a log someone else entered. Log it a second time to keep both." });
        case "conflict":
          return status(409, { error: "already logged", existing: result.existing });
      }
      return status(201, { ...result.log, sets: result.sets, replaced: result.replaced.map((l) => ({ ...l, restore: sealLog(trainerId, l) })) });
    },
    { requires: "logs.write", body: t.Any(), detail: { summary: "Log a completed session for a client (not dated in the future)" } }
  )
  /** Remove a log (Undo after save). Its sets go by cascade. */
  .delete(
    "/sessions/:id",
    async ({ params, status, trainerId, personId, can }) => {
      const scope = and(eq(sessionLogs.id, params.id), ofTrainer(trainerId));
      // without clients.write (an assistant): only their own log, never the member's, never a review
      if (!can("clients.write")) {
        const [log] = await db.select().from(sessionLogs).where(scope);
        if (!log) return status(404, { error: "log not found" });
        if (!(await assistantMayDelete(log, personId))) return status(403, ROLE_FORBIDDEN);
      }
      const deleted = await deleteSessionLog(trainerId, scope);
      if (!deleted) return status(404, { error: "log not found" });
      return status(204);
    },
    { requires: "logs.write", params: t.Object({ id: t.String({ format: "uuid" }) }) }
  )
  /** Coach review: stamp (or clear) reviewed, and set the feedback the member sees in the portal. */
  .patch(
    "/sessions/:id/review",
    async ({ params, body, status, trainerId, personId }) => {
      const feedback = body.feedback === undefined ? {} : { trainerFeedback: body.feedback?.trim() ? body.feedback.trim() : null };
      const [row] = await db
        .update(sessionLogs)
        .set({
          reviewedAt: body.reviewed ? new Date() : null,
          // who reviewed: the person; the log is still found through the account (below)
          reviewedBy: body.reviewed ? personId : null,
          ...feedback,
        })
        .where(and(eq(sessionLogs.id, params.id), ofTrainer(trainerId)))
        .returning({
          id: sessionLogs.id,
          reviewedAt: sessionLogs.reviewedAt,
          reviewedBy: sessionLogs.reviewedBy,
          trainerFeedback: sessionLogs.trainerFeedback,
        });
      if (!row) return status(404, { error: "log not found" });
      return row;
    },
    {
      requires: "clients.write",
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      body: LogModel.review,
      response: { 200: LogModel.reviewed, 404: ErrorBody, 422: ErrorBody },
      detail: { summary: "Review a session log and leave feedback for the member" },
    }
  )
  .get(
    "/sessions",
    async ({ query, trainerId }) =>
      loadLogsWithSets({
        scope: ofTrainer(trainerId),
        clientIds: query.clientId ? [query.clientId] : undefined,
        programId: query.programId,
        from: query.from,
        to: query.to,
        limit: query.limit ?? 200,
      }),
    {
      query: t.Object({
        clientId: t.Optional(t.String()),
        /** Only this program's logs — the program page shows them per session. */
        programId: t.Optional(t.String()),
        from: t.Optional(t.String()),
        to: t.Optional(t.String()),
        /** Newest N logs — the client History tab's "All" range asks for up to 1000. */
        limit: t.Optional(t.Integer({ minimum: 1, maximum: 1000, default: 200 })),
      }),
    }
  )
  /** Per-exercise history — same shape the AI prompt consumes. */
  .get(
    "/history",
    async ({ query, status, trainerId }) => {
      const since = new Date(Date.now() - 56 * 86400_000).toISOString().slice(0, 10);
      const conds = [ofTrainer(trainerId), gte(sessionLogs.date, since)];
      if (query.clientId) conds.push(eq(sessionLogs.clientId, query.clientId));
      const logs = await db.select().from(sessionLogs).where(and(...conds));
      if (logs.length === 0) return { history: [] };
      const sets = await db
        .select()
        .from(setLogs)
        .where(inArray(setLogs.sessionLogId, logs.map((l) => l.id)));

      const catalog = (await db.select().from(exercises)).filter(
        (e) => e.trainerId === null || e.trainerId === trainerId
      );

      const logPrograms = await loadLogPrograms(logs);
      return {
        history: buildHistory({
          logs,
          sets,
          catalog: catalog.map((e) => ({ id: e.id, name: e.name })),
          timedExerciseIds: timedIdsOf(logPrograms),
          timedSlotIds: timedSlotIdsOf(logPrograms),
        }),
      };
    },
    { query: t.Object({ clientId: t.Optional(t.String()) }) }
  );
