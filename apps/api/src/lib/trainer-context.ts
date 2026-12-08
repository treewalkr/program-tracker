import { Elysia, StatusMap } from "elysia";
import { db, impersonationWrites } from "@pt/db";
import { SESSION_COOKIE, authDisabled, resolveSession, viewWritable } from "./auth";
import type { PlatformCapability, PlatformRole, TrainerFeature } from "@pt/shared";
import { requireFeature } from "./features";
import { foreignReference } from "./ownership";
import { ALL_CAPABILITIES, canFrom, requireCapability } from "./permissions";
import { getDefaultTrainerId } from "./trainer";

/** A live "view as trainer" on this request. */
export interface Impersonating {
  /** The trainer whose account is being viewed (= `trainerId`). */
  trainerId: string;
  trainerName: string;
  impersonationId: string | null;
  ticketId: string | null;
  until: Date;
  /** Allow edits is on: writes go through and are recorded. */
  writable: boolean;
}

const READS = new Set(["GET", "HEAD", "OPTIONS"]);
export const isWrite = (method: string) => !READS.has(method.toUpperCase());

/** Requests made during a view with Allow edits on, for the write record. */
const unlockedViews = new WeakMap<Request, Impersonating>();

/** "Kai Tan" → "Kai" — what the read-only message and the Allow-edits confirm use. */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * Who is calling. Every route module `.use()`s this so handlers get a typed
 * `trainerId`; Elysia dedupes it, so it runs once per request.
 *
 * - three ids: `trainerId` = the account the request reads and writes;
 *   `personId` = whose app this is (the signed-in person, or the viewed trainer
 *   during a view) — personal data (feedback, email prefs, units, "who did it"
 *   stamps) uses it; `actorId` = the human at the keyboard (audit only). For a
 *   solo trainer all three are equal.
 * - no live session → 401
 * - any id in the request owned by another trainer → 404
 * - platform rights: `can(cap)` and `capabilities` are the signed-in actor's
 *   (lib/permissions); `isAdmin` = a full admin, kept for older callers.
 *   Routes declare theirs with `{ requires: "<capability>" }` (the macro below).
 * - per-trainer features: a route declares `{ feature: "<name>" }` and answers
 *   404 while it is off for `trainerId` (may combine with `requires`).
 * - the admin viewing as a trainer: `trainerId` is that trainer, `actorId` the
 *   admin, no platform rights (`can` is false for everything, `isAdmin` false:
 *   they see the trainer's app), and writes answer 403 unless Allow edits is
 *   on — then each one is recorded in `impersonation_writes`. The view's stop /
 *   allow-edits / lock routes live under /v1/auth, outside this guard.
 *
 * AUTH_DISABLED=true (tests, local hacking) acts as the oldest trainer, as admin.
 */
export const trainerContext = new Elysia({ name: "trainer-context" })
  .resolve({ as: "scoped" }, async ({ cookie, status, route, params, query, body, request }) => {
    let trainerId: string;
    let actorId: string;
    let platformRole: PlatformRole | null = null;
    let capabilities: readonly PlatformCapability[] = [];
    let impersonating: Impersonating | null = null;
    if (authDisabled()) {
      trainerId = actorId = await getDefaultTrainerId();
      platformRole = "admin";
      capabilities = ALL_CAPABILITIES;
    } else {
      const session = await resolveSession(cookie[SESSION_COOKIE]?.value as string | undefined);
      if (!session) return status(401, { error: "signed out" });
      actorId = session.actor.id;
      if (session.view && !session.ended) {
        const { view } = session;
        trainerId = view.trainer.id;
        impersonating = {
          trainerId,
          trainerName: view.trainer.name,
          impersonationId: view.impersonationId,
          ticketId: view.ticket?.id ?? null,
          until: view.until,
          writable: viewWritable(view),
        };
        if (impersonating.writable) unlockedViews.set(request, impersonating);
        if (isWrite(request.method) && !impersonating.writable) {
          return status(403, { error: `read-only while viewing as ${firstName(view.trainer.name)}` });
        }
      } else {
        trainerId = session.actor.id;
        platformRole = session.actor.platformRole;
        capabilities = session.actor.capabilities;
      }
    }
    const missing = await foreignReference(trainerId, { route, params, query, body });
    if (missing) return status(404, { error: missing });
    const isAdmin = platformRole === "admin";
    // whose app this is: the viewed trainer during a view, else the signed-in person
    const personId = impersonating ? impersonating.trainerId : actorId;
    return { trainerId, personId, actorId, isAdmin, platformRole, capabilities, can: canFrom(capabilities), impersonating };
  })
  /** `{ requires: "trainers.manage" }` on a route: 403 unless this request `can` do that. */
  .macro({ requires: (cap: PlatformCapability) => ({ beforeHandle: requireCapability(cap) }) })
  /**
   * `{ feature: "imports" }` on a route: 404 while that feature is off for this
   * account (lib/features: env kill → the trainer's override → the global value).
   * Resolved on `trainerId`, so during a view it is the viewed trainer's; only
   * routes that declare one pay the read.
   */
  .macro({ feature: (f: TrainerFeature) => ({ beforeHandle: requireFeature(f) }) })
  // Allow edits: every write made during the view is recorded — what and when, never the body.
  .onAfterResponse({ as: "scoped" }, (ctx) => {
    // from the map, not ctx: a write the guard itself refused (a foreign id → 404) is recorded too
    const acting = unlockedViews.get(ctx.request);
    if (!acting?.writable || !acting.impersonationId || !ctx.route || !isWrite(ctx.request.method)) return;
    const raw = ctx.set.status;
    const code = typeof raw === "number" ? raw : ((raw && StatusMap[raw as keyof typeof StatusMap]) ?? 200);
    const p = db
      .insert(impersonationWrites)
      .values({ impersonationId: acting.impersonationId, method: ctx.request.method, route: ctx.route, status: code })
      .then(() => undefined)
      .catch((err) => console.error(`impersonation write log: ${(err as Error).message}`))
      .finally(() => inFlight.delete(p));
    inFlight.add(p);
  });

const inFlight = new Set<Promise<void>>();
/** Tests: wait for the write records started so far (after-response hooks run after the response). */
export async function settleImpersonationWrites(): Promise<void> {
  // A hook can start a beat after the caller has its response (a slow CI runner): wait until
  // no record is in flight for three ticks in a row, not just one.
  for (let quiet = 0; quiet < 3; ) {
    await new Promise((r) => setTimeout(r, 10));
    if (inFlight.size) {
      quiet = 0;
      await Promise.all([...inFlight]);
    } else quiet++;
  }
}
