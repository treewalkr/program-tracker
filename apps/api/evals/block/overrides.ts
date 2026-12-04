import { UNPINNED, type EvalOverrides, type RawLogSession, type RawSet } from "../../src/lib/eval-overrides";

/**
 * Hand-written changes to the frozen block cases (owner's read, 2026-12-05),
 * applied by eval:freeze after the scrub so a re-freeze gives the same files.
 * Everything here is invented.
 *
 * - Tobin Arkwright (b6-ab, fill-ab): goal and limitation reworded, knee side
 *   made consistent everywhere (left).
 * - Mara Quillon (b6-same, b12-ab): the frozen log was test data (34 copies
 *   of one session on 2 dates). Replaced with ~8 weeks of her 3-day full-body
 *   program: loads in kg creeping up, RPEs moving, week 4 missed, two skipped
 *   exercises with short notes. No timed holds in it. Periodization set to
 *   match: the log runs to the end of her 6-week block.
 *
 * Each entry is pinned (`source`) to its real client by a hash prefix of the
 * client id, so a re-freeze that hands the invented names out differently
 * stops instead of putting Mara's log on Tobin.
 */

// --- Mara's log: per exercise, sets × reps and its load / RPE in each logged week (7 weeks; week 4 missed) ---
type Row = { name: string; sets: number; reps: number; kg: (number | null)[]; rpe: (number | null)[] };
const row = (name: string, sets: number, reps: number, kg: (number | null)[] | null, rpe: (number | null)[] | number | null): Row => ({
  name,
  sets,
  reps,
  kg: kg ?? Array(7).fill(null),
  rpe: Array.isArray(rpe) ? rpe : Array(7).fill(rpe),
});

const SQUAT_FOCUS: Row[] = [
  row("Medicine Ball Slam", 3, 5, [6, 6, 6, 8, 8, 8, 8], 6),
  row("Dumbbell Goblet Squat", 3, 10, [14, 16, 16, 16, 18, 18, 20], [7, 7, 8, 7.5, 7, 8, 8]),
  row("Barbell Romanian Deadlift", 3, 8, [30, 32.5, 35, 35, 37.5, 40, 40], [6, 7, 7, 7, 7, 7.5, 8]),
  row("Seated Cable Row", 3, 10, [30, 32.5, 32.5, 32.5, 35, 35, 37.5], [7, 7, 8, 7, 7, 8, 7.5]),
  row("Half-Kneeling Landmine Press", 3, 10, [10, 10, 12.5, 12.5, 12.5, 15, 15], [7, 7, 8, 7, 7, 8, 8]),
  row("Band Lateral Walk", 2, 12, null, null),
  row("Dead Bug", 3, 8, null, [6, 6, 5, 6, 6, 6, 5]),
];
const HINGE_FOCUS: Row[] = [
  row("Kettlebell Swing", 3, 12, [12, 12, 12, 16, 16, 16, 16], [6, 6, 7, 7, 6, 7, 7]),
  row("Trap Bar Deadlift", 4, 6, [50, 55, 60, 60, 62.5, 65, 67.5], [6, 7, 7, 7.5, 7, 8, 8]),
  row("Dumbbell Shoulder Press", 3, 8, [8, 8, 10, 10, 10, 10, 12], [7, 8, 7, 7, 7, 8, 8.5]),
  row("Lat Pulldown", 3, 10, [30, 32.5, 35, 35, 35, 37.5, 37.5], [7, 7, 8, 7, 7, 8, 7.5]),
  row("Glute Bridge", 2, 15, null, 5),
  row("Dumbbell Step-Up", 3, 10, [6, 6, 8, 8, 8, 10, 10], [7, 7, 8, 7, 7, 8, 8]),
  row("Pallof Press", 3, 10, [10, 10, 12.5, 12.5, 12.5, 15, 15], 6),
];
const PUSH_FOCUS: Row[] = [
  row("Medicine Ball Chest Pass", 3, 5, [4, 4, 4, 6, 6, 6, 6], 6),
  row("Dumbbell Bench Press", 3, 8, [12, 12, 14, 14, 14, 16, 16], [7, 8, 7, 7, 7, 8, 8]),
  row("Barbell Bent-Over Row", 3, 8, [25, 27.5, 27.5, 30, 30, 32.5, 32.5], [7, 7, 8, 7, 7, 7.5, 8]),
  row("Dumbbell Reverse Lunge", 3, 8, [6, 8, 8, 8, 10, 10, 10], [7, 7, 8, 7.5, 7, 8, 8]),
  row("Face Pull", 2, 15, [10, 10, 12.5, 12.5, 12.5, 12.5, 15], 6),
  row("Cossack Squat", 2, 6, null, [7, 7, 6, 7, 6, 6, 6]),
];

/** Mon / Wed / Fri of each logged week (2026-01-26 week missed). */
const WEEKS = [
  ["2026-01-05", "2026-01-07", "2026-01-09"],
  ["2026-01-12", "2026-01-14", "2026-01-16"],
  ["2026-01-19", "2026-01-21", "2026-01-23"],
  ["2026-02-02", "2026-02-04", "2026-02-06"],
  ["2026-02-09", "2026-02-11", "2026-02-13"],
  ["2026-02-16", "2026-02-18", "2026-02-20"],
  ["2026-02-23", "2026-02-25", "2026-02-27"],
];
const ENERGY = [
  [7, 6, 7],
  [8, 7, 7],
  [6, 7, 8],
  [5, 6, 7],
  [7, 8, 7],
  [8, 6, 7],
  [7, 7, 8],
];
const DAYS: [string, Row[]][] = [
  ["Session 1 (Full Body — Squat Focus)", SQUAT_FOCUS],
  ["Session 2 (Full Body — Hinge Focus)", HINGE_FOCUS],
  ["Session 3 (Full Body — Push Focus)", PUSH_FOCUS],
];
/** What wasn't done: [week index, day index, exercise] → sets logged, and the flag. */
const SKIPPED: { week: number; day: number; exercise: string; setsDone: number; reason: "time" | "equipment"; note: string }[] = [
  { week: 2, day: 0, exercise: "Band Lateral Walk", setsDone: 0, reason: "equipment", note: "Bands were in use." },
  { week: 5, day: 1, exercise: "Dumbbell Step-Up", setsDone: 1, reason: "time", note: "Short on time, finished early." },
];

/** The last set of three reads half a point harder. */
const setRpe = (rpe: number | null, i: number, n: number) => (rpe == null ? null : i === n - 1 && n >= 3 ? Math.min(10, rpe + 0.5) : rpe);

const MARA_LOG: RawLogSession[] = WEEKS.flatMap((dates, w) =>
  dates.map((date, d) => {
    const [session, rows] = DAYS[d];
    const skipped = SKIPPED.filter((s) => s.week === w && s.day === d);
    const sets: RawSet[] = rows.flatMap((r) => {
      const n = skipped.find((s) => s.exercise === r.name)?.setsDone ?? r.sets;
      return Array.from({ length: n }, (_, i): RawSet => [r.name, r.kg[w], r.reps, setRpe(r.rpe[w], i, r.sets)]);
    });
    return {
      date,
      session,
      energy: ENERGY[w][d],
      sets,
      flags: skipped.map((s) => ({ exercise: s.exercise, kind: "skipped" as const, reason: s.reason, note: s.note })),
    };
  }),
);

export const EVAL_OVERRIDES: EvalOverrides = {
  byClient: {
    "Tobin Arkwright": {
      source: "c914ec693b35",
      client: {
        goals: "Lose about 10 kg over the next few months.",
        limitations: "Left knee discomfort on deep bending.",
      },
      // The trainer's notes name the other knee: one side, everywhere.
      replace: [{ pattern: "\\bright(?=[\\s-]+knee)", flags: "gi", to: "left" }],
    },
    "Mara Quillon": {
      source: "751b3d73fdb3",
      log: MARA_LOG,
      timed: [],
      // As periodizationContext renders her program's week 6 (a deload).
      periodization: "week 6 of 6 · accumulation · this week's directive: deload · target overall volume -40%",
    },
  },
};
