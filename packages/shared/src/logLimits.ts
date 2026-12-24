import { z } from "zod";

/** Reps one logged set may hold. */
export const LOG_REPS_MAX = 200;
/** Seconds one logged set may hold, on a slot prescribed in seconds: the most a plan can prescribe. */
export const LOG_SECONDS_MAX = 3600;

/**
 * Sets over the rep limit that aren't timed (API and mock alike), as the issue tree a 422 carries
 * (the schema's own shape); null when all fit. `timedSlots` = the program's slots prescribed in seconds (`timedSlotIds`): the
 * slot decides, so a swap or an added set there still logs its seconds. The schema alone only knows
 * the seconds limit.
 */
export function repsLimitIssues(sets: readonly { programExerciseId?: string | null; reps: number }[], timedSlots: ReadonlySet<string>): unknown {
  const issues = sets.flatMap((s, i) =>
    s.reps > LOG_REPS_MAX && !(s.programExerciseId && timedSlots.has(s.programExerciseId))
      ? [{ code: "custom" as const, path: ["sets", i, "reps"], message: `a set holds up to ${LOG_REPS_MAX} reps; only an exercise prescribed in seconds takes up to ${LOG_SECONDS_MAX}`, input: s.reps }]
      : [],
  );
  return issues.length ? z.treeifyError(new z.ZodError(issues)) : null;
}
