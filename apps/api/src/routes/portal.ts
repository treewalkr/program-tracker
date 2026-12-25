import { Elysia, t } from "elysia";
import { z } from "zod";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { clients, db, sessionLogs, trainers } from "@pt/db";
import { addDays, DisplayUnits, displayUnitsOf, nowOfDate, PortalProgressDto, portalToday, PortalWeekDto, VO2_PROTOCOLS } from "@pt/shared";
import {
  CLIENT_COOKIE,
  clientCookieSecure,
  clientForLink,
  clientForToken,
  deleteClientSession,
  signInWithLink,
} from "../lib/client-auth";
import { clientContext } from "../lib/client-context";
import { createSessionLog, deleteSessionLog, findProgramSession, refineCardioLog, refineLogKind, SessionLogFields } from "../lib/log-service";
import { loadPortalProgress, loadPortalWeek, portalWeekContext } from "../lib/portal";
import { ErrorBody, oneOf } from "../models/shared";
import { UnitsModel } from "../models/account";
import { PortalPermissionsModel } from "../models/portal-permissions";

const SEEN_EVERY_MS = 60 * 60 * 1000;

/** A portal log: the trainer's log shape minus who/which program (the session and the
 *  active program say that), always for a planned session, and never "add" beside one. */
const PortalLogInput = SessionLogFields.omit({ clientId: true, programId: true, onDuplicate: true, programSessionId: true, review: true })
  .extend({
    programSessionId: z.string().uuid(),
    /** Already logged: 409 (reject) or swap the client's own log (replace). */
    onDuplicate: z.enum(["reject", "replace"]).default("reject"),
    /** The phone's local date: "today" and the block week follow it (within a day of the server's). */
    today: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    refineLogKind(val, ctx);
    refineCardioLog(val, ctx);
  });

/**
 * The client portal: sign-in by access link, sign-out, and the signed-in
 * client's own view. Mounted before `trainerContext` — a client has no
 * trainer session; `clientContext` scopes every read and write to them.
 */
const portalSignIn = new Elysia({ tags: ["portal"] })
  /** Whose link this is. No side effects — link scanners prefetch GETs. */
  .get(
    "/link/:token",
    async ({ params, status, cookie }) => {
      const found = await clientForLink(params.token);
      if (!found) return status(404, { error: "link not found" });
      // already signed in as this client in this browser: the page skips "Open my program"
      const current = await clientForToken(cookie[CLIENT_COOKIE]?.value as string | undefined);
      return { clientFirstName: found.clientFirstName, trainerName: found.trainerName, signedIn: current?.clientId === found.clientId };
    },
    {
      params: t.Object({ token: t.String({ maxLength: 200 }) }),
      response: { 200: t.Object({ clientFirstName: t.String(), trainerName: t.String(), signedIn: t.Boolean() }), 404: ErrorBody },
      detail: { summary: "Check a portal access link (no side effects)" },
    },
  )
  /** Open the portal from an access link: sets the client cookie. */
  .post(
    "/link/:token",
    async ({ params, status, cookie }) => {
      const session = await signInWithLink(params.token);
      if (!session) return status(404, { error: "link not found" });
      cookie[CLIENT_COOKIE].set({
        value: session.token,
        httpOnly: true,
        sameSite: "lax",
        secure: clientCookieSecure(),
        path: "/",
        expires: session.expiresAt,
      });
      return { ok: true };
    },
    {
      params: t.Object({ token: t.String({ maxLength: 200 }) }),
      response: { 200: t.Object({ ok: t.Boolean() }), 404: ErrorBody },
      detail: { summary: "Sign in to the portal with an access link" },
    },
  )
  .post(
    "/logout",
    async ({ cookie }) => {
      await deleteClientSession(cookie[CLIENT_COOKIE].value as string | undefined);
      cookie[CLIENT_COOKIE].remove();
      return { ok: true };
    },
    { detail: { summary: "Sign out of the portal" } },
  );

export const portalRoutes = new Elysia({ prefix: "/v1/portal", tags: ["portal"] })
  .use(portalSignIn)
  .use(clientContext)
  /** The signed-in client and their trainer; stamps last seen (at most hourly). */
  .get(
    "/me",
    async ({ clientId, permissions, status }) => {
      const [row] = await db
        .select({ id: clients.id, name: clients.name, trainerName: trainers.name, portalPermissions: clients.portalPermissions })
        .from(clients)
        .innerJoin(trainers, eq(trainers.id, clients.trainerId))
        .where(eq(clients.id, clientId));
      if (!row) return status(401, { error: "signed out" });
      const now = new Date();
      await db
        .update(clients)
        .set({ portalLastSeenAt: now })
        .where(
          and(
            eq(clients.id, clientId),
            or(isNull(clients.portalLastSeenAt), lt(clients.portalLastSeenAt, new Date(now.getTime() - SEEN_EVERY_MS))),
          ),
        );
      return {
        client: { id: row.id, name: row.name },
        trainer: { name: row.trainerName },
        // only once the trainer has set any: null (every client until then) keeps today's answer
        ...(row.portalPermissions != null ? { permissions } : {}),
      };
    },
    {
      response: {
        200: t.Object({
          client: t.Object({ id: t.String(), name: t.String() }),
          trainer: t.Object({ name: t.String() }),
          /** What the trainer lets this client see and do; absent = everything on. */
          permissions: t.Optional(PortalPermissionsModel.dto),
        }),
        401: ErrorBody,
      },
      detail: { summary: "The signed-in portal client" },
    },
  )
  /** The member's own portal settings: display units (language lives in the URL). */
  .get(
    "/settings",
    async ({ clientId }) => {
      const [row] = await db.select({ units: clients.displayUnits }).from(clients).where(eq(clients.id, clientId));
      return { units: displayUnitsOf(row?.units) };
    },
    {
      response: { 200: t.Object({ units: UnitsModel.dto }), 401: ErrorBody },
      detail: { summary: "The signed-in client's portal settings" },
    },
  )
  .put(
    "/settings",
    async ({ clientId, body, status }) => {
      const parsed = DisplayUnits.safeParse(body.units);
      if (!parsed.success) return status(422, { error: "invalid units", issues: z.treeifyError(parsed.error) });
      await db.update(clients).set({ displayUnits: parsed.data }).where(eq(clients.id, clientId));
      return { units: parsed.data };
    },
    {
      body: t.Object({ units: UnitsModel.body }),
      response: { 200: t.Object({ units: UnitsModel.dto }), 401: ErrorBody, 422: ErrorBody },
      detail: { summary: "Save the signed-in client's display units" },
    },
  )
  /** The active program's current week (and next, when planned) — a client-safe projection. */
  .get(
    "/week",
    async ({ clientId, permissions, query }) => {
      // the phone's date drives the week rollover; one that's off by more than a day is ignored.
      // Accepted: on the last day of a block week the phone's "tomorrow" (the ±1 day time-zone
      // slack) already shows the next block week as this week, even with `nextWeek` off — never
      // further (pinned in portal-permissions.test.ts)
      const today = portalToday(query.today, Date.now()) ?? portalToday(undefined, Date.now())!;
      return PortalWeekDto.parse(await loadPortalWeek(clientId, nowOfDate(today), { nextWeek: permissions.nextWeek }));
    },
    {
      query: t.Object({ today: t.Optional(t.String({ maxLength: 10 })) }),
      response: { 200: t.Unsafe<PortalWeekDto>(t.Any()), 401: ErrorBody },
      detail: { summary: "This week and next for the signed-in client" },
    },
  )
  /** The Progress tab: this week's cardio, recent cardio with the coach's feedback, one VO₂max trend. */
  .get(
    "/progress",
    async ({ clientId, query }) => {
      const today = portalToday(query.today, Date.now()) ?? portalToday(undefined, Date.now())!;
      // parsed through the allow-list: nothing beyond the DTO's fields leaves the server
      return PortalProgressDto.parse(await loadPortalProgress(clientId, nowOfDate(today), query.protocol));
    },
    {
      portal: "history",
      query: t.Object({ today: t.Optional(t.String({ maxLength: 10 })), protocol: t.Optional(oneOf(VO2_PROTOCOLS)) }),
      response: { 200: t.Unsafe<PortalProgressDto>(t.Any()), 401: ErrorBody, 403: ErrorBody },
      detail: { summary: "This week's cardio, recent cardio and a VO₂max trend for the signed-in client" },
    },
  )
  /** Log a session from the portal: this week or last week, dated today or earlier. */
  .post(
    "/logs",
    async ({ body, status, clientId, trainerId }) => {
      const parsed = PortalLogInput.safeParse(body);
      if (!parsed.success) return status(422, { error: "invalid log", issues: z.treeifyError(parsed.error) });
      const { today: asked, ...input } = parsed.data;
      // "today" is the phone's date (a day either way of the server's); an older app sends none,
      // and keeps the old day of slack
      const today = portalToday(asked, Date.now());
      if (!today) return status(422, { error: "check the date on your phone" });
      const latest = asked ? today : addDays(today, 1);
      const ctx = await portalWeekContext(clientId, nowOfDate(today));
      if (!ctx) return status(422, { error: "no active program" });
      if (!ctx.started) return status(422, { error: `your program starts on ${ctx.startDate}` });
      // this week's sessions, plus last week's as a grace window (a Sunday session remembered on Monday)
      const lastWeek = ctx.lastWeekSessionIds.has(input.programSessionId);
      if (!lastWeek && !ctx.currentSessionIds.has(input.programSessionId)) {
        // the coach took the session out, or started another program, while the form was open
        if (!findProgramSession(ctx.program.sessions, input.programSessionId)) return status(422, { error: "this session isn't in your program any more" });
        return status(422, { error: "only this week's and last week's sessions can be logged" });
      }
      if (input.date > latest) return status(422, { error: "date is in the future" });
      // never before the earliest week it may be logged in: an earlier date would move the block's anchor
      const earliest = lastWeek ? ctx.lastWeekStart! : ctx.startDate;
      if (input.date < earliest) return status(422, { error: lastWeek ? "date is before last week" : "date is before this week" });

      const result = await createSessionLog({
        trainerId,
        input: { ...input, clientId, programId: ctx.program.id },
        loggedBy: "client",
        replacePolicy: "own",
      });
      switch (result.outcome) {
        case "program_not_found":
        case "program_mismatch":
          return status(422, { error: "no active program" });
        case "unknown_exercises":
          return status(422, { error: "unknown exercises", ids: result.ids });
        case "not_yours": // never with the portal's own policy
          return status(403, { error: "not your log" });
        case "prep_sets":
          return status(422, { error: "movement prep is a checklist: log sets on main work only", ids: result.ids });
        case "invalid":
          return status(422, { error: "invalid log", issues: result.issues });
        case "conflict": {
          const { id, date, setCount, loggedBy } = result.existing;
          return status(409, { error: "already logged", existing: { id, date, setCount, loggedBy } });
        }
      }
      return status(201, {
        id: result.log.id,
        programSessionId: result.log.programSessionId,
        date: result.log.date,
        loggedBy: result.log.loggedBy,
      });
    },
    { portal: "log", body: t.Any(), detail: { summary: "Log a session as the signed-in client" } },
  )
  /** Undo: delete one of the client's own logs, while its session is in this week or last week's grace window.
   *  A trainer's log, or anyone else's, is a 404; an older week's own log is a 409. */
  .delete(
    "/logs/:id",
    async ({ params, query, status, clientId, trainerId }) => {
      const mine = and(eq(sessionLogs.id, params.id), eq(sessionLogs.clientId, clientId), eq(sessionLogs.loggedBy, "client"));
      const [own] = await db
        .select({ programId: sessionLogs.programId, programSessionId: sessionLogs.programSessionId })
        .from(sessionLogs)
        .where(mine);
      if (!own) return status(404, { error: "log not found" });
      const today = portalToday(query.today, Date.now()) ?? portalToday(undefined, Date.now())!;
      const ctx = await portalWeekContext(clientId, nowOfDate(today));
      const open =
        !!ctx &&
        own.programId === ctx.program.id &&
        !!own.programSessionId &&
        (ctx.currentSessionIds.has(own.programSessionId) || ctx.lastWeekSessionIds.has(own.programSessionId));
      if (!open) return status(409, { error: "only this week's and last week's logs can be removed" });
      if (!(await deleteSessionLog(trainerId, mine))) return status(404, { error: "log not found" });
      return status(204);
    },
    {
      portal: "log",
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      query: t.Object({ today: t.Optional(t.String({ maxLength: 10 })) }),
      detail: { summary: "Delete one of the client's own logs from this week or last" },
    },
  );
