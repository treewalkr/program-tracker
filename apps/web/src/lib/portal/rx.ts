import { cardioTotals, recoveryCount, type CardioMetric, type CardioIntervalType, type CardioLog, type PortalCardioInterval, type PortalCardioPrescription, type PortalLastSet, type PortalSet } from "@pt/shared";
import { formatDuration } from "$lib/ui/input/duration";
import { coachIntensity } from "$lib/cardioLine";
import { paceField, targetMetric } from "$lib/cardioTarget";

export { coachIntensity };
import { loadIn } from "@pt/shared";
import { showDistance, showWeight, units } from "$lib/units.svelte";
import type { MessageKey } from "./messages";

/**
 * A prescription as a client reads it, in their language: "4 × 8–12 · 60 kg ·
 * RPE 8 · rest 2 min". Pure — the caller passes the portal's `t`.
 */
type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ""));

/** One set's target, without the set count: "6 reps", "8–12 reps", "45 s". */
export function setTarget(s: PortalSet, t: T): string {
  if (s.durationSeconds != null) return t("rx.seconds", { n: s.durationSeconds });
  if (s.amrap) return s.reps > 0 ? t("rx.amrapMin", { n: s.reps }) : t("rx.amrap");
  if (s.repsMin != null && s.repsMin < s.reps) return t("rx.repsRange", { min: s.repsMin, max: s.reps });
  return t("rx.reps", { n: s.reps });
}

/** Bare target for "4 × 8" — rep counts lose their unit. */
function bareTarget(s: PortalSet, t: T): string {
  if (s.durationSeconds != null || s.amrap) return setTarget(s, t);
  return s.repsMin != null && s.repsMin < s.reps ? `${s.repsMin}–${s.reps}` : String(s.reps);
}

const uniq = <V>(vs: V[]) => [...new Set(vs)];

/** Stored kg in the member's unit: "60 kg", "≈ 82.5 lb" on the plate grid (several: "50 / 55 / 60 kg"). */
export function weightText(kgs: number | number[], t: T): string {
  const loads = (Array.isArray(kgs) ? kgs : [kgs]).map((kg) => loadIn(kg, units.weight));
  const list = loads.map((l) => num(l.value)).join(" / ");
  const text = units.weight === "lb" ? t("rx.lb", { n: list }) : t("rx.kg", { n: list });
  return loads.some((l) => l.approx) ? `≈ ${text}` : text;
}

/** A weight that was lifted, in the member's unit: exactly converted ("61.2 kg", "134.9 lb"), never moved to a plate. */
export const doneWeightText = (kg: number, t: T): string => (units.weight === "lb" ? t("rx.lb", { n: num(showWeight(kg)) }) : t("rx.kg", { n: num(kg) }));

/** Stored km in the member's unit: "5.2 km", "3.23 mi". */
export function distanceText(km: number, t: T): string {
  return units.distance === "mi" ? t("rx.mi", { n: num2(showDistance(km, "mi")) }) : t("rx.km", { n: num2(km) });
}

const num2 = (n: number) => String(Math.round(n * 100) / 100);

/** Rest as "2 min" / "90 s". */
export function restText(seconds: number, t: T): string {
  if (seconds >= 60 && seconds % 30 === 0) return t("rx.minutes", { n: num(seconds / 60) });
  return t("rx.seconds", { n: seconds });
}

/** The parts of an exercise's prescription, each a short chip. */
export function setParts(sets: PortalSet[], t: T): string[] {
  if (sets.length === 0) return [];
  const parts: string[] = [];
  const targets = uniq(sets.map((s) => bareTarget(s, t)));
  parts.push(targets.length === 1 ? t("rx.sets", { n: sets.length, reps: targets[0] }) : sets.map((s) => bareTarget(s, t)).join(" / "));

  const kgs = sets.map((s) => s.targetWeightKg).filter((k): k is number => k != null && k > 0);
  const distinctKg = uniq(kgs);
  if (distinctKg.length === 1) parts.push(weightText(distinctKg[0], t));
  else if (distinctKg.length > 1) parts.push(weightText(kgs, t));

  const efforts = sets.map((s) => (s.targetRpe == null ? null : s.targetRpeMin != null ? `${num(s.targetRpeMin)}–${num(s.targetRpe)}` : num(s.targetRpe)));
  const distinctEffort = uniq(efforts.filter((e): e is string => e != null));
  if (distinctEffort.length === 1) parts.push(t("rx.rpe", { n: distinctEffort[0] }));
  else if (distinctEffort.length > 1) parts.push(t("rx.rpe", { n: `${distinctEffort[0]}→${distinctEffort[distinctEffort.length - 1]}` }));
  else {
    const rir = uniq(sets.map((s) => s.targetRir).filter((r): r is number => r != null));
    if (rir.length === 1) parts.push(t("rx.rir", { n: num(rir[0]) }));
  }

  const tempo = sets.find((s) => s.tempo)?.tempo;
  if (tempo) parts.push(t("rx.tempo", { t: tempo }));
  const rest = sets.find((s) => s.restSeconds != null && s.restSeconds > 0)?.restSeconds;
  if (rest) parts.push(t("rx.rest", { t: restText(rest, t) }));
  return parts;
}

/** A time as the client reads it: "2 min", "45 s", "1:30 min". */
export function durationText(sec: number, t: T): string {
  if (sec < 60) return t("rx.seconds", { n: sec });
  return t("rx.minutes", { n: sec % 60 === 0 ? sec / 60 : formatDuration(sec) });
}

/** A distance in metres: "400 m" under a kilometre (track reps stay in metres), else "1.6 km" / "0.99 mi". */
export function metresText(m: number, t: T): string {
  return m < 1000 ? t("rx.metres", { n: m }) : distanceText(m / 1000, t);
}

/** A pace target in the modality's metric: "5:20 /km" (run, walk), "1:50 /500 m" (row, ski), "30 km/h" (bike); null for none. */
export function paceText(secPerKm: number, t: T, metric: CardioMetric = "pace"): string | null {
  if (metric === "split") return `${formatDuration(Math.round(secPerKm / 2))} ${t("unit.per500m")}`;
  // the coach's editor shows the same snapped figure (32.5 km/h, 9:05 /mi), not the whole-second drift
  if (metric === "speed") {
    const v = paceField("speed", units.distance)!.show(secPerKm);
    return units.distance === "mi" ? `${num1(v)} ${t("unit.mph")}` : `${num1(v)} ${t("unit.kmh")}`;
  }
  if (metric === "none") return null;
  return units.distance === "mi" ? t("rx.paceMi", { t: formatDuration(paceField("pace", "mi")!.show(secPerKm)) }) : t("rx.pace", { t: formatDuration(secPerKm) });
}
const num1 = (n: number) => String(Math.round(n * 10) / 10);

/** The metric the portal reads a pace in (a coach's own modality, unknown here, keeps pace per km). */
export const portalMetric = (modality: string | null | undefined): CardioMetric => targetMetric(modality);
const bpmText = (b: { min: number; max: number }) => `${b.min}–${b.max} bpm`;

/** A cardio prescription's parts: "40 min · zone 2 · 123–148 bpm · 5 km · RPE 4 · easy". */
export function cardioParts(c: Pick<PortalCardioPrescription, "durationMin" | "hrZone" | "distanceKm" | "targetRpe" | "intensity" | "hrBpm" | "paceSecPerKm" | "intervals"> & { modality?: string }, t: T): string[] {
  const parts: string[] = [];
  // a session built from intervals shows its total time, as the coach's editor adds it up
  const total = c.intervals?.length ? cardioTotals({ intervals: c.intervals.map((iv) => ({ ...iv })) }) : null;
  const metric = portalMetric(c.modality);
  if (total) {
    if (total.durationSec) parts.push(durationText(total.durationSec, t));
    // a distance-only part: the timed minutes around it still count ("30 min + 4.8 km")
    if (!total.durationSec && total.timedSec > 0 && total.distanceM > 0) parts.push(`${durationText(total.timedSec, t)} + ${metresText(total.distanceM, t)}`);
    else if (total.distanceM > 0) parts.push(metresText(total.distanceM, t));
  } else {
    if (c.durationMin) parts.push(t("rx.minutes", { n: c.durationMin }));
    if (c.hrZone) parts.push(t("rx.zone", { n: c.hrZone }));
    if (c.hrBpm) parts.push(bpmText(c.hrBpm));
    if (c.distanceKm) parts.push(distanceText(c.distanceKm, t));
    const pace = c.paceSecPerKm ? paceText(c.paceSecPerKm, t, metric) : null;
    if (pace) parts.push(pace);
  }
  if (c.targetRpe) parts.push(t("rx.rpe", { n: num(c.targetRpe) }));
  const intensity = coachIntensity(c.intensity);
  if (intensity) parts.push(intensity);
  return parts;
}

/** What the member logged, for the done card: "42:05 · 6.4 km · RPE 4". */
export function cardioActualParts(c: Pick<CardioLog, "durationSec" | "durationMin" | "distanceKm" | "rpe">, t: T): string[] {
  const parts: string[] = [];
  const sec = c.durationSec ?? (c.durationMin ? c.durationMin * 60 : null);
  if (sec) parts.push(formatDuration(sec));
  if (c.distanceKm) parts.push(distanceText(c.distanceKm, t));
  if (c.rpe) parts.push(t("rx.rpe", { n: num(c.rpe) }));
  return parts;
}

/** One line of the session's intervals, in order, as the client reads it. */
export interface IntervalLine {
  key: string;
  kind: "easy" | "work" | "recovery";
  name: string;
  /** "10 min", "2 min × 5", "400 m × 6". */
  amount: string;
  zone: string | null;
  bpm: string | null;
  /** RPE, pace, or "between hard reps". */
  extra: string | null;
  notes: string | null;
}

const kindOf = (type: CardioIntervalType): IntervalLine["kind"] =>
  type === "work" ? "work" : type === "active_recovery" || type === "passive_recovery" ? "recovery" : "easy";

function amountOf(p: { durationSec?: number; distanceM?: number }, times: number, t: T): string {
  const base = p.durationSec ? durationText(p.durationSec, t) : p.distanceM ? metresText(p.distanceM, t) : "";
  return times > 1 && base ? `${base} × ${times}` : base;
}

/** The intervals line by line: each block, then its recovery between reps. */
export function intervalLines(intervals: readonly PortalCardioInterval[], t: T, metric: CardioMetric = "pace"): IntervalLine[] {
  const out: IntervalLine[] = [];
  for (const iv of intervals) {
    const reps = iv.repeat ?? 1;
    const extra = [iv.rpe != null ? t("rx.rpe", { n: num(iv.rpe) }) : null, iv.paceSecPerKm ? paceText(iv.paceSecPerKm, t, metric) : null].filter(Boolean).join(" · ");
    out.push({
      key: iv.id,
      kind: kindOf(iv.type),
      name: t(`iv.${iv.type}`),
      amount: amountOf(iv, reps, t),
      zone: iv.hrZone ? t("iv.zone", { n: iv.hrZone }) : null,
      bpm: iv.hrBpm ? bpmText(iv.hrBpm) : null,
      extra: extra || null,
      notes: iv.notes ?? null,
    });
    const recs = recoveryCount(iv);
    if (iv.recovery && recs > 0) {
      out.push({
        key: `${iv.id}:rec`,
        kind: "recovery",
        name: t(`iv.${iv.recovery.type}`),
        amount: amountOf(iv.recovery, recs, t),
        zone: iv.recovery.hrZone ? t("iv.zone", { n: iv.recovery.hrZone }) : null,
        bpm: iv.recovery.hrBpm ? bpmText(iv.recovery.hrBpm) : null,
        extra: [iv.recoveryAfterLast ? t("iv.afterEach") : t("iv.between"), iv.recovery.paceSecPerKm ? paceText(iv.recovery.paceSecPerKm, t, metric) : null].filter(Boolean).join(" · "),
        notes: null,
      });
    }
  }
  return out;
}

/** "62.5 kg × 8 · RPE 8", or "BW × 12" with no load — what the client did last time; RPE only when they gave it. */
export function lastSetText(s: Pick<PortalLastSet, "weightKg" | "reps" | "rpe">, t: T): string {
  const work = s.weightKg != null && s.weightKg > 0 ? t("rx.lastReps", { kg: doneWeightText(s.weightKg, t), reps: s.reps }) : t("rx.lastBw", { reps: s.reps });
  return s.rpe != null ? `${work} · ${t("rx.rpe", { n: num(s.rpe) })}` : work;
}
