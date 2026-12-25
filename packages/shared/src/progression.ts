import { isPrep } from "./blocks";
import { compactOrder, isAlternating, MAX_SESSIONS_PER_WEEKDAY, rotationOfWeek, sessionKey, type Phasing, type PrescribedSet, type ProgramExercise, type ProgramSession, type ProgramWeek, type WeekProgression } from "./domain";

// ---------------------------------------------------------------------------
// Block progression: generate weeks 2…n from week 1 with each week's rule. Pure.
// ---------------------------------------------------------------------------

const MAX_SETS = 20;
const round = (v: number, step: number) => Math.round(v / step) * step;

/** "+2.5 kg", "−5%", "+1 set", "+2 sets". */
export function progressionLabel(p: WeekProgression): string {
  const sign = p.amount > 0 ? "+" : "−";
  const n = Math.abs(p.amount);
  if (p.kind === "kg") return `${sign}${n} kg`;
  if (p.kind === "percent") return `${sign}${n}% 1RM`;
  return `${sign}${n} ${n === 1 ? "set" : "sets"}`;
}

function progressSet(ps: PrescribedSet, rule: WeekProgression): PrescribedSet {
  if (ps.durationSeconds != null) return { ...ps };
  if (rule.kind === "kg") {
    return ps.targetWeightKg != null ? { ...ps, targetWeightKg: Math.max(0, ps.targetWeightKg + rule.amount) } : { ...ps };
  }
  if (rule.kind === "percent") {
    if (ps.percent1rm != null) return { ...ps, percent1rm: Math.min(110, Math.max(1, ps.percent1rm + rule.amount)) };
    if (ps.targetWeightKg != null) return { ...ps, targetWeightKg: Math.max(0, round(ps.targetWeightKg * (1 + rule.amount / 100), 0.5)) };
  }
  return { ...ps };
}

/** Add (copies of the last working set, before the back-offs) or remove working sets; ≥ 1 working set, ≤ 20 sets. */
function progressSets(sets: PrescribedSet[], amount: number): PrescribedSet[] {
  const working = sets.filter((s) => s.type !== "backoff");
  const backoff = sets.filter((s) => s.type === "backoff");
  if (working.length === 0) return sets.map((s) => ({ ...s }));
  const target = Math.max(1, Math.min(MAX_SETS - backoff.length, working.length + amount));
  const next = working.slice(0, target).map((s) => ({ ...s }));
  while (next.length < target) next.push({ ...working[working.length - 1] });
  return [...next, ...backoff.map((s) => ({ ...s }))].map((s, i) => ({ ...s, setNumber: i + 1 }));
}

/** One exercise one week on: `rule` applied to its sets (no rule, or movement prep = a copy). Pure. */
export function progressExercise(e: ProgramExercise, rule: WeekProgression | undefined): ProgramExercise {
  if (!rule || isPrep(e)) return { ...e, prescribedSets: e.prescribedSets.map((s) => ({ ...s })) };
  const sets = rule.kind === "sets" ? progressSets(e.prescribedSets, rule.amount) : e.prescribedSets.map((s) => progressSet(s, rule));
  return { ...e, prescribedSets: sets };
}

/** "Copy the last block and move the loads up": working weights go up this much (%). */
export const COPY_LOAD_STEP_PERCENT = 2.5;

/**
 * A copy of a block's weeks with the working weights moved up `pct` (+2.5% by default), for "Copy
 * the last block and move the loads up". It is a week progression of `pct`% on every main-work
 * exercise (`progressExercise`): a kg target × 1.025 on the 0.5 kg grid, a %1RM target +2.5 points.
 * Reps, RPE and RIR targets, timed and bodyweight sets, movement prep and cardio stay as they are.
 */
export function raiseLoads<W extends ProgramWeek>(weeks: readonly W[], pct = COPY_LOAD_STEP_PERCENT): W[] {
  const rule: WeekProgression = { kind: "percent", amount: pct };
  return weeks.map((w) => ({
    ...w,
    sessions: w.sessions.map((s) => ((s.kind ?? "exercises") === "exercises" ? { ...s, exercises: s.exercises.map((e) => progressExercise(e, rule)) } : s)),
  }));
}

/** Each exercise's slot: its catalog id and which time that exercise appears in the session ("squat:1", "squat:2"). */
function slotsOf(exercises: readonly ProgramExercise[]): Map<string, ProgramExercise> {
  const seen = new Map<string, number>();
  const out = new Map<string, ProgramExercise>();
  for (const e of [...exercises].sort((a, b) => a.order - b.order)) {
    const n = (seen.get(e.exerciseId) ?? 0) + 1;
    seen.set(e.exerciseId, n);
    out.set(`${e.exerciseId}:${n}`, e);
  }
  return out;
}

/** Copy `base` as week `week`, reusing ids from `existing` where the same session/exercise is already there. */
function deriveWeek(base: ProgramWeek, week: number, rule: WeekProgression | undefined, existing: ProgramWeek | undefined): ProgramWeek {
  const sessions: ProgramSession[] = base.sessions.map((s) => {
    const old = existing?.sessions.find((x) => sessionKey(x) === sessionKey(s));
    const oldSlots = slotsOf(old?.exercises ?? []);
    const oldId = new Map([...slotsOf(s.exercises)].map(([slot, e]) => [e, oldSlots.get(slot)?.id]));
    return {
      ...s,
      id: old?.id ?? crypto.randomUUID(),
      cardio: s.cardio ? structuredClone(s.cardio) : s.cardio,
      exercises: s.exercises.map((e) => ({ ...progressExercise(e, s.kind === "exercises" ? rule : undefined), id: oldId.get(e) ?? crypto.randomUUID() })),
    };
  });
  return base.rotation ? { week, rotation: rotationOfWeek(week), sessions } : { week, sessions };
}

/** The sessions only the written week has go back into its rewrite, on their day while it has room. */
function withOwnSessions(derived: ProgramWeek, existing: ProgramWeek | undefined): ProgramWeek {
  const keys = new Set(derived.sessions.map(sessionKey));
  const own = existing?.sessions.filter((s) => !keys.has(sessionKey(s))) ?? [];
  if (own.length === 0) return derived;
  const sessions = [...derived.sessions];
  for (const s of own) {
    const full = s.weekday != null && sessions.filter((x) => x.weekday === s.weekday).length >= MAX_SESSIONS_PER_WEEKDAY;
    sessions.push(full ? { ...s, weekday: null } : s);
  }
  return { ...derived, sessions: compactOrder(sessions) };
}

/**
 * Weeks 1…plannedWeeks generated from week 1: each week applies its
 * `progression` rule to the week before (no rule = a copy). Week 1 is returned
 * as-is. A deload week without a rule keeps its own sets (when it exists), and
 * the week after a deload builds on the last non-deload week. Existing session
 * and exercise ids are reused (exercises by catalog id and occurrence, not by
 * position), and a session only that week has is kept there.
 * A `logged` week is left exactly as it is; the week after builds on its loads.
 *
 * Alternating (A/B) blocks progress each letter on its own track: the first
 * week of each letter is kept as written (W1 A, W2 B), and a later week builds
 * on the last non-deload week with its letter (W5 from W3, W6 from W4).
 */
export function applyProgression(weeks: ProgramWeek[], phasing: Pick<Phasing, "plannedWeeks" | "weeks">): ProgramWeek[] {
  return progressBlock(weeks, phasing).weeks;
}

/** `applyProgression`, plus the weeks kept as written because they start their
 *  letter's track (`firstOfLetter`: [2] for a usual A/B block). */
export function progressBlock(
  weeks: ProgramWeek[],
  phasing: Pick<Phasing, "plannedWeeks" | "weeks">,
  logged: readonly number[] = []
): { weeks: ProgramWeek[]; firstOfLetter: number[] } {
  const firstOfLetter: number[] = [];
  const w1 = weeks.find((w) => w.week === 1);
  if (!w1) return { weeks, firstOfLetter };
  const alternating = isAlternating(weeks);
  const planOf = (n: number) => phasing.weeks?.find((p) => p.week === n);
  const out: ProgramWeek[] = [w1];
  // Last non-deload output week per letter ("" = the only track when not alternating).
  const base = new Map<string, ProgramWeek>([[alternating ? "A" : "", w1]]);
  for (let n = 2; n <= phasing.plannedWeeks; n++) {
    const plan = planOf(n);
    const existing = weeks.find((w) => w.week === n);
    const track = alternating ? rotationOfWeek(n) : "";
    const from = base.get(track);
    if (!from) {
      // First week of this letter: kept as written; with nothing written, start from A.
      const first = existing ?? deriveWeek(w1, n, undefined, undefined);
      const tagged = { ...first, rotation: rotationOfWeek(n) };
      out.push(tagged);
      firstOfLetter.push(n);
      if (plan?.directive !== "deload") base.set(track, tagged);
      continue;
    }
    if (plan?.directive === "deload" && !plan.progression && existing) {
      out.push(existing);
      continue;
    }
    const next = deriveWeek(from, n, plan?.progression, existing);
    const kept = existing && logged.includes(n) ? existing : null;
    out.push(kept ?? withOwnSessions(next, existing));
    // The next week builds on the block's own sessions: as logged, else as written now.
    const own = new Map(kept?.sessions.map((s) => [sessionKey(s), s]));
    if (plan?.directive !== "deload") base.set(track, { ...next, sessions: next.sessions.map((s) => own.get(sessionKey(s)) ?? s) });
  }
  return { weeks: out, firstOfLetter };
}
