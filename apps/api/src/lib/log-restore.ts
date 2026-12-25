import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { ReplacedLog } from "./log-service";

/**
 * Undo after Replace: the removed log's row is gone, so the browser has to hand it back, and an
 * ordinary save must never say "the member logged this". So the server signs the whole log when
 * a Replace returns it, and Undo writes back exactly what the signature covers — who logged and
 * entered it, duration, "as planned" marks, review and prescription snapshot included. The rest
 * of the request body is not read.
 */

/** Undo is offered for 10 seconds; an hour covers a phone that slept in between. */
const RESTORE_MS = 60 * 60_000;

/** A key of its own, derived from a secret the server already has, so an Undo survives a restart
 *  or a deploy. Without one (local, tests) it lasts as long as the process. */
const KEY = createHmac("sha256", process.env.GOOGLE_CLIENT_SECRET || randomBytes(32)).update("session-log-restore:v1").digest();

const sign = (payload: string) => createHmac("sha256", KEY).update(payload).digest();

/** The removed log as a signed text only this account can hand back. */
export function sealLog(trainerId: string, log: ReplacedLog, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ trainerId, until: now + RESTORE_MS, log })).toString("base64url");
  return `${payload}.${sign(payload).toString("base64url")}`;
}

/** The log a seal covers; null when it was changed, belongs to another account or is too old. */
export function openSealedLog(trainerId: string, sealed: string, now = Date.now()): ReplacedLog | null {
  const [payload, mac, ...rest] = sealed.split(".");
  if (!payload || !mac || rest.length > 0) return null;
  const given = Buffer.from(mac, "base64url");
  const expected = sign(payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const { trainerId: owner, until, log } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  if (owner !== trainerId || now > until) return null;
  // JSON turned the timestamps into text
  return {
    ...log,
    createdAt: new Date(log.createdAt),
    reviewedAt: log.reviewedAt ? new Date(log.reviewedAt) : null,
    sets: log.sets.map((s: ReplacedLog["sets"][number]) => ({ ...s, createdAt: new Date(s.createdAt) })),
  };
}
