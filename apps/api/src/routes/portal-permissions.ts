import { Elysia, t } from "elysia";
import { z } from "zod";
import { eq } from "drizzle-orm";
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
  async ({ params, body, status }) => {
    const parsed = PortalPermissions.safeParse(body);
    if (!parsed.success) return status(422, { error: "invalid portal permissions", issues: z.treeifyError(parsed.error) });
    const [client] = await db.select({ stored: clients.portalPermissions }).from(clients).where(eq(clients.id, params.id));
    if (!client) return status(404, { error: MEMBER_NOT_FOUND });
    // the full set is stored once a trainer changes anything; keys added later still default on
    const permissions = { ...portalPermissionsOf(client.stored), ...parsed.data };
    await db.update(clients).set({ portalPermissions: permissions }).where(eq(clients.id, params.id));
    return { permissions };
  },
  {
    params: t.Object({ id: t.String() }),
    body: PortalPermissionsModel.body,
    response: { 200: t.Object({ permissions: PortalPermissionsModel.dto }), 404: ErrorBody, 422: ErrorBody },
    detail: { summary: "Change what this client may see and do in the portal (any of log, nextWeek, history)" },
  },
);
