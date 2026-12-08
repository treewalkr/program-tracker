import { Elysia } from "elysia";
import type { PortalPermission } from "@pt/shared";
import { CLIENT_COOKIE, clientForToken } from "./client-auth";
import { requirePortalPermission } from "./portal-permissions";

/**
 * Who is calling from the client portal: `{ clientId, trainerId, permissions }`
 * from the `pt_client` cookie, or 401. Unlike `trainerContext` there is no
 * AUTH_DISABLED bypass — tests mint real client sessions. `permissions` are the
 * trainer's per-client portal permissions, merged over the defaults, read with
 * the session (no extra query).
 */
export const clientContext = new Elysia({ name: "client-context" })
  .resolve({ as: "scoped" }, async ({ cookie, status }) => {
    const client = await clientForToken(cookie[CLIENT_COOKIE]?.value as string | undefined);
    if (!client) return status(401, { error: "signed out" });
    return { clientId: client.clientId, trainerId: client.trainerId, permissions: client.permissions };
  })
  /** `{ portal: "log" }` on a route: 403 unless this client's trainer allows it (lib/portal-permissions). */
  .macro({ portal: (perm: PortalPermission) => ({ beforeHandle: requirePortalPermission(perm) }) });
