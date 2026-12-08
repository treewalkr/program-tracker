import { z } from "zod";

/**
 * What a client may see and do in the portal, set by their trainer per client.
 * Stored as nullable jsonb `clients.portal_permissions`: null (every client
 * until a trainer changes something) means every permission on — today's
 * portal. A stored object may be partial; it is merged over the defaults, so a
 * permission added later needs no backfill. The API enforces; the web hides.
 */

export const PORTAL_PERMISSIONS = [
  /** Log a session, and remove their own log. */
  "log",
  /** See next week's plan. */
  "nextWeek",
  /** The Progress tab: recent cardio, the coach's feedback, the VO₂max trend. */
  "history",
] as const;
export type PortalPermission = (typeof PORTAL_PERMISSIONS)[number];

/** The full set, every key present — what the API sends and the web reads. */
export type PortalPermissionSet = Record<PortalPermission, boolean>;

/** A trainer's change (and what is stored): any subset of the permissions, nothing else. */
export const PortalPermissions = z
  .object({ log: z.boolean(), nextWeek: z.boolean(), history: z.boolean() } satisfies Record<PortalPermission, z.ZodBoolean>)
  .partial()
  .strict();
export type PortalPermissions = z.infer<typeof PortalPermissions>;

export const DEFAULT_PORTAL_PERMISSIONS: Readonly<PortalPermissionSet> = Object.freeze({ log: true, nextWeek: true, history: true });

export const isPortalPermission = (v: unknown): v is PortalPermission =>
  typeof v === "string" && (PORTAL_PERMISSIONS as readonly string[]).includes(v);

/**
 * The effective permissions for a stored value: each key a boolean is kept,
 * everything else (null, a missing key, a stray value) falls back to the
 * default. Never throws — an odd stored value can't lock a client out.
 * Only a literal `false` turns a permission off: a stored non-boolean
 * (`"no"`, `0`) reads as the default, on. The API only ever stores booleans
 * (the zod schema), so only a direct DB edit can produce one; pinned in
 * apps/api/src/portal-permissions.test.ts.
 */
export function portalPermissionsOf(stored: unknown): PortalPermissionSet {
  const out: PortalPermissionSet = { ...DEFAULT_PORTAL_PERMISSIONS };
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return out;
  for (const k of PORTAL_PERMISSIONS) {
    const v = (stored as Record<string, unknown>)[k];
    if (typeof v === "boolean") out[k] = v;
  }
  return out;
}

/** What the API says when it refuses a route the trainer turned off (403) — short and
 *  plain; the portal shows its own translated line for each. */
export const PORTAL_REFUSED: Readonly<Record<PortalPermission, string>> = {
  log: "your coach logs your sessions for you",
  nextWeek: "your coach hasn't shared next week",
  history: "your coach hasn't shared your progress",
};

/** The permission a failed portal call was refused for (a 403 with one of the lines above), or null. */
export function refusedPermission(err: unknown): PortalPermission | null {
  const e = err as { status?: unknown; message?: unknown } | null;
  if (e?.status !== 403) return null;
  return PORTAL_PERMISSIONS.find((k) => PORTAL_REFUSED[k] === e.message) ?? null;
}
