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

/** Marks `trainerContext`'s resolver, so a check can tell which routes run behind it. */
export const TRAINER_CONTEXT = Symbol("trainer-context");

/** Whether a compiled route runs behind `trainerContext` (its resolver is in the route's hooks). */
export function underTrainerContext(route: { hooks: unknown }): boolean {
  const hooks = (route.hooks as { beforeHandle?: { fn?: Record<symbol, unknown> }[] }).beforeHandle ?? [];
  return hooks.some((h) => h.fn?.[TRAINER_CONTEXT] === true);
}

const isWriteMethod = (method: string) => !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());

/**
 * Writes that need no capability because they touch only the caller's own things, never the
 * account's: their feedback tickets and comments, email prefs, units, the generate page's weeks
 * choice, their own place in a team (leaving it). Every role holds them, assistants included. Anything else that writes behind
 * `trainerContext` must declare a capability (`assertWritesDeclared`).
 */
export const PERSONAL_WRITES: ReadonlySet<string> = new Set([
  "POST /v1/feedback/",
  "PATCH /v1/feedback/:id/content",
  "POST /v1/feedback/:id/comments",
  "PUT /v1/feedback/:id/comments/:cid/rating",
  "PUT /v1/feedback/:id/comments/:cid/fix-rating",
  "DELETE /v1/feedback/:id/comments/:cid/rating",
  "POST /v1/feedback/:id/seen",
  "PUT /v1/feedback/:id/mute",
  "DELETE /v1/feedback/:id/mute",
  "PATCH /v1/account/notifications",
  "PUT /v1/account/weeks-choice",
  "PUT /v1/account/units",
  // the person leaving a team they work in (4c): their own membership
  "DELETE /v1/team/membership",
]);

/**
 * Fails closed at boot: throws unless every write route behind `trainerContext` declares a
 * capability with `requires` or is listed in PERSONAL_WRITES. A new route can't ship open to
 * every team role (an assistant) by accident: the API refuses to start instead.
 */
export function assertWritesDeclared<T extends { routes: { method: string; path: string; hooks: unknown }[] }>(app: T): T {
  const open = app.routes
    .filter((r) => isWriteMethod(r.method) && underTrainerContext(r) && !declaredCapability(r))
    .map((r) => `${r.method} ${r.path}`)
    .filter((k) => !PERSONAL_WRITES.has(k));
  if (open.length) {
    throw new Error(`write routes that don't say who may call them (add { requires: "…" }, or list a personal one in PERSONAL_WRITES): ${open.join(", ")}`);
  }
  return app;
}

export { capabilitiesOf };
