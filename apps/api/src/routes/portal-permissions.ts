import { Elysia, t } from "elysia";
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { clients, db } from "@pt/db";
import { PortalPermissions, portalPermissionsOf } from "@pt/shared";
import { MEMBER_NOT_FOUND } from "../lib/messages";
import { trainerContext } from "../lib/trainer-context";
import { ErrorBody } from "../models/shared";
import { PortalPermissionsModel } from "../models/portal-permissions";

/**
 * The trainer sets what one client may see and do in the portal (log,
 * nextWeek, history) — part of the client's portal controls; reading them is
 * `GET /v1/clients/:id/portal` (`permissions`). A change applies to the
 * client's live sessions on their next request: no sign-out, no turning the
 * portal off and on. Kept across off/on, so a trainer's choice isn't lost.
 * The client id is checked by the ownership guard (`/v1/clients/:id` → 404),
 * and a "view as trainer" stays read-only (403) like every write.
 */
export const portalPermissionRoutes = new Elysia({ prefix: "/v1/clients", tags: ["clients"] }).use(trainerContext).patch(
  "/:id/portal/permissions",
  async ({ params, body, status, trainerId }) => {
    const parsed = PortalPermissions.safeParse(body);
    if (!parsed.success) return status(422, { error: "invalid portal permissions", issues: z.treeifyError(parsed.error) });
    // One statement: the change merges into what's stored inside Postgres, so two switches
    // flipped at once both stick (a read-then-write here lost one). Keys never set stay
    // absent and keep defaulting on. Scoped to the trainer as well as the ownership guard.
    const [row] = await db
      .update(clients)
      .set({ portalPermissions: sql`coalesce(case when jsonb_typeof(${clients.portalPermissions}) = 'object' then ${clients.portalPermissions} end, '{}'::jsonb) || ${JSON.stringify(parsed.data)}::jsonb` })
      .where(and(eq(clients.id, params.id), eq(clients.trainerId, trainerId)))
      .returning({ stored: clients.portalPermissions });
    if (!row) return status(404, { error: MEMBER_NOT_FOUND });
    return { permissions: portalPermissionsOf(row.stored) };
  },
  {
    // part of the portal controls: gone with them while the trainer's client portal is off
    feature: "client_portal",
    requires: "clients.write",
    params: t.Object({ id: t.String() }),
    body: PortalPermissionsModel.body,
    response: { 200: t.Object({ permissions: PortalPermissionsModel.dto }), 404: ErrorBody, 422: ErrorBody },
    detail: { summary: "Change what this client may see and do in the portal (any of log, nextWeek, history)" },
  },
);
