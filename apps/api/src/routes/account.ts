import { Elysia, t } from "elysia";
import { desc, eq } from "drizzle-orm";
import { db, feedbackItems, feedbackMutes, trainers } from "@pt/db";
import { DEFAULT_DELOAD, DeloadSettings, DisplayUnits, displayUnitsOf, feedbackEmailPrefs, feedbackHandle } from "@pt/shared";
import { z } from "zod";
import { trainerContext } from "../lib/trainer-context";
import { trainerDeload } from "../lib/deload";
import { adminTrainerId, feedbackAiMode } from "../lib/feedback-ai";
import { AccountModel, UnitsModel } from "../models/account";
import { ErrorBody } from "../models/shared";

const clip = (s: string, n: number) => {
  const c = s.replace(/\s+/g, " ").trim();
  return c.length > n ? `${c.slice(0, n - 1)}…` : c;
};

/** Master switch, which events, and the muted tickets — what Settings shows. */
async function notificationSettings(trainerId: string, isAdmin: boolean) {
  const [row] = await db
    .select({ feedbackEmails: trainers.feedbackEmails, prefs: trainers.feedbackEmailPrefs })
    .from(trainers)
    .where(eq(trainers.id, trainerId));
  const muted = await db
    .select({ itemId: feedbackItems.id, number: feedbackItems.number, comment: feedbackItems.comment })
    .from(feedbackMutes)
    .innerJoin(feedbackItems, eq(feedbackItems.id, feedbackMutes.itemId))
    .where(eq(feedbackMutes.trainerId, trainerId))
    .orderBy(desc(feedbackItems.number));
  return {
    feedbackEmails: row?.feedbackEmails ?? true,
    prefs: feedbackEmailPrefs(row?.prefs),
    muted: muted.map((m) => ({ ...m, handle: feedbackHandle(m.number), comment: clip(m.comment, 80) })),
    isAdmin,
  };
}

/**
 * Settings. Personal ones (feedback emails, the Weeks choice, display units) belong to the
 * person (`personId`); the default deload rule belongs to the account (`trainerId`).
 */
export const accountRoutes = new Elysia({ prefix: "/v1/account", tags: ["account"] })
  .use(trainerContext)
  .get("/notifications", ({ personId, isAdmin }) => notificationSettings(personId, isAdmin), {
    detail: { summary: "Your email notification settings" },
  })
  .patch(
    "/notifications",
    async ({ personId, isAdmin, body }) => {
      const set: Partial<typeof trainers.$inferInsert> = {};
      if (body.feedbackEmails !== undefined) set.feedbackEmails = body.feedbackEmails;
      if (body.prefs) {
        const [row] = await db
          .select({ prefs: trainers.feedbackEmailPrefs })
          .from(trainers)
          .where(eq(trainers.id, personId));
        set.feedbackEmailPrefs = { ...feedbackEmailPrefs(row?.prefs), ...body.prefs };
      }
      if (Object.keys(set).length) await db.update(trainers).set(set).where(eq(trainers.id, personId));
      return notificationSettings(personId, isAdmin);
    },
    {
      body: t.Object({
        feedbackEmails: AccountModel.feedbackEmails,
        prefs: t.Optional(
          t.Partial(
            t.Object({
              newTickets: t.Boolean(),
              replies: t.Union([t.Literal("all"), t.Literal("mine"), t.Literal("off")]),
              status: t.Boolean(),
            }),
          ),
        ),
      }),
      detail: { summary: "Change feedback email settings (master switch and/or per-event prefs)" },
    },
  )
  /** Admin: whether the feedback auto-reply agent may answer, and how (see lib/feedback-ai). */
  .get("/feedback-ai", async () => ({ mode: await feedbackAiMode() }), {
    requires: "feedback.manage",
    detail: { summary: "AI answers on feedback: off, drafts only, or auto-send all (admin)" },
  })
  /**
   * Only the env admin's row is ever read (lib/feedback-ai), so another admin's
   * choice is stored on the env admin's row: one setting for the platform. No
   * such row yet → 409 rather than a write nobody reads.
   */
  .put(
    "/feedback-ai",
    async ({ body, status }) => {
      const owner = await adminTrainerId();
      // nowhere it would be read: the env admin hasn't signed in yet
      if (!owner) return status(409, { error: "the admin account hasn't signed in yet — the AI answers mode is kept on it" });
      await db.update(trainers).set({ feedbackAiMode: body.mode }).where(eq(trainers.id, owner));
      return { mode: body.mode };
    },
    {
      requires: "feedback.manage",
      body: AccountModel.feedbackAiMode,
      detail: { summary: "Set AI answers on feedback (admin)" },
    },
  )
  .get(
    "/weeks-choice",
    async ({ personId }) => {
      const [row] = await db.select({ choice: trainers.lastWeeksChoice }).from(trainers).where(eq(trainers.id, personId));
      return { choice: row?.choice ?? ("same" as const) };
    },
    { detail: { summary: "Your last Weeks choice on the generate page (same every week until you pick)" } },
  )
  .put(
    "/weeks-choice",
    async ({ personId, body }) => {
      await db.update(trainers).set({ lastWeeksChoice: body.choice }).where(eq(trainers.id, personId));
      return { choice: body.choice };
    },
    { body: AccountModel.weeksChoice, detail: { summary: "Remember your Weeks choice for the next block draft" } },
  )
  .get(
    "/units",
    async ({ personId }) => {
      const [row] = await db.select({ units: trainers.displayUnits }).from(trainers).where(eq(trainers.id, personId));
      return displayUnitsOf(row?.units);
    },
    { response: { 200: UnitsModel.dto }, detail: { summary: "Your display units (metric until you pick)" } },
  )
  .put(
    "/units",
    async ({ personId, body, status }) => {
      const parsed = DisplayUnits.safeParse(body);
      if (!parsed.success) return status(422, { error: "invalid units", issues: z.treeifyError(parsed.error) });
      await db.update(trainers).set({ displayUnits: parsed.data }).where(eq(trainers.id, personId));
      return parsed.data;
    },
    {
      body: UnitsModel.body,
      response: { 200: UnitsModel.dto, 422: ErrorBody },
      detail: { summary: "Show and enter kg or lb, km or mi across the app (storage stays metric)" },
    },
  )
  .get("/deload", ({ trainerId }) => trainerDeload(trainerId), {
    detail: { summary: "Your deload rule (the default when you haven't set one)" },
  })
  .put(
    "/deload",
    async ({ trainerId, body }) => {
      await db.update(trainers).set({ deloadSettings: body }).where(eq(trainers.id, trainerId));
      return body;
    },
    {
      requires: "workspace.manage",
      body: DeloadSettings,
      detail: { summary: "Set the account's deload rule (every client without an override follows it)" },
    },
  )
  .delete(
    "/deload",
    async ({ trainerId }) => {
      await db.update(trainers).set({ deloadSettings: null }).where(eq(trainers.id, trainerId));
      return { ...DEFAULT_DELOAD };
    },
    { requires: "workspace.manage", detail: { summary: "Reset the account's deload rule to the default" } },
  );
