import { status } from "elysia";
import type { PortalPermission, PortalPermissionSet } from "@pt/shared";

/**
 * Per-client portal permissions, enforced. The trainer sets them per client
 * (`clients.portal_permissions`, merged over the defaults by
 * `portalPermissionsOf` in @pt/shared); `clientContext` resolves them with the
 * session, from the same query, so a change applies on the client's next
 * request. Portal routes declare what they need with the `portal` macro
 * (`{ portal: "log" }`), the client-side twin of the trainer's `requires`.
 * `portal-permissions.test.ts` pins the route → permission map.
 */

/** What a refused route says — short and plain, so the portal can show it as is. */
export const PORTAL_REFUSED: Record<PortalPermission, string> = {
  log: "your coach logs your sessions for you",
  nextWeek: "your coach hasn't shared next week",
  history: "your coach hasn't shared your progress",
};

/**
 * The `portal` macro's beforeHandle: 403 unless this client's permissions
 * allow `perm`. Tagged with the permission so tests can read it off `app.routes`.
 */
export const requirePortalPermission = (perm: PortalPermission) =>
  Object.assign(
    ({ permissions }: { permissions?: PortalPermissionSet }) =>
      permissions?.[perm] ? undefined : status(403, { error: PORTAL_REFUSED[perm] }),
    { portalPermission: perm },
  );

/** The permission a compiled route declared with `portal`, or null. */
export function declaredPortalPermission(route: { hooks: unknown }): PortalPermission | null {
  const hooks = (route.hooks as { beforeHandle?: { fn?: { portalPermission?: PortalPermission } }[] }).beforeHandle ?? [];
  return hooks.find((h) => h.fn?.portalPermission)?.fn?.portalPermission ?? null;
}
