import { mainWork, type Blockable } from "./blocks";
import { isSkippedCardio } from "./cardio";
import type { CardioLog, SessionFlag, SkipReason } from "./domain";

/** What the skip rule reads of a log. */
export interface SkippableLog {
  kind?: string | null;
  cardio?: Pick<CardioLog, "skipped"> | null;
  /** Leave it out when the caller doesn't know the sets: a strength log then never reads as a skip. */
  sets?: readonly unknown[] | null;
  flags?: readonly Pick<SessionFlag, "kind" | "reason">[] | null;
}

/**
 * A log that says the session wasn't done: a cardio noted "didn't do it", or a strength session with
 * every exercise skipped (no sets, only its skip flags; `skipsWholeSession` is the rule for writing
 * one). It answers the session: neither missed nor open any more, and never counted as done.
 * `reasons`: why, each once, as far as they were given. Null = something was done.
 */
export function logSkip(log: SkippableLog): { reasons: SkipReason[] } | null {
  if (isSkippedCardio(log.cardio)) return { reasons: [log.cardio!.skipped!.reason] };
  if (log.kind === "cardio" || log.sets?.length !== 0) return null;
  const skips = (log.flags ?? []).filter((f) => f.kind === "skipped");
  return skips.length ? { reasons: [...new Set(skips.flatMap((f) => (f.reason ? [f.reason] : [])))] } : null;
}

export const isSkippedLog = (log: SkippableLog): boolean => logSkip(log) != null;

/** Every main-work exercise of the session carries a skip: the only way a strength log may hold no sets. */
export function skipsWholeSession(
  session: { kind?: string | null; exercises?: readonly (Blockable & { id: string })[] } | null | undefined,
  flags: readonly Pick<SessionFlag, "kind" | "programExerciseId">[] | null | undefined,
): boolean {
  const main = session && session.kind !== "cardio" ? mainWork(session.exercises ?? []) : [];
  const skipped = new Set((flags ?? []).flatMap((f) => (f.kind === "skipped" && f.programExerciseId ? [f.programExerciseId] : [])));
  return main.length > 0 && main.every((e) => skipped.has(e.id));
}
