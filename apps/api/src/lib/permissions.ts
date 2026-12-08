import { status } from "elysia";
import {
  PLATFORM_CAPABILITIES,
  capabilitiesOf,
  isPlatformCapability,
  isPlatformRole,
  isTeamCapability,
  type Capability,
  type PlatformCapability,
  type PlatformRole,
} from "@pt/shared";

/**
 * The permission spine. The role → capability map lives in @pt/shared
 * (permissions.ts) so the web reads the same one; this file turns it into
 * request-time checks.
 *
 * - `roleOf`: ADMIN_EMAIL is always admin (break-glass), else the stored
 *   `trainers.platform_role`.
 * - `trainerContext` resolves `can(cap)` and `capabilities` per request: the
 *   signed-in actor's, none during a "view as trainer", all with AUTH_DISABLED.
 * - Routes declare what they need with the `requires` macro
 *   (`{ requires: "trainers.manage" }`), registered on `trainerContext`; the
 *   guard below is its beforeHandle. `permissions.test.ts` walks `app.routes`
 *   and fails when an admin route declares nothing.
 *
 * Teams add team capabilities (what a member may do in the account the request
 * works in) to the same `can`; `capabilities` stays platform-only.
 */

export type Can = (cap: Capability) => boolean;

export const ALL_CAPABILITIES: readonly PlatformCapability[] = PLATFORM_CAPABILITIES;

/** The actor's platform role: the env admin is always admin; an unknown stored value counts as none. */
export const roleOf = (isEnvAdmin: boolean, stored: string | null | undefined): PlatformRole | null =>
  isEnvAdmin ? "admin" : isPlatformRole(stored) ? stored : null;

export const canFrom =
  (capabilities: readonly Capability[]): Can =>
  (cap) =>
    capabilities.includes(cap);

/** The 403 body for a platform capability; the same words as before roles, so older web builds read it as they did. */
export const FORBIDDEN = { error: "admin only" } as const;
/** The 403 body for a team capability. */
export const ROLE_FORBIDDEN = { error: "your role can't do that" } as const;

/**
 * The `requires` macro's beforeHandle: 403 unless the request's `can` allows
 * `cap` (its body picked by the capability's family). Tagged with the capability
 * so tests can read it off `app.routes`.
 */
export const requireCapability = (cap: Capability) =>
  Object.assign(
    ({ can }: { can?: Can }) => (can?.(cap) ? undefined : status(403, isTeamCapability(cap) ? ROLE_FORBIDDEN : FORBIDDEN)),
    { capability: cap },
  );

/** The capability a compiled route declared with `requires`, or null. */
export function declaredCapability(route: { hooks: unknown }): Capability | null {
  const hooks = (route.hooks as { beforeHandle?: { fn?: { capability?: Capability } }[] }).beforeHandle ?? [];
  return hooks.find((h) => h.fn?.capability)?.fn?.capability ?? null;
}

/**
 * Fails closed at boot: throws unless every route on `app` declares a
 * **platform** capability with `requires`. Wrap a plugin whose routes are all
 * platform-only (`/v1/admin`), so a new route without one — or with a team
 * capability, which every team owner holds — stops the API from starting
 * instead of serving it to every role.
 */
export function assertDeclared<T extends { routes: { method: string; path: string; hooks: unknown }[] }>(app: T): T {
  const missing = app.routes.filter((r) => !declaredCapability(r)).map((r) => `${r.method} ${r.path}`);
  if (missing.length) throw new Error(`routes with no capability (add { requires: "…" }): ${missing.join(", ")}`);
  const team = app.routes.filter((r) => !isPlatformCapability(declaredCapability(r))).map((r) => `${r.method} ${r.path}`);
  if (team.length) throw new Error(`platform routes may only require a platform capability: ${team.join(", ")}`);
  return app;
}

export { capabilitiesOf };
