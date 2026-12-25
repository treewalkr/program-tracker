import { estimate1rm, isPainFlag, weekSessions } from "./domain";
import type { CardioTarget } from "./domain";
import { DELOAD_RULES } from "./deload";
import { shortDate } from "./autoreg";
import { cardioDone, cardioUnitLabel, cardioWeekTotals, isoWeekStart, type CardioCountLog } from "./cardio";
import { blockPosition, blockPulse, blockWeekOfDate, daysIntoBlock, daysTracked, localDateOf, mainLiftIds, pulseSummary, sessionKeyOf, timedSetTest, trackingStartDate } from "./metrics";
import type { SignalLog, SignalLogSet, SignalProgram } from "./metrics";
import { isSkippedLog, type SkippableLog } from "./skips";

/**
 * Phase-change signals: deterministic rules over (program, logs, now).
 * Computed on read — no background jobs. Trainer decides, system suggests.
 * Ids are deterministic functions of their condition (dedupe + snooze keys).
 */

export type SignalKind =
  | "block-ending"
  | "deload-week"
  | "transition-due"
  | "off-plan"
  | "rpe-creep"
  | "stall"
  | "adherence"
  | "cardio-behind"
  | "week-ending"
  | "pain-flag"
  | "low-readiness"
  | "client-note"
  | "client-log";

/** Kinds that only feed the overview's Client logs panel: never queued for email
 *  (the outbox), never counted on the roster, left off the client page. */
export const FEED_ONLY_KINDS: ReadonlySet<SignalKind> = new Set<SignalKind>(["client-log"]);

export interface Signal {
  /** Deterministic id, e.g. `block-ending:<programId>` (`block-ended:` once it has ended) — PK for snooze/outbox. */
  id: string;
  kind: SignalKind;
  severity: "info" | "attention" | "urgent";
  title: string;
  evidence: string;
  /** Owning program/client — lets the API partition a trainer-wide feed.
   *  Null for client-level signals raised without an active program (cardio). */
  programId: string | null;
  clientId: string | null;
  /** Pre-filled note for the generate flow, when the signal warrants a new block. */
  prefillNote?: string;
  /** Template id to auto-toggle on the generate flow. */
  templateHint?: string;
  /** Alternative action when generating isn't the answer. */
  altHref?: string;
  altLabel?: string;
  /** Weekly-cadence target the action opens (week-ending). */
  targetWeek?: number;
}

const SEVERITY_RANK: Record<Signal["severity"], number> = { urgent: 0, attention: 1, info: 2 };

/** Loudest first: urgent > attention > info. Use with a stable sort (Array#sort is). */
export function bySeverity(a: Pick<Signal, "severity">, b: Pick<Signal, "severity">): number {
  return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
}

/** Same work getting harder: avg RPE at identical load AND reps, latest vs
 *  earliest block week. Matching reps keeps double progression (+1 rep at the
 *  same load) from reading as fatigue. */
function rpeCreep(program: SignalProgram, logs: SignalLog[], nameOf: (id: string) => string): Signal | null {
  const byWork = new Map<string, Map<number, { rpeSum: number; n: number }>>();
  // By date, not by session: RPE and e1RM trends follow when the work was done, so a
  // make-up session carries the fatigue (or strength) of the week it was done in.
  for (const log of logs) {
    const week = blockWeekOfDate(program, logs, log.date);
    for (const s of log.sets) {
      if (!s.weightKg || !s.rpe || !s.reps || s.asPlanned) continue;
      const key = `${s.exerciseId}@${s.weightKg}x${s.reps}`;
      const weeks = byWork.get(key) ?? new Map<number, { rpeSum: number; n: number }>();
      const w = weeks.get(week) ?? { rpeSum: 0, n: 0 };
      w.rpeSum += s.rpe;
      w.n += 1;
      weeks.set(week, w);
      byWork.set(key, weeks);
    }
  }

  let worst: { exId: string; ex: string; weight: number; reps: number; from: number; to: number; delta: number } | null = null;
  for (const [key, weeks] of byWork) {
    const sorted = [...weeks.entries()].sort((a, b) => a[0] - b[0]);
    if (sorted.length < 2) continue;
    const [fromWeek, first] = sorted[0];
    const [toWeek, last] = sorted[sorted.length - 1];
    if (last.n < 2 || first.n < 1) continue;
    const delta = last.rpeSum / last.n - first.rpeSum / first.n;
    if (delta >= 1.5 && (!worst || delta > worst.delta)) {
      const [exId, work] = key.split("@");
      const [weight, reps] = work.split("x").map(Number);
      worst = { exId, ex: nameOf(exId), weight, reps, from: fromWeek, to: toWeek, delta };
    }
  }
  if (!worst) return null;
  const d = worst.delta.toFixed(1);
  return {
    id: `rpe-creep:${program.id}:${worst.exId}`,
    kind: "rpe-creep",
    severity: "attention",
    title: `Fatigue signal — ${worst.ex}`,
    evidence: `${worst.weight} kg × ${worst.reps} rates +${d} RPE in week ${worst.to} vs week ${worst.from} at the same load and reps.`,
    programId: "",
    clientId: null,
    prefillNote: `Fatigue is building: ${worst.ex} at ${worst.weight} kg × ${worst.reps} rates ~+${d} RPE higher in week ${worst.to} than in week ${worst.from}. Consider a deload or a lighter week before progressing.`,
    templateHint: "tpl-block-structure",
  };
}

/** Planned intensity for `exerciseId` in block week `week`, in one unit so weeks compare:
 *  the highest %1RM when every set is prescribed as %1RM, else the heaviest kg.
 *  Null when the week isn't in the doc or a set has no load target. */
function prescribedLoad(program: SignalProgram, exerciseId: string, week: number): { unit: "pct" | "kg"; value: number } | null {
  const sets = weekSessions(program.weeks, week)
    .flatMap((s) => s.exercises ?? [])
    .filter((e) => e.exerciseId === exerciseId)
    .flatMap((e) => e.prescribedSets as { targetWeightKg?: number | null; percent1rm?: number | null }[]);
  if (sets.length === 0) return null;
  if (sets.every((ps) => ps.percent1rm != null)) return { unit: "pct", value: Math.max(...sets.map((ps) => ps.percent1rm!)) };
  if (sets.every((ps) => ps.targetWeightKg != null)) return { unit: "kg", value: Math.max(...sets.map((ps) => ps.targetWeightKg!)) };
  return null;
}

/** e1RM flat across recent block weeks while the peak was earlier in the block.
 *  Planned flat ≠ athlete stall: when the prescription held the load flat (or
 *  lower) from the peak week on, the plateau is the plan and nothing fires. */
function stall(program: SignalProgram, logs: SignalLog[], nameOf: (id: string) => string, timed: (s: SignalLogSet) => boolean): Signal | null {
  const weeklyBest = new Map<string, Map<number, number>>();
  // By date, not by session: RPE and e1RM trends follow when the work was done, so a
  // make-up session carries the fatigue (or strength) of the week it was done in.
  for (const log of logs) {
    const week = blockWeekOfDate(program, logs, log.date);
    for (const s of log.sets) {
      if (!s.weightKg || !s.reps || s.reps > 12 || s.asPlanned || timed(s)) continue;
      const e1rm = estimate1rm(s.weightKg, s.reps);
      const per = weeklyBest.get(s.exerciseId) ?? new Map<number, number>();
      per.set(week, Math.max(per.get(week) ?? 0, e1rm));
      weeklyBest.set(s.exerciseId, per);
    }
  }
  for (const [exId, weeks] of weeklyBest) {
    const sorted = [...weeks.entries()].sort((a, b) => a[0] - b[0]);
    if (sorted.length < 4) continue;
    let peakIdx = 0;
    let peak = 0;
    sorted.forEach(([, v], i) => {
      if (v > peak) {
        peak = v;
        peakIdx = i;
      }
    });
    // True stall: peak happened ≥ 3 logged weeks ago and nothing since has beaten it.
    if (peakIdx > sorted.length - 4) continue;
    const last2 = sorted.slice(-2).map(([, v]) => v);
    if (Math.max(...last2) > peak * 1.01) continue;

    const peakWeek = sorted[peakIdx][0];
    const lastWeek = sorted[sorted.length - 1][0];
    const planned: ({ unit: "pct" | "kg"; value: number } | null)[] = [];
    for (let w = peakWeek; w <= lastWeek; w++) planned.push(prescribedLoad(program, exId, w));
    // Mixed units (kg one week, %1RM the next) can't be compared: treat as no target.
    const hasTargets = planned.every((l) => l != null && l.unit === planned[0]!.unit);
    const planProgressed = hasTargets && planned.slice(1).some((l) => l!.value > planned[0]!.value);
    if (hasTargets && !planProgressed) continue;

    const name = exId.startsWith(CARDIO_PAIN) ? exId.slice(CARDIO_PAIN.length) : nameOf(exId);
    return {
      id: `stall:${program.id}:${exId}`,
      kind: "stall",
      severity: "attention",
      title: `${name} plateaued`,
      evidence: `Best estimated 1RM has not moved in the last 2 weeks (peak ${Math.round(peak)} kg in week ${peakWeek}).`,
      programId: "",
      clientId: null,
      prefillNote: `${name} has stalled — estimated 1RM flat for 2 weeks${planProgressed ? " while the plan asked for heavier loads" : ""}. Change the stimulus in the next block: new rep range, exercise variation, or intensity technique.`,
    };
  }
  return null;
}

export function computeSignals(
  program: SignalProgram | null,
  logs: SignalLog[],
  nameOf: (id: string) => string,
  clientSessionsPerWeek?: number | null,
  now = Date.now(),
  /** The client's deload rule in words (deloadRulesText(effectiveDeload(…))). */
  deloadRules = DELOAD_RULES
): Signal[] {
  if (!program || program.status !== "active") return [];
  // The block's length is its written weeks (blockLength), never the plan's row count.
  const pos = blockPosition(program, logs, now);
  // Week 1 hasn't started yet (a future start date): nothing is due, nothing to flag.
  if (pos.state === "upcoming") return [];
  const signals: Signal[] = [];
  const week = pos.week;
  const weeks = pos.weeks;
  const ph = program.phasing;
  const programLogs = logs.filter((l) => l.programId === program.id);
  const owner = { programId: program.id, clientId: program.clientId };

  if (pos.state === "ended") {
    // After the last written week the block is over, plan or no plan: one signal, and no
    // week rule or adherence runs on weeks that don't exist. rpe creep and stall still brief.
    const endsOn = pos.endsOn!;
    const summary = pulseSummary(blockPulse(program, programLogs, now));
    signals.push({
      ...owner,
      // Its own id, not `block-ending:`: a snooze on the milder "ends soon" card mustn't hide
      // it, and the outbox (deduped by id) takes it once even after that card was queued.
      id: `block-ended:${program.id}`,
      kind: "block-ending",
      severity: "urgent",
      title: `Block ended ${shortDate(endsOn)} — plan ${ph?.nextPhase ?? "the next block"}`,
      evidence: `“${program.name}”${ph ? ` (${ph.phase})` : ""} ran its ${weeks} weeks. Nothing is planned after ${shortDate(endsOn)}.${summary ? ` Block delivered: ${summary}.` : ""}`,
      prefillNote: `The ${ph ? `${ph.phase} ` : ""}block (${weeks} weeks) is complete. Draft the ${ph?.nextPhase ?? "next"} block, progressing loads from the final week's logged numbers.`,
      templateHint: "tpl-block-structure",
    });
  } else if (ph) {
    const scheme = ph.weeks ?? [];
    const hasTransition = scheme.some((w) => w.directive === "transition");
    const directive = scheme.find((w) => w.week === week)?.directive ?? null;
    const pulse = blockPulse(program, programLogs, now);
    const summary = pulseSummary(pulse);
    const isDeloadWeek = directive === "deload";
    const next = ph.nextPhase ?? "next";
    if (isDeloadWeek && week >= weeks) {
      // The block's last week is its deload: the block ends — the card says so and
      // briefs the NEXT block (the deload is already planned; it isn't the brief).
      signals.push({
        ...owner,
        id: `block-ending:${program.id}`,
        kind: "block-ending",
        severity: "attention",
        title: `${ph.phase} block ends this week — deload, then ${ph.nextPhase ?? "the next block"}`,
        evidence: `Week ${week} of ${weeks} on “${program.name}” is the planned deload (${deloadRules}). Next: ${ph.nextPhase ?? "new block"}.${summary ? ` Block so far: ${summary}.` : ""}`,
        prefillNote: `The ${ph.phase} block (${weeks} weeks) ends with this week's deload. Draft the ${next} block, progressing loads from the last full training week's logged numbers.`,
        templateHint: "tpl-block-structure",
      });
    } else {
      if (isDeloadWeek) {
        // A mid-block deload is already in the plan: a heads-up, no draft to start.
        signals.push({
          ...owner,
          id: `deload-week:${program.id}`,
          kind: "deload-week",
          severity: "info",
          title: `Deload week — week ${week} of ${weeks}`,
          evidence: `Planned light week for “${program.name}”. Deload: ${deloadRules}.`,
        });
      }
      if (!isDeloadWeek && week >= weeks) {
        signals.push({
          ...owner,
          id: `block-ending:${program.id}`,
          kind: "block-ending",
          severity: "urgent",
          title: `Block complete — plan ${ph.nextPhase ?? "next block"}`,
          evidence: `“${program.name}” (${ph.phase}) ran its ${weeks} planned weeks.${summary ? ` Block delivered: ${summary}.` : ""}`,
          prefillNote: `The ${ph.phase} block (${weeks} weeks) is complete. Draft the ${next} block, progressing loads from the final week's logged numbers.`,
          templateHint: "tpl-block-structure",
        });
      } else if (!hasTransition && week >= weeks - 1) {
        signals.push({
          ...owner,
          id: `block-ending:${program.id}`,
          kind: "block-ending",
          severity: "attention",
          title: `${ph.phase} block ends after next week`,
          evidence: `Week ${week} of ${weeks} on “${program.name}”. Next: ${ph.nextPhase ?? "new block"}.${summary ? ` So far: ${summary}.` : ""}`,
          prefillNote: `The ${ph.phase} block reaches its ${weeks}-week limit after next week. Draft the ${next} block now, progressing loads from the most recent logged numbers.`,
          templateHint: "tpl-block-structure",
        });
      }
    }

    // Scheme-aware rules: the plan says what each week SHOULD do — compare with reality.
    if (directive === "transition" && week < weeks) {
      signals.push({
        ...owner,
        id: `transition:${program.id}:w${week}`,
        kind: "transition-due",
        severity: "attention",
        title: `Transition week ${week} — draft the shift`,
        evidence: `Scheme says transition: introduce movement variants, cut volume ~20%.${summary ? ` Block so far: ${summary}.` : ""}`,
        prefillNote: `Transition week (${week}/${weeks}) of the ${ph.phase} block: shift toward ${ph.nextPhase ?? "the next phase"}. Cut volume ~20%, introduce variant movements, hold loads steady.`,
        templateHint: "tpl-block-structure",
      });
    }

    const daysIn = daysIntoBlock(program, logs, now);
    if (week < weeks && daysIn % 7 >= 5) {
      const next = scheme.find((w) => w.week === week + 1) ?? null;
      signals.push({
        ...owner,
        id: `week-ending:${program.id}:w${week + 1}`,
        kind: "week-ending",
        severity: "info",
        title: `Week ${week} of ${weeks} ends soon — draft week ${week + 1}`,
        evidence:
          `“${program.name}” rolls into week ${week + 1}` +
          (next ? ` — directive ${next.directive}` +
            (next.target
              ? ` (target ${next.target.deltaPercent >= 0 ? "+" : ""}${next.target.deltaPercent}% ${next.target.metric.replace("_", " ")})`
              : "")
            : " — no directive set for that week") +
          `. Re-draft it from this week's logs.`,
        prefillNote: `Re-draft week ${week + 1} of the ${ph.phase} block from this week's logged numbers.`,
        targetWeek: week + 1,
      });
    }

    const cur = pulse.find((w) => w.week === week);
    const prev = pulse.find((w) => w.week === week - 1);
    if (cur && prev && !cur.plannedOnly && !prev.plannedOnly) {
      const t = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)}t` : `${Math.round(kg)}kg`);
      if (directive === "+volume" && prev.overallVolume > 0 && cur.overallVolume <= prev.overallVolume * 1.03) {
        signals.push({
          ...owner,
          id: `offplan-vol:${program.id}:w${week}`,
          kind: "off-plan",
          severity: "attention",
          title: `Planned +volume — overall volume came in flat`,
          evidence: `Week ${week} directive is +volume, but logged overall volume is ${t(cur.overallVolume)} vs ${t(prev.overallVolume)} last week. Add a set, or check what got skipped.`,
          prefillNote: `Week ${week} should add volume but last week came in flat — draft this week's sessions with one extra working set on the main lifts.`,
        });
      }
      // Main lifts (role power/primary, else every loaded non-timed lift) logged in
      // both weeks; the rule fires only when none of them moved more than 1 %.
      const main = mainLiftIds(program);
      const compared = Object.keys(cur.e1rmByExercise)
        .filter((id) => (main ? main.has(id) : true) && (prev.e1rmByExercise[id] ?? 0) > 0)
        .map((id) => ({ id, now: cur.e1rmByExercise[id], before: prev.e1rmByExercise[id] }))
        .sort((x, y) => y.now - x.now);
      if (directive === "+intensity" && compared.length > 0 && compared.every((c) => c.now <= c.before * 1.01)) {
        const lifts = compared.map((c) => `${nameOf(c.id)} ${Math.round(c.before)} → ${Math.round(c.now)}`).join(", ");
        signals.push({
          ...owner,
          id: `offplan-int:${program.id}:w${week}`,
          kind: "off-plan",
          severity: "attention",
          title: `Planned +intensity — main lifts' e1RM didn't move`,
          evidence: `Week ${week} directive is +intensity, but no main lift's e1RM rose more than 1 % on last week (${lifts} kg). Repeat the loads, or consider the early transition.`,
          prefillNote: `Week ${week} should push intensity but loads stalled — draft sessions that repeat last week's loads with a rep target bump instead.`,
        });
      }
      if (directive === "+volume" && cur.avgRpe != null && cur.avgRpe >= 8.5 && (prev.avgRpe ?? 0) < cur.avgRpe) {
        signals.push({
          ...owner,
          id: `fatigue:${program.id}:w${week}`,
          kind: "off-plan",
          severity: "info",
          title: `+volume planned, but RPE is at the ceiling`,
          evidence: `Avg RPE this week: ${cur.avgRpe} (last week ${prev.avgRpe ?? "—"}). Body may not absorb more volume — consider holding instead.`,
          prefillNote: `Planned +volume but avg RPE is ${cur.avgRpe} — hold volume at last week's level this week instead of adding.`,
        });
      }
    }
  }

  // Adherence: exercise sessions done vs sessions DUE SO FAR. Each planned session counts once
  // however often it was logged (`sessionKeyOf`), exercise logs only (cardio never inflates), so the weekly rate is the program week's EXERCISE session
  // count, falling back to the client's sessionsPerWeek when the week has no exercise session doc.
  // Due = rate × elapsed days ÷ 7 from tracking start (trackingStartDate: the anchor, or the
  // activation day when Week 1 was set to start earlier) — weeks before it are never missed —
  // and the rule waits a full week before judging.
  // Suppressed near block end — the block-ending review already brings the trainer in.
  const phaseSignalExists = signals.some((s) => s.kind === "block-ending" || s.kind === "deload-week");
  const elapsedDays = daysTracked(program, programLogs, now);
  const plannedExerciseSessions = weekSessions(program.weeks, week).filter((s) => s.kind !== "cardio").length;
  const perWeek = plannedExerciseSessions > 0 ? plannedExerciseSessions : (clientSessionsPerWeek ?? 0);
  const expected = (perWeek * elapsedDays) / 7;
  const tracked = trackingStartDate(program, programLogs);
  const counted = programLogs.filter((l) => l.kind !== "cardio" && !isSkippedLog(l) && l.date.slice(0, 10) >= tracked);
  const logged = new Set(counted.map(sessionKeyOf(program, programLogs))).size;
  if (pos.state === "running" && !phaseSignalExists && elapsedDays >= 7 && expected > 0 && logged / expected < 0.6) {
    signals.push({
      ...owner,
      id: `adherence:${program.id}`,
      kind: "adherence",
      severity: "attention",
      title: "Low adherence — check in",
      evidence: `${logged} of ~${Math.round(expected)} exercise sessions due so far (${perWeek}/week over ${elapsedDays} days since the block started).`,
      altHref: `/clients/${program.clientId}`,
      altLabel: "Review member",
    });
  }

  const creep = rpeCreep(program, programLogs, nameOf);
  if (creep) signals.push({ ...creep, ...owner });
  const stalled = stall(program, programLogs, nameOf, timedSetTest(program));
  if (stalled) signals.push({ ...stalled, ...owner });

  return signals;
}

/** Cardio pace check, merged by each signal caller next to computeSignals.
 *  The target is a weekly client attribute, so it runs with or without an
 *  active program (`owner.programId` null). The week is `weekStart`'s 7 days
 *  (`cardioWeekStart`: the block week, else Mon–Sun; Monday by default). Pace is
 *  pro-rated from the later of `weekStart` and the client's creation day (today
 *  counts), and the rule fires when done < 0.6 × target × elapsed/7 — no rounding —
 *  from day 4 of the week. Nothing is due on the day the client was created. After the
 *  block has ended (`ended`: `cardioTargetEnded`) there is no target to be behind on. */
export function cardioBehindSignal(
  owner: { programId: string | null; clientId: string | null },
  target: CardioTarget,
  logs: CardioCountLog[],
  now: number = Date.now(),
  clientCreatedAt?: string | null,
  weekStart: string = isoWeekStart(new Date(now)),
  ended = false
): Signal | null {
  if (ended) return null;
  const today = localDateOf(now);
  const dayOfWeek = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) / 86_400_000) + 1;
  if (dayOfWeek < 4) return null; // from day 4 of the week
  const created = clientCreatedAt ? localDateOf(Date.parse(clientCreatedAt)) : null;
  if (created === today) return null;
  const start = created && created > weekStart ? created : weekStart;
  const elapsedDays = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
  const label = cardioUnitLabel(target.unit);
  const done = cardioDone(target, cardioWeekTotals(logs, weekStart));
  const expected = 0.6 * target.value * (elapsedDays / 7);
  if (done >= expected) return null;
  const isoWeekday = (new Date(now).getDay() + 6) % 7 + 1; // 1=Mon … 7=Sun
  const dayName = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][isoWeekday - 1];
  return {
    id: `cardio-behind:${owner.clientId}`,
    kind: "cardio-behind",
    severity: "attention",
    title: "Cardio behind weekly target",
    evidence: `${done} of ${target.value} ${label} logged this week — pace expects ≥ ${Math.ceil(expected)} by ${dayName}.`,
    programId: owner.programId,
    clientId: owner.clientId,
    altHref: `/clients/${owner.clientId}`,
    altLabel: "Review member",
  };
}

/** The key prefix for cardio pain in the per-exercise map: "cardio:Running". */
const CARDIO_PAIN = "cardio:";

/** How far back a pain flag still raises a signal. */
export const PAIN_FLAG_DAYS = 14;

/** Pain check, merged by each signal caller next to computeSignals: one signal
 *  per client + exercise with a pain flag (or a skip for pain) in the last
 *  14 days, citing each date and note. Cardio pain (reported on the log, or a
 *  session skipped for pain) raises the same signal, per modality. A strength session
 *  skipped whole raises one for the session, naming its exercises, not one each. The id
 *  carries the newest flag's date, so a fresh flag after a snooze shows again. */
export function painFlagSignals(
  owner: { programId: string | null; clientId: string | null },
  logs: (Pick<SignalLog, "date" | "flags"> & Partial<Pick<SignalLog, "cardio" | "kind" | "sets" | "programSessionId">>)[],
  nameOf: (id: string) => string,
  now: number = Date.now()
): Signal[] {
  const today = localDateOf(now);
  const since = localDateOf(Date.parse(`${today}T12:00:00Z`) - PAIN_FLAG_DAYS * 86_400_000);
  const signals: Signal[] = [];
  const byExercise = new Map<string, { date: string; note?: string; skipped: boolean }[]>();
  for (const log of logs) {
    const date = log.date.slice(0, 10);
    if (date <= since || date > today) continue;
    const painful = (log.flags ?? []).filter(isPainFlag);
    if (painful.length > 1 && log.kind !== "cardio" && isSkippedLog(log)) {
      const cites = painful.map((f) => `${nameOf(f.exerciseId)}${f.note?.trim() ? ` “${f.note.trim()}”` : ""}`).join(", ");
      signals.push({
        id: `pain-flag:${owner.clientId}:session:${log.programSessionId ?? "freestyle"}:${date}`,
        kind: "pain-flag",
        severity: "attention",
        title: "Pain flagged — whole session skipped",
        evidence: `Skipped the session on ${shortDate(date)} because of pain: ${cites}. Check in before loading it again.`,
        programId: owner.programId,
        clientId: owner.clientId,
        altHref: `/clients/${owner.clientId}`,
        altLabel: "Review member",
      });
      continue;
    }
    for (const f of painful) {
      const list = byExercise.get(f.exerciseId) ?? [];
      list.push({ date, note: f.note?.trim() || undefined, skipped: f.kind === "skipped" });
      byExercise.set(f.exerciseId, list);
    }
    const c = log.cardio;
    if (c && (c.pain?.reported || c.skipped?.reason === "pain")) {
      const key = `${CARDIO_PAIN}${c.modality}`;
      const list = byExercise.get(key) ?? [];
      list.push({ date, note: c.pain?.note?.trim() || undefined, skipped: c.skipped?.reason === "pain" });
      byExercise.set(key, list);
    }
  }
  for (const [exId, hits] of byExercise) {
    hits.sort((a, b) => b.date.localeCompare(a.date));
    const name = exId.startsWith(CARDIO_PAIN) ? exId.slice(CARDIO_PAIN.length) : nameOf(exId);
    const cites = hits
      .map((h) => `${shortDate(h.date)}${h.skipped ? " (skipped)" : ""}${h.note ? ` “${h.note}”` : ""}`)
      .join("; ");
    signals.push({
      id: `pain-flag:${owner.clientId}:${exId}:${hits[0].date}`,
      kind: "pain-flag",
      severity: "attention",
      title: `Pain flagged — ${name}${hits.length > 1 ? ` ×${hits.length}` : ""}`,
      evidence: `${name}: pain in the last ${PAIN_FLAG_DAYS} days — ${cites}. Check in before loading it again.`,
      programId: owner.programId,
      clientId: owner.clientId,
      altHref: `/clients/${owner.clientId}`,
      altLabel: "Review member",
    });
  }
  return signals;
}

/** How far back a readiness rating or a client's note still raises a signal. */
export const READINESS_DAYS = 7;

/** Logs dated in the last `days` days up to today, newest first. */
function recentLogs<L extends Pick<SignalLog, "date">>(logs: readonly L[], days: number, now: number): L[] {
  const today = localDateOf(now);
  const since = localDateOf(Date.parse(`${today}T12:00:00Z`) - days * 86_400_000);
  return logs
    .filter((l) => l.date.slice(0, 10) > since && l.date.slice(0, 10) <= today)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Low readiness, merged by each signal caller next to computeSignals: the client
 *  slept badly and is very sore going in (sleep ≤ 2 and soreness ≥ 4), or rated
 *  energy ≤ 3 in each of their last two rated sessions — within the last 7 days.
 *  Cites the logged values; the id carries the newest cited date, so a fresh low
 *  day after a snooze shows again. */
export function lowReadinessSignals<L extends Pick<SignalLog, "date" | "perceivedEnergy" | "readiness">>(
  owner: { programId: string | null; clientId: string | null },
  logs: readonly L[],
  now: number = Date.now()
): Signal[] {
  const recent = recentLogs(logs, READINESS_DAYS, now);
  const cites: { date: string; text: string }[] = [];
  const beatUp = recent.find((l) => l.readiness?.sleep != null && l.readiness?.soreness != null);
  if (beatUp && beatUp.readiness!.sleep! <= 2 && beatUp.readiness!.soreness! >= 4) {
    cites.push({ date: beatUp.date.slice(0, 10), text: `sleep ${beatUp.readiness!.sleep}/5, soreness ${beatUp.readiness!.soreness}/5` });
  }
  const rated = recent.filter((l) => l.perceivedEnergy != null).slice(0, 2);
  if (rated.length === 2 && rated.every((l) => l.perceivedEnergy! <= 3)) {
    for (const l of rated) cites.push({ date: l.date.slice(0, 10), text: `energy ${l.perceivedEnergy}/10` });
  }
  if (cites.length === 0) return [];
  const newest = cites.map((c) => c.date).sort().at(-1)!;
  const byDate = new Map<string, string[]>();
  for (const c of cites) byDate.set(c.date, [...(byDate.get(c.date) ?? []), c.text]);
  const evidence = [...byDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([d, parts]) => `${shortDate(d)}: ${parts.join(", ")}`)
    .join("; ");
  return [
    {
      id: `low-readiness:${owner.clientId}:${newest}`,
      kind: "low-readiness",
      severity: "attention",
      title: "Low readiness — check in before loading",
      evidence: `Member-reported going in — ${evidence}. Consider holding loads or trimming volume.`,
      programId: owner.programId,
      clientId: owner.clientId,
      altHref: `/clients/${owner.clientId}`,
      altLabel: "Review member",
    },
  ];
}

const NOTE_QUOTE_MAX = 140;

/** Client notes, merged by each signal caller next to computeSignals: one signal per
 *  client quoting every note they wrote on their own logs in the last 7 days, newest
 *  first. The coach's own notes never raise it. The id carries the newest note's date. */
export function clientNoteSignals<L extends Pick<SignalLog, "date" | "notes" | "loggedBy">>(
  owner: { programId: string | null; clientId: string | null },
  logs: readonly L[],
  now: number = Date.now()
): Signal[] {
  const notes = recentLogs(logs, READINESS_DAYS, now).filter((l) => l.loggedBy === "client" && l.notes?.trim());
  if (notes.length === 0) return [];
  const quote = (n: string) => {
    const t = n.trim().replace(/\s+/g, " ");
    return t.length > NOTE_QUOTE_MAX ? `${t.slice(0, NOTE_QUOTE_MAX - 1)}…` : t;
  };
  return [
    {
      id: `client-note:${owner.clientId}:${notes[0].date.slice(0, 10)}`,
      kind: "client-note",
      severity: "info",
      title: notes.length > 1 ? `${notes.length} notes from the member` : "Note from the member",
      evidence: notes.map((l) => `${shortDate(l.date.slice(0, 10))} “${quote(l.notes!)}”`).join("; "),
      programId: owner.programId,
      clientId: owner.clientId,
      altHref: `/clients/${owner.clientId}`,
      altLabel: "Review member",
    },
  ];
}

/** Sessions the client logged themselves, merged by each signal caller next to
 *  computeSignals: one info signal per client covering their own logs in the last
 *  7 days, newest first — each session's name and date, quoting its note. A session they
 *  noted as not done says so and never reads as logged. The id
 *  carries the newest log (its id, else its date), so the next log re-raises it
 *  after "Seen". Coach-entered logs never raise it. */
export function clientLogSignals<L extends Pick<SignalLog, "date" | "notes" | "loggedBy" | "kind" | "cardio" | "id" | "sessionName"> & SkippableLog>(
  owner: { programId: string | null; clientId: string | null },
  logs: readonly L[],
  now: number = Date.now()
): Signal[] {
  const own = recentLogs(logs, READINESS_DAYS, now).filter((l) => l.loggedBy === "client");
  if (own.length === 0) return [];
  const nameOf = (l: L) => l.sessionName?.trim() || (l.kind === "cardio" && l.cardio?.modality ? l.cardio.modality : "Workout");
  const quote = (n: string) => {
    const t = n.trim().replace(/\s+/g, " ");
    return t.length > NOTE_QUOTE_MAX ? `${t.slice(0, NOTE_QUOTE_MAX - 1)}…` : t;
  };
  const newest = own[0];
  const done = own.filter((l) => !isSkippedLog(l));
  return [
    {
      id: `client-log:${owner.clientId}:${newest.id ?? newest.date.slice(0, 10)}`,
      kind: "client-log",
      severity: "info",
      title: done.length > 1 ? `Logged ${done.length} sessions` : done.length ? `Logged ${nameOf(done[0])}` : own.length > 1 ? `${own.length} sessions not done` : `${nameOf(newest)} not done`,
      evidence: own
        .map((l) => `${nameOf(l)} · ${shortDate(l.date.slice(0, 10))}${isSkippedLog(l) ? " · not done" : ""}${l.notes?.trim() ? ` “${quote(l.notes)}”` : ""}`)
        .join("; "),
      programId: owner.programId,
      clientId: owner.clientId,
      altHref: `/clients/${owner.clientId}`,
      altLabel: "Review member",
    },
  ];
}
