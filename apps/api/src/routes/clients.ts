import { MEMBER_NOT_FOUND } from "../lib/messages";
import { Elysia, t } from "elysia";
import { and, eq, inArray, ne } from "drizzle-orm";
import { db, clients, programs, sessionLogs, type ClientRow } from "@pt/db";
import { trainerContext } from "../lib/trainer-context";
import { toProgramDto } from "./programs";
import { clientDto, trainerDeloadSettings } from "../lib/deload";
import { clientRoster } from "../lib/roster";
import { ClientModel } from "../models/clients";
import { ProgramModel } from "../models/programs";
import { ErrorBody } from "../models/shared";
import { deleteClientSessions, newPortalToken, portalLink } from "../lib/client-auth";
import { loadLogsWithSets } from "../lib/log-service";
import { featureFor } from "../lib/features";
import { PortalPermissionsModel } from "../models/portal-permissions";
import { portalPermissionsOf } from "@pt/shared";
import {
  birthDateError,
  startedOnError,
  DeloadSettings,
  DEFAULT_PAGE_LIMIT,
  PAGE_LIMITS,
  isPageLimit,
  ROSTER_SORTS,
  ROSTER_STATUSES,
} from "@pt/shared";

/** `""` is stored as NULL. */
const normEmail = <B extends { email?: string | null }>(body: B): B =>
  body.email === "" ? { ...body, email: null } : body;

/** Two emails as Google sign-in tells them apart: letter case and spaces around them don't count. */
const sameEmail = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** The latest calendar day anywhere right now (UTC+14), so a client's local "today" is never refused. */
const latestToday = () => new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10);

/** Why the body's dates are out of range, or null. */
const basicsError = (body: { birthDate?: string | null; startedOn?: string | null }): string | null => {
  const today = latestToday();
  return (
    (body.birthDate ? birthDateError(body.birthDate, today) : null) ??
    (body.startedOn ? startedOnError(body.startedOn, today) : null)
  );
};

/** A blank phone is stored as NULL; otherwise trimmed. */
const normPhone = <B extends { phone?: string | null }>(body: B): B =>
  typeof body.phone === "string" ? { ...body, phone: body.phone.trim() || null } : body;

/** The trainer's view of a client's portal access. */
const PortalStatus = t.Object({
  enabled: t.Boolean(),
  /** The personal access link; null while the portal is off, and whenever `maySeeLink` says no (it's a credential). */
  link: t.Nullable(t.String()),
  /** The client has signed in with Google at least once. */
  googleLinked: t.Boolean(),
  email: t.Nullable(t.String()),
  lastSeenAt: t.Nullable(t.Date()),
  permissions: PortalPermissionsModel.dto,
});

/**
 * The access link is a credential: it signs its holder in as the member. Only a role that may manage
 * the portal (clients.write) gets it, and never a "View as", Allow edits included — a copied link
 * would outlive the view.
 */
const maySeeLink = ({ can, impersonating }: { can: (cap: "clients.write") => boolean; impersonating: unknown }) =>
  !impersonating && can("clients.write");

/** `withLink`: this request's `maySeeLink`, on writes too. */
const portalStatus = (c: ClientRow, withLink: boolean) => ({
  enabled: c.portalEnabledAt != null,
  link: withLink && c.portalEnabledAt != null && c.portalToken ? portalLink(c.portalToken) : null,
  googleLinked: c.portalGoogleSub != null,
  email: c.email,
  lastSeenAt: c.portalLastSeenAt,
  permissions: portalPermissionsOf(c.portalPermissions),
});

/** Everything that switches a client's portal off. `deleteClientSessions` signs them out as well. */
const PORTAL_OFF = { portalEnabledAt: null, portalToken: null, portalGoogleSub: null } as const;

export const clientRoutes = new Elysia({ prefix: "/v1/clients", tags: ["clients"] })
  .use(trainerContext)
  .get("/", async ({ trainerId }) => {
    const rows = await db.select().from(clients).where(eq(clients.trainerId, trainerId));
    const mine = await trainerDeloadSettings(trainerId);
    return rows.map((c) => clientDto(c, mine));
  }, { response: t.Array(ClientModel.dto) })
  // Before "/:id", so "roster" is never read as a client id.
  .get(
    "/roster",
    ({ query, status, trainerId }) => {
      const limit = query.limit ?? DEFAULT_PAGE_LIMIT;
      if (!isPageLimit(limit)) return status(422, { error: `limit must be one of ${PAGE_LIMITS.join(", ")}` });
      return clientRoster(trainerId, {
        q: query.q,
        status: query.status ?? "all",
        sort: query.sort ?? "name",
        page: query.page ?? 1,
        limit,
      });
    },
    {
      query: t.Object({
        q: t.Optional(t.String({ maxLength: 100 })),
        status: t.Optional(t.UnionEnum(ROSTER_STATUSES)),
        sort: t.Optional(t.UnionEnum(ROSTER_SORTS)),
        page: t.Optional(t.Integer({ minimum: 1 })),
        // A literal union isn't coerced from the query string — checked against PAGE_LIMITS above.
        limit: t.Optional(t.Integer()),
      }),
      detail: { summary: "One page of the client roster with each client's training status" },
    }
  )
  // Before "/:id", so "overview" is never read as a client id.
  .get(
    "/overview",
    async ({ trainerId, can, impersonating }) => {
      const withLink = maySeeLink({ can, impersonating });
      const [rows, mine, portal] = await Promise.all([
        db.select().from(clients).where(and(eq(clients.trainerId, trainerId), ne(clients.status, "archived"))),
        trainerDeloadSettings(trainerId),
        // once per request: while this account's client portal is off, no row carries a link
        featureFor(trainerId, "client_portal"),
      ]);
      if (rows.length === 0) return [];
      const ids = rows.map((c) => c.id);
      const [active, logs] = await Promise.all([
        db
          .select()
          .from(programs)
          .where(and(inArray(programs.clientId, ids), eq(programs.status, "active"))),
        // Newest 200 per client, like GET /v1/logs/sessions?clientId= — block anchors read a program's first log.
        loadLogsWithSets({ scope: inArray(sessionLogs.clientId, ids), limit: 200, perClient: true }),
      ]);
      const current = new Map<string, (typeof active)[number]>();
      for (const p of active) if (p.clientId && !current.has(p.clientId)) current.set(p.clientId, p);
      const logsOf = Map.groupBy(logs, (l) => l.clientId);
      return rows.map((c) => {
        const program = current.get(c.id);
        return {
          client: clientDto(c, mine),
          currentProgram: program ? toProgramDto(program) : null,
          logs: logsOf.get(c.id) ?? [],
          portalEnabled: portal === "on" && c.portalEnabledAt != null,
          portalLink: portal === "on" ? portalStatus(c, withLink).link : null,
        };
      });
    },
    {
      response: t.Array(ClientModel.overview),
      detail: { summary: "The home overview: each member who isn't archived with their active program, newest logs and portal link" },
    }
  )
  .get(
    "/:id",
    async ({ params, status, trainerId }) => {
      const [client] = await db.select().from(clients).where(eq(clients.id, params.id));
      if (!client) return status(404, { error: MEMBER_NOT_FOUND });

      const activeProgram = await db
        .select()
        .from(programs)
        .where(eq(programs.clientId, client.id));
      const current = activeProgram.find((p) => p.status === "active") ?? null;

      return {
        client: clientDto(client, await trainerDeloadSettings(trainerId)),
        currentProgram: current ? toProgramDto(current) : null,
        programs: activeProgram.map(toProgramDto),
      };
    },
    {
      params: t.Object({ id: t.String() }),
      response: {
        200: t.Object({
          client: ClientModel.dto,
          currentProgram: t.Nullable(ProgramModel.dto),
          programs: t.Array(ProgramModel.dto),
        }),
        404: ErrorBody,
      },
    }
  )
  .post(
    "/",
    async ({ body, status, trainerId }) => {
      const invalid = basicsError(body);
      if (invalid) return status(422, { error: invalid });
      const [created] = await db
        .insert(clients)
        .values({ ...normPhone(normEmail(body)), trainerId })
        .returning();
      return status(201, clientDto(created, await trainerDeloadSettings(trainerId)));
    },
    {
      requires: "clients.write",
      body: ClientModel.create,
      response: { 201: ClientModel.dto, 422: ErrorBody },
    }
  )
  .patch(
    "/:id",
    async ({ params, body, status, trainerId }) => {
      const invalid = basicsError(body);
      if (invalid) return status(422, { error: invalid });
      const updated = await db.transaction(async (tx) => {
        const [before] = await tx
          .select({ status: clients.status, email: clients.email, googleSub: clients.portalGoogleSub })
          .from(clients)
          .where(eq(clients.id, params.id))
          .for("update");
        if (!before) return null;
        // Archiving is the delete: it also turns the portal off, in the same write — on the
        // change to archived only, so a later edit of an archived member leaves the portal alone.
        const archiving = body.status === "archived" && before.status !== "archived";
        // A new email means the linked Google account may be someone else's: it's unlinked and
        // signed out, so whoever holds the new email can link theirs. The portal and its link stay.
        const relink = before.googleSub != null && body.email !== undefined && !sameEmail(before.email, body.email);
        const [row] = await tx
          .update(clients)
          .set({ ...normPhone(normEmail(body)), ...(relink ? { portalGoogleSub: null } : {}), ...(archiving ? PORTAL_OFF : {}) })
          .where(eq(clients.id, params.id))
          .returning();
        if (archiving || relink) await deleteClientSessions(row.id, tx);
        return row;
      });
      if (!updated) return status(404, { error: MEMBER_NOT_FOUND });
      return clientDto(updated, await trainerDeloadSettings(trainerId));
    },
    {
      requires: "clients.write",
      params: t.Object({ id: t.String() }),
      body: ClientModel.update,
      response: { 200: ClientModel.dto, 404: ErrorBody, 422: ErrorBody },
      detail: { summary: "Edit a client; status archived also turns the client portal off, a new email unlinks their Google sign-in" },
    }
  )
  .put(
    "/:id/deload",
    async ({ params, body, status, trainerId }) => {
      const [updated] = await db.update(clients).set({ deloadSettings: body }).where(eq(clients.id, params.id)).returning();
      if (!updated) return status(404, { error: MEMBER_NOT_FOUND });
      return clientDto(updated, await trainerDeloadSettings(trainerId));
    },
    {
      requires: "clients.write",
      params: t.Object({ id: t.String() }),
      body: DeloadSettings,
      response: { 200: ClientModel.dto, 404: ErrorBody },
      detail: { summary: "Give this client their own deload rule" },
    }
  )
  .delete(
    "/:id/deload",
    async ({ params, status, trainerId }) => {
      const [updated] = await db.update(clients).set({ deloadSettings: null }).where(eq(clients.id, params.id)).returning();
      if (!updated) return status(404, { error: MEMBER_NOT_FOUND });
      return clientDto(updated, await trainerDeloadSettings(trainerId));
    },
    {
      requires: "clients.write",
      params: t.Object({ id: t.String() }),
      response: { 200: ClientModel.dto, 404: ErrorBody },
      detail: { summary: "Back to your default deload rule for this client" },
    }
  )
  .get(
    "/:id/portal",
    async ({ params, status, can, impersonating }) => {
      const [client] = await db.select().from(clients).where(eq(clients.id, params.id));
      if (!client) return status(404, { error: MEMBER_NOT_FOUND });
      return portalStatus(client, maySeeLink({ can, impersonating }));
    },
    {
      feature: "client_portal",
      params: t.Object({ id: t.String() }),
      response: { 200: PortalStatus, 404: ErrorBody },
      detail: { summary: "This client's portal access: on/off, the access link, Google and last seen" },
    }
  )
  .post(
    "/:id/portal",
    async ({ params, status, can, impersonating }) => {
      const [client] = await db.select().from(clients).where(eq(clients.id, params.id));
      if (!client) return status(404, { error: MEMBER_NOT_FOUND });
      const [updated] = await db
        .update(clients)
        .set({ portalEnabledAt: client.portalEnabledAt ?? new Date(), portalToken: client.portalToken ?? newPortalToken() })
        .where(eq(clients.id, params.id))
        .returning();
      return portalStatus(updated, maySeeLink({ can, impersonating }));
    },
    {
      feature: "client_portal",
      requires: "clients.write",
      params: t.Object({ id: t.String() }),
      response: { 200: PortalStatus, 404: ErrorBody },
      detail: { summary: "Turn the client portal on (creates the access link)" },
    }
  )
  .post(
    "/:id/portal/reset",
    async ({ params, status, can, impersonating }) => {
      const [updated] = await db
        .update(clients)
        .set({ portalToken: newPortalToken(), portalGoogleSub: null })
        .where(eq(clients.id, params.id))
        .returning();
      if (!updated) return status(404, { error: MEMBER_NOT_FOUND });
      await deleteClientSessions(updated.id);
      return portalStatus(updated, maySeeLink({ can, impersonating }));
    },
    {
      feature: "client_portal",
      requires: "clients.write",
      params: t.Object({ id: t.String() }),
      response: { 200: PortalStatus, 404: ErrorBody },
      detail: { summary: "New access link; the old one stops working, Google is unlinked and every portal session signs out" },
    }
  )
  .delete(
    "/:id/portal",
    async ({ params, status, can, impersonating }) => {
      const [updated] = await db
        .update(clients)
        .set(PORTAL_OFF)
        .where(eq(clients.id, params.id))
        .returning();
      if (!updated) return status(404, { error: MEMBER_NOT_FOUND });
      await deleteClientSessions(updated.id);
      return portalStatus(updated, maySeeLink({ can, impersonating }));
    },
    {
      requires: "clients.write",
      params: t.Object({ id: t.String() }),
      response: { 200: PortalStatus, 404: ErrorBody },
      detail: { summary: "Turn the client portal off and sign the client out" },
    }
  );
