import { isPrep } from "./blocks";
import { isSkippedLog, type SkippableLog } from "./skips";
import { estimate1rm } from "./domain";
import type { CardioLog, LoggedBy, Phasing, Readiness, SessionFlag, ProgramWeek, SetType, WeekDirective, WeekTarget } from "./domain";

/**
 * Block pulse: weekly volume & intensity computed from logged working + back-off sets.
 * Pure functions over (program, logs) — same pattern as the signal engine.
 * Web DTOs and API rows both fit the minimal input shapes structurally.
 */

export interface SignalProgram {
  id: string;
  clientId: string | null;
  name: string;
  status: string;
  weeks: ProgramWeek[];
  activatedAt?: string | null;
  /** The day Week 1 starts (YYYY-MM-DD), set on activation or later; null/absent = legacy anchor. */
  startsOn?: string | null;
  createdAt: string;
  phasing?: Phasing | null;
}

export interface SignalLogSet {
  exerciseId: string;
  /** The program slot it was logged against; tells a hold when the exercise was swapped (`timedSetTest`). */
  programExerciseId?: string | null;
  type: SetType;
  weightKg?: number | null;
  reps: number;
  rpe?: number | null;
  /** Saved untouched from the prescription (a portal one-tap save): counts as volume,
   *  but its reps and RPE are not evidence for fatigue or stall rules. */
  asPlanned?: boolean;
}

export interface SignalLog {
  programId: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
  /** "exercises" (default) or "cardio" — cardio logs carry no sets. */
  kind?: string;
  /** Cardio actuals when kind is "cardio". */
  cardio?: CardioLog | null;
  sets: SignalLogSet[];
  /** Per-exercise flags (pain, technique, skipped) the trainer set on the log. */
  flags?: SessionFlag[] | null;
  /** Perceived energy 1–10 and pre-session sleep / soreness 1–5, when rated. */
  perceivedEnergy?: number | null;
  readiness?: Readiness | null;
  /** The log's note, and who wrote the log (a client's note goes to the coach). */
  notes?: string | null;
  loggedBy?: LoggedBy;
  /** The log's id and its session's name, when the caller has them (client-log signal). */
  id?: string;
  sessionName?: string | null;
  /** The program session it was logged against; null/absent = freestyle (see `blockWeekOfLog`). */
  programSessionId?: string | null;
}

export interface WeekMetrics {
  week: number;
  /** Directive from the program's periodization scheme, when present. */
  directive: WeekDirective | null;
  /** Target from phasing.weeks[w].target ?? null */
  target: WeekTarget | null;
  /** Σ kg × reps of working + back-off sets with a load. Bodyweight work counts in
   *  sets/reps only; timed holds count in sets and RPE only. */
  overallVolume: number;
  sets: number;
  reps: number;
  avgRpe: number | null;
  /** Best e1RM of the week's top lift (max of `e1rmByExercise`). */
  bestE1rm: number;
  /** Best e1RM per exercise this week (loaded, non-timed sets only). */
  e1rmByExercise: Record<string, number>;
  /** Exercise behind `bestE1rm`; null when nothing loaded was logged. */
  topE1rmExerciseId: string | null;
  /** % change vs previous logged week (in A/B blocks: the last logged week with the same letter). */
  overallVolumeDelta: number | null;
  /** % change of Σ reps */
  repsDelta: number | null;
  /** % change of the top lift's e1RM vs the same lift's previous week. */
  e1rmDelta: number | null;
  /** Actual % on the target's metric */
  targetDelta: number | null;
  /** Decision 8: met when actual satisfies target */
  targetMet: boolean | null;
  /** True when the week has no logs yet (future or missed). */
  plannedOnly: boolean;
}

/** The runtime-local calendar day of a timestamp (activation, creation); a bare date stays as is.
 *  A block activated Mon 01:30 in Bangkok starts on Monday, not on Sunday (its UTC day). */
function localDayOf(ts: string): string {
  if (ts.length <= 10) return ts;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? localDateOf(ms) : ts.slice(0, 10);
}

/** Block anchor (YYYY-MM-DD): the program's `startsOn` (the day Week 1 starts) when set.
 *  Legacy rule for programs without one: the earlier of the activation day and the
 *  program's first log (logs backfilled before activation belong to the block),
 *  else the creation day — local calendar days, like every other date here. Every
 *  block-week window — pulse, week summary, signals, adherence, the overview grid —
 *  derives from this one date. */
export function blockAnchorDate(program: SignalProgram, logs: SignalLog[]): string {
  if (program.startsOn) return program.startsOn.slice(0, 10);
  const firstLog = logs
    .filter((l) => l.programId === program.id)
    .map((l) => l.date.slice(0, 10))
    .sort()[0];
  const activated = program.activatedAt ? localDayOf(program.activatedAt) : null;
  if (firstLog && (!activated || firstLog < activated)) return firstLog;
  return activated ?? firstLog ?? localDayOf(program.createdAt);
}

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY_MS;

/**
 * First day the block is tracked: the later of the anchor and the earlier of
 * the activation day and the first log. Weeks before it (a start date moved
 * into the past) are "before tracking": never missed, not counted in adherence.
 * Equals the anchor for every program without a `startsOn`, and for one that
 * starts on or after its activation.
 */
export function trackingStartDate(program: SignalProgram, logs: SignalLog[]): string {
  const anchor = blockAnchorDate(program, logs).slice(0, 10);
  const firstLog = logs
    .filter((l) => l.programId === program.id)
    .map((l) => l.date.slice(0, 10))
    .sort()[0];
  const activated = program.activatedAt ? localDayOf(program.activatedAt) : null;
  const began = [activated, firstLog].filter((d): d is string => d != null).sort()[0];
  return began && began > anchor ? began : anchor;
}

/** Runtime-local calendar date (YYYY-MM-DD) of an epoch-ms instant. */
export function localDateOf(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Whole calendar days from the block anchor's day to `date`'s day. */
export function blockDayOfDate(program: SignalProgram, logs: SignalLog[], date: string): number {
  return dayNumber(date) - dayNumber(blockAnchorDate(program, logs));
}

/** 1-indexed block week of a calendar date (YYYY-MM-DD or ISO timestamp).
 *  Week 1 starts on the anchor's day; dates before it clamp to week 1. */
export function blockWeekOfDate(program: SignalProgram, logs: SignalLog[], date: string): number {
  return Math.max(1, Math.floor(blockDayOfDate(program, logs, date) / 7) + 1);
}

/** Each session's week in the program, by session id. An id written in more than one week
 *  (a copy that kept its ids) is left out: a log naming it counts by its date, no guess. */
export function sessionWeeks(program: Pick<SignalProgram, "weeks">): Map<string, number> {
  const out = new Map<string, number>();
  const reused = new Set<string>();
  for (const w of program.weeks ?? []) {
    for (const s of w.sessions ?? []) {
      if (out.has(s.id) && out.get(s.id) !== w.week) reused.add(s.id);
      else out.set(s.id, w.week);
    }
  }
  for (const id of reused) out.delete(id);
  return out;
}

type WeekLog = Pick<SignalLog, "programId" | "date" | "programSessionId" | "id"> & SkippableLog;

/** What `blockWeekOfLog` reads about a program's logs — build it once per call site. */
export interface LogWeekIndex {
  /** Session id → its week (`sessionWeeks`). */
  weekOfSession: Map<string, number>;
  /** Session id → its earliest log in this program (by date, then list order); one noted as not done only when there is no other. */
  firstLog: Map<string, WeekLog>;
  /** The last day a make-up still counts for its session's week: the block's last day plus
   *  one grace week. Null when the block's length is unknown. */
  lastMakeUpDay: string | null;
}

export function logWeekIndex(program: SignalProgram, logs: readonly WeekLog[]): LogWeekIndex {
  const firstLog = new Map<string, WeekLog>();
  for (const l of logs) {
    if (l.programId !== program.id || !l.programSessionId) continue;
    const seen = firstLog.get(l.programSessionId);
    const done = !isSkippedLog(l);
    const seenDone = seen ? !isSkippedLog(seen) : false;
    if (!seen || (done !== seenDone ? done : l.date.slice(0, 10) < seen.date.slice(0, 10))) firstLog.set(l.programSessionId, l);
  }
  const length = blockLength(program);
  const anchor = blockAnchorDate(program, logs as SignalLog[]).slice(0, 10);
  return { weekOfSession: sessionWeeks(program), firstLog, lastMakeUpDay: length > 0 ? addDaysIso(anchor, 7 * (length + 1) - 1) : null };
}

/**
 * The block week a log counts for: the block week of its date, except a make-up — the first
 * log of an earlier week's session (Week 1's Friday done on Monday of Week 2), dated no later
 * than one week after the block's last day — counts for that session's week. Everything else
 * counts by date: a repeat of a session already logged, a make-up later than that, a log naming
 * a later week's session (the wrong week picked, F08), freestyle logs. Pass `index`
 * (`logWeekIndex(program, logs)`, from the same list `log` comes from) when calling it in a loop.
 */
export function blockWeekOfLog(
  program: SignalProgram,
  logs: SignalLog[],
  log: WeekLog,
  index: LogWeekIndex = logWeekIndex(program, logs),
): number {
  const dated = blockWeekOfDate(program, logs, log.date);
  const sid = log.programId === program.id ? log.programSessionId : null;
  const own = sid ? index.weekOfSession.get(sid) : undefined;
  if (own === undefined || own >= dated) return dated;
  const first = index.firstLog.get(sid!);
  const isFirst = first === log || (log.id != null && first?.id === log.id);
  const inGrace = index.lastMakeUpDay != null && log.date.slice(0, 10) <= index.lastMakeUpDay;
  return isFirst && inGrace ? own : dated;
}

/** Whole calendar days since the block anchor, up to today (runtime-local). */
export function daysIntoBlock(
  program: SignalProgram,
  logs: SignalLog[],
  now = Date.now()
): number {
  return blockDayOfDate(program, logs, localDateOf(now));
}

/** Whole calendar days since tracking started (`trackingStartDate`), up to today (runtime-local). */
export function daysTracked(program: SignalProgram, logs: SignalLog[], now = Date.now()): number {
  return dayNumber(localDateOf(now)) - dayNumber(trackingStartDate(program, logs));
}

/** 1-indexed block week containing today — same buckets as the logs. */
export function weekOf(program: SignalProgram, logs: SignalLog[], now = Date.now()): number {
  return blockWeekOfDate(program, logs, localDateOf(now));
}

/** How a block-plan line names a block that has ended, in the AI prompt and the trainer's
 *  Generate / plan pages alike — never "week 9 of 8". */
export function blockEndedWords(weeks: number): string {
  return `block ended (ran ${weeks} weeks)`;
}

/** The block's length in weeks: the weeks written in the program. The block plan's
 *  `plannedWeeks` is only its own row count. A program read without its weeks (a thin
 *  projection, some tests) falls back to the plan's count; 0 = unknown. */
export function blockLength(p: { weeks?: readonly unknown[] | null; phasing?: { plannedWeeks: number } | null }): number {
  const written = p.weeks?.length ?? 0;
  return written > 0 ? written : (p.phasing?.plannedWeeks ?? 0);
}

export type BlockState = "upcoming" | "running" | "ended";

export interface BlockPosition {
  /** Block week containing today, 1-based, not clamped: keeps counting after the last week. */
  week: number;
  /** blockLength(program). */
  weeks: number;
  /** upcoming: Week 1 hasn't started. ended: today is after the last written week's last day. */
  state: BlockState;
  /** `week` clamped to 1..weeks: the week to show when one must be shown. */
  shownWeek: number;
  /** Week 1's first day (the anchor) and the last written week's last day; endsOn null when weeks is 0. */
  startsOn: string;
  endsOn: string | null;
}

/** Where today falls in the block: the one place that decides "upcoming / running / ended". */
export function blockPosition(program: SignalProgram, logs: SignalLog[], now = Date.now()): BlockPosition {
  const weeks = blockLength(program);
  const startsOn = blockAnchorDate(program, logs).slice(0, 10);
  const day = daysIntoBlock(program, logs, now);
  const week = weekOf(program, logs, now);
  const state: BlockState = day < 0 ? "upcoming" : weeks > 0 && week > weeks ? "ended" : "running";
  return {
    week,
    weeks,
    state,
    shownWeek: weeks > 0 ? Math.min(week, weeks) : week,
    startsOn,
    endsOn: weeks > 0 ? addDaysIso(startsOn, 7 * weeks - 1) : null,
  };
}

/** Exercises the program marks as its main lifts (role power or primary, in
 *  main work); null when no exercise carries one of those roles. */
export function mainLiftIds(program: Pick<SignalProgram, "weeks">): Set<string> | null {
  const ids = new Set<string>();
  for (const w of program.weeks ?? []) {
    for (const s of w.sessions ?? []) {
      for (const e of s.exercises ?? []) {
        if ((e.role === "power" || e.role === "primary") && !isPrep(e)) ids.add(e.exerciseId);
      }
    }
  }
  return ids.size > 0 ? ids : null;
}

/**
 * Exercises this program prescribes as timed holds. Logged sets carry no
 * duration field, so their `reps` are seconds: they count as hard sets (and
 * their RPE counts), but never toward reps, tonnage, or e1RM.
 */
export function timedExerciseIds(program: Pick<SignalProgram, "weeks">): Set<string> {
  const ids = new Set<string>();
  for (const w of program.weeks ?? []) {
    for (const s of w.sessions ?? []) {
      for (const e of s.exercises ?? []) {
        if (e.prescribedSets.some((ps) => ps.durationSeconds != null)) ids.add(e.exerciseId);
      }
    }
  }
  return ids;
}

/** Program-exercise (slot) ids prescribed as timed holds: a set logged against one is
 *  in seconds even when the logger swapped in an exercise the program doesn't list. */
export function timedSlotIds(program: Pick<SignalProgram, "weeks">): Set<string> {
  const ids = new Set<string>();
  for (const w of program.weeks ?? []) {
    for (const s of w.sessions ?? []) {
      for (const e of s.exercises ?? []) {
        if (e.id && e.prescribedSets.some((ps) => ps.durationSeconds != null)) ids.add(e.id);
      }
    }
  }
  return ids;
}

/** Whether a logged set's `reps` are seconds: its exercise or the slot it was logged against is a
 *  timed hold in this program. The one check for anything that adds up reps, kg × reps or e1RM. */
export function timedSetTest(program: Pick<SignalProgram, "weeks">): (s: Pick<SignalLogSet, "exerciseId" | "programExerciseId">) => boolean {
  const lifts = timedExerciseIds(program);
  const slots = timedSlotIds(program);
  return (s) => lifts.has(s.exerciseId) || (s.programExerciseId != null && slots.has(s.programExerciseId));
}

/** One row per written week (blockLength), plus any later week that has logs. `_now` is
 *  kept for callers: the rows no longer grow with today's week, so an ended block stops. */
export function blockPulse(
  program: SignalProgram,
  logs: SignalLog[],
  _now = Date.now()
): WeekMetrics[] {
  const ph = program.phasing;
  if (!ph) return [];
  const timed = timedSetTest(program);
  const weeks = new Map<number, { overallVolume: number; sets: number; reps: number; rpeSum: number; rpeN: number; byEx: Record<string, number> }>();

  const index = logWeekIndex(program, logs);
  for (const log of logs) {
    if (log.programId !== program.id || isSkippedLog(log)) continue;
    const week = blockWeekOfLog(program, logs, log, index);
    const entry = weeks.get(week) ?? { overallVolume: 0, sets: 0, reps: 0, rpeSum: 0, rpeN: 0, byEx: {} };
    for (const s of log.sets) {
      entry.sets += 1;
      if (s.rpe && !s.asPlanned) {
        entry.rpeSum += s.rpe;
        entry.rpeN += 1;
      }
      if (timed(s)) continue;
      entry.reps += s.reps;
      if (s.weightKg) entry.overallVolume += s.weightKg * s.reps;
      if (s.weightKg && s.reps) {
        entry.byEx[s.exerciseId] = Math.max(entry.byEx[s.exerciseId] ?? 0, estimate1rm(s.weightKg, s.reps));
      }
    }
    weeks.set(week, entry);
  }

  // One row per written week, then only the later weeks that have logs (a repeat, or a make-up
  // more than a week after the block's end, counts on its date): never the empty weeks between.
  const length = blockLength(program);
  const rows = [
    ...Array.from({ length }, (_, i) => i + 1),
    ...[...weeks.keys()].filter((w) => w > length).sort((a, b) => a - b),
  ];
  const out: WeekMetrics[] = [];
  let prev: WeekMetrics | null = null;
  // A/B blocks compare each week with the last logged week of the same letter.
  const letterOf = (n: number) => program.weeks?.find((x) => x.week === n)?.rotation;
  const lastByLetter = new Map<string, WeekMetrics>();
  for (const w of rows) {
    const e = weeks.get(w);
    const weekPlan = ph.weeks?.find((x) => x.week === w);
    const directive = weekPlan?.directive ?? null;
    const target = weekPlan?.target ?? null;
    const byEx = e?.byEx ?? {};
    const top = Object.entries(byEx).sort((a, b) => b[1] - a[1])[0] ?? null;
    const metric: WeekMetrics = {
      week: w,
      directive,
      target,
      overallVolume: e?.overallVolume ?? 0,
      sets: e?.sets ?? 0,
      reps: e?.reps ?? 0,
      avgRpe: e && e.rpeN > 0 ? Math.round((e.rpeSum / e.rpeN) * 10) / 10 : null,
      bestE1rm: top?.[1] ?? 0,
      e1rmByExercise: byEx,
      topE1rmExerciseId: top?.[0] ?? null,
      overallVolumeDelta: null,
      repsDelta: null,
      e1rmDelta: null,
      targetDelta: null,
      targetMet: null,
      plannedOnly: !e,
    };
    const letter = letterOf(w);
    const ref = letter ? (lastByLetter.get(letter) ?? null) : prev;
    if (ref && !metric.plannedOnly && !ref.plannedOnly) {
      if (ref.overallVolume > 0) metric.overallVolumeDelta = Math.round(((metric.overallVolume - ref.overallVolume) / ref.overallVolume) * 100);
      if (ref.reps > 0) metric.repsDelta = Math.round(((metric.reps - ref.reps) / ref.reps) * 100);
      const refTop = metric.topE1rmExerciseId ? ref.e1rmByExercise[metric.topE1rmExerciseId] : undefined;
      if (refTop) metric.e1rmDelta = Math.round(((metric.bestE1rm - refTop) / refTop) * 100);

      if (target) {
        if (target.metric === "overall_volume") {
          metric.targetDelta = metric.overallVolumeDelta;
        } else if (target.metric === "rep_volume") {
          metric.targetDelta = metric.repsDelta;
        } else if (target.metric === "intensity") {
          metric.targetDelta = metric.e1rmDelta;
        }

        if (metric.targetDelta != null) {
          metric.targetMet = target.deltaPercent >= 0
            ? metric.targetDelta >= target.deltaPercent
            : metric.targetDelta <= target.deltaPercent;
        }
      }
    }
    out.push(metric);
    prev = metric;
    if (letter && !metric.plannedOnly) lastByLetter.set(letter, metric);
  }
  return out;
}

/** A Pulse cell the trainer can open to see the sets behind it. */
export type PulseCell = "volume" | "sets" | "rpe" | "e1rm";

export interface PulseCellSet {
  date: string;
  exerciseId: string;
  type: SetType;
  weightKg: number | null;
  /** Seconds when `timed`. */
  reps: number;
  rpe: number | null;
  /** Timed hold: counts in sets and RPE only. */
  timed: boolean;
  /** Epley estimate for loaded, non-timed sets; null otherwise. */
  e1rm: number | null;
}

/** The logged sets behind one Pulse cell of block week `week` — the same
 *  buckets and filters `blockPulse` uses, so the list always adds up.
 *  Oldest first; the e1RM cell is ranked by e1RM instead. */
export function pulseCellSets(
  program: SignalProgram,
  logs: SignalLog[],
  week: number,
  cell: PulseCell
): PulseCellSet[] {
  const isTimed = timedSetTest(program);
  const index = logWeekIndex(program, logs);
  const programLogs = logs
    .filter((l) => l.programId === program.id && blockWeekOfLog(program, logs, l, index) === week)
    .sort((a, b) => a.date.localeCompare(b.date));
  const rows: PulseCellSet[] = programLogs.flatMap((log) =>
    log.sets.map((s) => {
      const timed = isTimed(s);
      return {
        date: log.date.slice(0, 10),
        exerciseId: s.exerciseId,
        type: s.type,
        weightKg: s.weightKg ?? null,
        reps: s.reps,
        rpe: s.asPlanned ? null : (s.rpe ?? null),
        timed,
        e1rm: !timed && s.weightKg && s.reps ? estimate1rm(s.weightKg, s.reps) : null,
      };
    })
  );
  if (cell === "sets") return rows;
  if (cell === "rpe") return rows.filter((r) => r.rpe != null && r.rpe > 0);
  if (cell === "volume") return rows.filter((r) => !r.timed && (r.weightKg ?? 0) > 0);
  return rows.filter((r) => r.e1rm != null).sort((a, b) => b.e1rm! - a.e1rm!);
}

/** One-line summary for AI context and signal evidence: "weekly overall volume 1.8t → 2.3t (+28%) · best e1RM 77 → 84". */
export function pulseSummary(pulse: WeekMetrics[]): string | null {
  const logged = pulse.filter((w) => !w.plannedOnly && (w.overallVolume > 0 || w.bestE1rm > 0));
  if (logged.length < 2) return null;
  const first = logged[0];
  const last = logged[logged.length - 1];
  const t = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)}t` : `${Math.round(kg)}kg`);
  const parts: string[] = [];
  if (first.overallVolume > 0 && last.overallVolume > 0) {
    const delta = Math.round(((last.overallVolume - first.overallVolume) / first.overallVolume) * 100);
    parts.push(`weekly overall volume ${t(first.overallVolume)} → ${t(last.overallVolume)} (${delta >= 0 ? "+" : ""}${delta}%)`);
  }
  if (first.bestE1rm > 0 && last.bestE1rm > 0) {
    parts.push(`best e1RM ${Math.round(first.bestE1rm)} → ${Math.round(last.bestE1rm)}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export interface ChainDef {
  id: string;
  name: string;
  muscleGroups: string[];
}

// ---------------------------------------------------------------------------
// Weekly result summary (client-facing messages)
// ---------------------------------------------------------------------------

/** A per-exercise PR: this week's best working set strictly beat the exercise's
 *  best e1RM in earlier weeks of the same program. */
export interface PrEntry {
  exerciseId: string;
  exerciseName: string;
  weightKg: number;
  reps: number;
  e1rm: number;
  /** Prior best e1RM in earlier weeks of the same program (always < e1rm). */
  prevBest: number;
}

/** Deterministic snapshot of one logged block week — the single source the AI
 *  message prompt, the API audit row, and the web mock all share. */
export interface WeekSummaryStats {
  week: number;
  /** ISO date (YYYY-MM-DD) the week window starts — anchor + (week-1)*7 days. */
  weekStart: string;
  /** Sessions done: each planned one once however often it was logged, never one noted "not done". */
  sessionsLogged: number;
  /** Sessions in the program doc's week w; null if week not in doc. */
  sessionsPlanned: number | null;
  /** round(logged / planned * 100); null when planned is null/0. */
  adherencePct: number | null;
  /** Σ kg × reps of working + back-off sets with a load, timed holds excluded (matches blockPulse). */
  overallVolume: number;
  /** % vs week-1, only when week-1 has logged volume > 0. */
  overallVolumeDelta: number | null;
  /** Working sets. */
  sets: number;
  /** Rounded to 0.1. */
  avgRpe: number | null;
  bestE1rm: number;
  /** Decision 7: this week beats the prior block-best, sorted by e1RM desc. */
  prs: PrEntry[];
  nextWeek: { week: number; directive: WeekDirective | null; target: WeekTarget | null } | null;
}

export interface WeekSummaryInput {
  program: SignalProgram;
  /** All of the client's logs; filtered to program.id inside. */
  logs: SignalLog[];
  /** 1-indexed block week. */
  week: number;
  catalog: { id: string; name: string }[];
}

/**
 * Which session a log did, as a key to count by, so a session logged twice counts once: a planned one
 * by its number in the block week the log counts for (like Overview, so a repeat picked from another
 * week is the same one), a freestyle log its own. `logs`: the program's, the list `l` comes from.
 */
export function sessionKeyOf(program: SignalProgram, logs: SignalLog[]): (l: SignalLog) => unknown {
  const slotOf = new Map(program.weeks.flatMap((w) => w.sessions.map((s) => [s.id, `${s.kind}:${s.seq}`] as const)));
  const index = logWeekIndex(program, logs);
  return (l) => (l.programSessionId ? `${program.id}:${blockWeekOfLog(program, logs, l, index)}:${slotOf.get(l.programSessionId) ?? l.programSessionId}` : l);
}

/** Sessions done in this program: each planned one once in its week, never one noted as not done. */
export function sessionsDone(program: SignalProgram, logs: SignalLog[]): number {
  const mine = logs.filter((l) => l.programId === program.id);
  return new Set(mine.filter((l) => !isSkippedLog(l)).map(sessionKeyOf(program, mine))).size;
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Weekly result summary from logged data; null when the week window has no
 *  session done in this program (callers 422 on that). */
export function weekSummary(input: WeekSummaryInput): WeekSummaryStats | null {
  const { program, logs, week, catalog } = input;
  const anchor = blockAnchorDate(program, logs).slice(0, 10);
  const weekStart = addDaysIso(anchor, (week - 1) * 7);

  const programLogs = logs.filter((l) => l.programId === program.id);
  const index = logWeekIndex(program, programLogs);
  const weekOfLog = (l: SignalLog) => blockWeekOfLog(program, programLogs, l, index);
  const inWindow = programLogs.filter((l) => weekOfLog(l) === week && !isSkippedLog(l));
  if (inWindow.length === 0) return null;
  const timed = timedSetTest(program);

  let overallVolume = 0;
  let sets = 0;
  let rpeSum = 0;
  let rpeN = 0;
  let bestE1rm = 0;
  const weekBest = new Map<string, { weightKg: number; reps: number; e1rm: number }>();
  for (const log of inWindow) {
    for (const s of log.sets) {
      sets += 1;
      if (s.rpe && !s.asPlanned) {
        rpeSum += s.rpe;
        rpeN += 1;
      }
      if (timed(s)) continue;
      if (s.weightKg) overallVolume += s.weightKg * s.reps;
      if (s.weightKg && s.reps) {
        const e1rm = estimate1rm(s.weightKg, s.reps);
        bestE1rm = Math.max(bestE1rm, e1rm);
        const cur = weekBest.get(s.exerciseId);
        if (!cur || e1rm > cur.e1rm) {
          weekBest.set(s.exerciseId, { weightKg: s.weightKg, reps: s.reps, e1rm });
        }
      }
    }
  }

  // Prior best e1RM per exercise across earlier weeks of the same program.
  const priorBest = new Map<string, number>();
  let prevWeekVolume = 0;
  for (const log of programLogs) {
    const w = weekOfLog(log);
    if (w >= week) continue;
    if (w === week - 1) {
      for (const s of log.sets) {
        if (s.weightKg && !timed(s)) prevWeekVolume += s.weightKg * s.reps;
      }
    }
    for (const s of log.sets) {
      if (!s.weightKg || !s.reps || timed(s)) continue;
      const e1rm = estimate1rm(s.weightKg, s.reps);
      priorBest.set(s.exerciseId, Math.max(priorBest.get(s.exerciseId) ?? 0, e1rm));
    }
  }

  const nameById = new Map(catalog.map((e) => [e.id, e.name]));
  const prs = [...weekBest.entries()]
    .flatMap(([exerciseId, best]) => {
      const prev = priorBest.get(exerciseId);
      if (prev == null || best.e1rm <= prev) return [];
      return [
        {
          exerciseId,
          exerciseName: nameById.get(exerciseId) ?? exerciseId,
          weightKg: best.weightKg,
          reps: best.reps,
          e1rm: best.e1rm,
          prevBest: prev,
        },
      ];
    })
    .sort((a, b) => b.e1rm - a.e1rm);

  const docWeek = program.weeks.find((w) => w.week === week);
  const sessionsPlanned = docWeek
    ? docWeek.sessions.length
    : null;
  const sessionsLogged = new Set(inWindow.map(sessionKeyOf(program, programLogs))).size;
  const adherencePct =
    sessionsPlanned && sessionsPlanned > 0
      ? Math.round((sessionsLogged / sessionsPlanned) * 100)
      : null;

  const nextPlan = program.phasing?.weeks?.find((w) => w.week === week + 1);

  return {
    week,
    weekStart,
    sessionsLogged,
    sessionsPlanned,
    adherencePct,
    overallVolume,
    overallVolumeDelta:
      week > 1 && prevWeekVolume > 0
        ? Math.round(((overallVolume - prevWeekVolume) / prevWeekVolume) * 100)
        : null,
    sets,
    avgRpe: rpeN > 0 ? Math.round((rpeSum / rpeN) * 10) / 10 : null,
    bestE1rm,
    prs,
    nextWeek: nextPlan
      ? {
          week: nextPlan.week,
          directive: nextPlan.directive ?? null,
          target: nextPlan.target ?? null,
        }
      : null,
  };
}

export interface ChainDef {
  id: string;
  name: string;
  muscleGroups: string[];
}

export interface ChainCatalogEntry {
  id: string;
  primaryMuscleGroup: string;
  secondaryMuscleGroups?: string[] | null;
}

/** Chain ids (in `chains` order) whose muscleGroups intersect the exercise's primary ∪ secondary. */
export function chainsForExercise(exercise: ChainCatalogEntry, chains: ChainDef[]): string[] {
  const exGroups = new Set<string>([
    exercise.primaryMuscleGroup,
    ...(exercise.secondaryMuscleGroups ?? []),
  ]);
  const matched: string[] = [];
  for (const c of chains) {
    if (c.muscleGroups.some((g) => exGroups.has(g))) {
      matched.push(c.id);
    }
  }
  return matched;
}

/** Sets (working + back-off) touching each chain id, for logs with date >= since (date-only ISO strings, client-local). */
export function chainSetCounts(
  chains: ChainDef[],
  logs: { date: string; sets: { exerciseId: string; type: string }[] }[],
  catalog: ChainCatalogEntry[],
  since: string,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const c of chains) {
    counts[c.id] = 0;
  }
  const exerciseChainIds = new Map<string, string[]>();
  for (const entry of catalog) {
    exerciseChainIds.set(entry.id, chainsForExercise(entry, chains));
  }

  for (const log of logs) {
    if (log.date < since) continue;
    for (const s of log.sets) {
      const matchedChains = exerciseChainIds.get(s.exerciseId);
      if (matchedChains) {
        for (const cid of matchedChains) {
          counts[cid] = (counts[cid] ?? 0) + 1;
        }
      }
    }
  }
  return counts;
}

/** "sets touching each chain: Intrinsic 5 · Deep Longitudinal 31 · Lateral 0 · none touching: Lateral".
 *  Descriptive only — a set touches a chain when its exercise's muscle groups overlap the
 *  chain's; sling set counts are not an evidence-based load metric, so this is no balance score. */
export function chainBalanceText(chains: ChainDef[], counts: Record<string, number>): string {
  const base = `sets touching each chain: ${chains.map((c) => `${c.name} ${counts[c.id] ?? 0}`).join(" · ")}`;
  const none = chains.filter((c) => (counts[c.id] ?? 0) === 0).map((c) => c.name);
  return none.length > 0 ? `${base} · none touching: ${none.join(", ")}` : base;
}

// ---------------------------------------------------------------------------
// "Week 1 starts on": the one check the API and the start-date dialog share
// ---------------------------------------------------------------------------

/** How far ahead Week 1 may be set to start. */
export const START_AHEAD_WEEKS = 8;

/** Earliest and latest day Week 1 may start for a `weeks`-week block, as seen
 *  `today`: no earlier than the day that makes today the block's last day, at
 *  most 8 weeks ahead. */
export function startsOnWindow(weeks: number, today: string): { earliest: string; latest: string } {
  return { earliest: addDaysIso(today, -7 * Math.max(1, weeks) + 1), latest: addDaysIso(today, 7 * START_AHEAD_WEEKS) };
}

/** Why `date` can't be Week 1's start, or null when it can. */
export function startsOnIssue(date: string, weeks: number, today: string): string | null {
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && addDaysIso(date, 0) === date;
  if (!valid) return "startsOn must be a date (YYYY-MM-DD)";
  const { earliest, latest } = startsOnWindow(weeks, today);
  if (date < earliest) return `Week 1 can start no earlier than ${earliest}: the block would already be over`;
  if (date > latest) return `Week 1 can start at most ${START_AHEAD_WEEKS} weeks ahead (${latest})`;
  return null;
}
