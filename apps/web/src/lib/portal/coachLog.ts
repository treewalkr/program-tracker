import type { PortalLogEntry, PortalLoggedSet, PortalSession, SkipReason } from "@pt/shared";

/** One exercise of a coach's log, as the member reads it back. */
export interface CoachLogLine {
  key: string;
  /** The exercise its sets were done with; null = sets the coach added outside the plan, from an API that doesn't name them. */
  name: string | null;
  sets: PortalLoggedSet[];
  /** Prescribed in seconds (a hold, an erg interval): each set's reps are seconds. A set that says so itself wins (`PortalLoggedSet.timed`). */
  timed: boolean;
  /** Takes no load: a set with no kg is bodyweight ("BW × 12"); on any other move it's reps only. */
  bodyweight: boolean;
  /** The coach marked it skipped (with the reason when given). */
  skipped: { reason: SkipReason | null } | null;
}

/**
 * A coach's log laid out on the session: each planned exercise in order with what was logged on it
 * (or its skip), then any sets added outside the plan or on an exercise since removed. Sets go by the
 * exercise they were done with, which isn't the slot's when the coach swapped it that day, or since.
 * Movement prep logs no sets, so it isn't listed.
 */
export function coachLogLines(session: Pick<PortalSession, "exercises">, entry: Pick<PortalLogEntry, "sets" | "flags" | "exerciseNames">): CoachLogLine[] {
  const main = session.exercises.filter((e) => e.block !== "prep");
  const slotIds = new Set(main.map((e) => e.id));
  const bySet = (a: PortalLoggedSet, b: PortalLoggedSet) => a.setNumber - b.setNumber;
  const nameOf = (exerciseId: string) => entry.exerciseNames?.[exerciseId];
  const lines: CoachLogLine[] = main.flatMap((e) => {
    const flag = entry.flags?.find((f) => f.kind === "skipped" && (f.programExerciseId === e.id || (f.programExerciseId == null && f.exerciseId === e.exerciseId)));
    const line = (did: string, sets: PortalLoggedSet[]): CoachLogLine => {
      // an older API names no other exercise: the slot's, as before
      const own = did === e.exerciseId || !nameOf(did);
      return {
        key: own ? e.id : `${e.id}:${did}`,
        name: own ? e.exerciseName : nameOf(did)!,
        sets: sets.sort(bySet),
        // the log page's rule: every prescribed set in seconds
        timed: own && e.prescribedSets.length > 0 && e.prescribedSets.every((s) => s.durationSeconds != null),
        bodyweight: own && (e.bodyweight ?? false),
        skipped: flag ? { reason: flag.reason ?? null } : null,
      };
    };
    const done = Map.groupBy(entry.sets.filter((s) => s.programExerciseId === e.id), (s) => (nameOf(s.exerciseId) ? s.exerciseId : e.exerciseId));
    return done.size ? [...done].map(([did, sets]) => line(did, sets)) : [line(flag?.exerciseId ?? e.exerciseId, [])];
  });
  const extra = Map.groupBy(entry.sets.filter((s) => s.programExerciseId == null || !slotIds.has(s.programExerciseId)), (s) => (nameOf(s.exerciseId) ? s.exerciseId : null));
  for (const [did, sets] of extra) lines.push({ key: did ? `extra:${did}` : "extra", name: did && nameOf(did)!, sets: sets.sort(bySet), timed: false, bodyweight: false, skipped: null });
  return lines;
}
