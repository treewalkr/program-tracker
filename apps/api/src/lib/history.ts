import type { SessionLogRow, SetLogRow } from "@pt/db";
import { estimate1rm, isPainFlag, logSkip, type SessionFlag } from "@pt/shared";
import type { ExerciseHistoryEntry } from "../ai/prompt";

export interface HistoryInput {
  logs: SessionLogRow[];
  sets: SetLogRow[];
  catalog: { id: string; name: string }[];
  /** Max recent sets listed per exercise. */
  perExercise?: number;
  /** Exercises prescribed as timed holds — their `reps` are seconds (see timedIdsOf). */
  timedExerciseIds?: Set<string>;
  /** Program-exercise slots prescribed as timed holds (covers swapped-in exercises). */
  timedSlotIds?: Set<string>;
}

const DEFAULT_PER_EXERCISE = 6;

/** A set's `reps` are seconds when its exercise or the slot it was logged against is timed. */
function isTimedSet(set: { exerciseId: string; programExerciseId?: string | null }, ids?: Set<string>, slots?: Set<string>): boolean {
  return (ids?.has(set.exerciseId) ?? false) || (set.programExerciseId != null && (slots?.has(set.programExerciseId) ?? false));
}

/**
 * Group logged sets (working and back-off) per exercise: recent set strings (oldest→newest)
 * plus best estimated 1RM. Shared by the AI prompt context and the trainer
 * history endpoint.
 */
export function buildHistory({
  logs,
  sets,
  catalog,
  perExercise = DEFAULT_PER_EXERCISE,
  timedExerciseIds,
  timedSlotIds,
}: HistoryInput): ExerciseHistoryEntry[] {
  const logIds = new Set(logs.map((l) => l.id));
  const nameById = new Map(catalog.map((e) => [e.id, e.name]));

  const byExercise = new Map<string, { name: string; sets: string[]; best: number }>();

  for (const set of sets) {
    if (!logIds.has(set.sessionLogId)) continue;
    const name = nameById.get(set.exerciseId);
    if (!name) continue; // exercise outside trainer's catalog — ignore

    const weight = set.weightKg ? Number(set.weightKg) : 0;
    const rpe = set.rpe ? Number(set.rpe) : null;
    const timed = isTimedSet(set, timedExerciseIds, timedSlotIds);
    const entry = byExercise.get(set.exerciseId) ?? { name, sets: [], best: 0 };
    // no load on a set with reps is bodyweight: say so, as the trainer's own history does
    const load = weight ? `${weight}kg × ` : timed ? "" : "BW × ";
    entry.sets.push(`${load}${set.reps}${timed ? " s" : ""}${rpe !== null ? ` @ RPE ${rpe}` : ""}`);
    if (!timed) entry.best = Math.max(entry.best, estimate1rm(weight, set.reps));
    byExercise.set(set.exerciseId, entry);
  }

  return [...byExercise.entries()].map(([id, h]) => ({
    exerciseName: h.name,
    exerciseId: id,
    recentSets: h.sets.slice(-perExercise),
    bestE1rm: h.best,
  }));
}

// ---------------------------------------------------------------------------
// Dated training log — what the AI chat and drafting prompts are grounded in (F11)
// ---------------------------------------------------------------------------

/**
 * Prompt budget for the dated training log. Newest weeks render set by set;
 * when the full log would exceed this, older weeks collapse into per-lift
 * best/total summary lines (and, past that, are dropped with a note).
 */
export const HISTORY_TOKEN_BUDGET = 4000;

/** Rough token count (~4 chars per token) — good enough for a budget guard. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface TrainingLogInput {
  logs: (Pick<SessionLogRow, "id" | "date" | "kind" | "cardio" | "programSessionId"> &
    Partial<Pick<SessionLogRow, "perceivedEnergy" | "readiness" | "flags">>)[];
  sets: (Pick<SetLogRow, "sessionLogId" | "exerciseId" | "setNumber" | "type" | "weightKg" | "reps" | "rpe"> &
    Partial<Pick<SetLogRow, "programExerciseId">>)[];
  catalog: { id: string; name: string }[];
  /** Exercises prescribed as timed holds — their `reps` are seconds. */
  timedExerciseIds?: Set<string>;
  /** Program-exercise slots prescribed as timed holds (covers swapped-in exercises). */
  timedSlotIds?: Set<string>;
  /** programSessionId → "Session 2 (Upper)"; unknown/null ids read as Freestyle/Cardio. */
  sessionLabels?: Map<string, string>;
  /** Log id → the session it did (`sessionKeysOf`), so a week's line counts one logged twice once; without it, by its session id. */
  sessionKeys?: Map<string, unknown>;
  budgetTokens?: number;
}

type LogRow = TrainingLogInput["logs"][number];
type SetRow = TrainingLogInput["sets"][number];

interface ParsedSet {
  exerciseId: string;
  setNumber: number;
  backoff: boolean;
  weight: number;
  reps: number;
  rpe: number | null;
  timed: boolean;
}

function fmtSet(p: ParsedSet): string {
  const rpe = p.rpe !== null ? `@${p.rpe}` : "";
  if (p.timed) return `${p.weight ? `${p.weight}kg×` : ""}${p.reps}s${rpe}`;
  return `${p.weight ? p.weight : "bw"}×${p.reps}${rpe}`;
}

function cardioText(c: NonNullable<LogRow["cardio"]>): string {
  const details = [
    c.durationMin != null ? `${c.durationMin} min` : null,
    c.hrZone != null ? `zone ${c.hrZone}` : null,
    c.intensity || null,
    c.rpe != null ? `RPE ${c.rpe}` : null,
    c.distanceKm != null ? `${c.distanceKm} km` : null,
  ]
    .filter(Boolean)
    .join(", ");
  return details ? `${c.modality} ${details}` : c.modality;
}

/** "not done (pain)" — a session the member or coach noted as skipped, and why. */
const notDoneText = (skip: NonNullable<ReturnType<typeof logSkip>>): string => `not done${skip.reasons.length ? ` (${skip.reasons.join(", ")})` : ""}`;

/** Monday (UTC calendar math, so TZ never shifts it) of an ISO date. */
function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Group sets by exercise in first-seen order; working sets before back-offs, then by set number. */
function byExercise(sets: ParsedSet[]): [string, ParsedSet[]][] {
  const groups = new Map<string, ParsedSet[]>();
  for (const p of sets) groups.set(p.exerciseId, [...(groups.get(p.exerciseId) ?? []), p]);
  return [...groups.entries()].map(([id, g]) => [
    id,
    [...g].sort((a, b) => Number(a.backoff) - Number(b.backoff) || a.setNumber - b.setNumber),
  ]);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "energy 6/10, sleep 2/5, soreness 4/5" — empty when nothing was rated. */
function readinessText(l: LogRow): string {
  return [
    l.perceivedEnergy != null ? `energy ${l.perceivedEnergy}/10` : null,
    l.readiness?.sleep != null ? `sleep ${l.readiness.sleep}/5` : null,
    l.readiness?.soreness != null ? `soreness ${l.readiness.soreness}/5` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

const flagWord = (f: SessionFlag) => (f.kind === "skipped" ? `skipped${f.reason ? ` (${f.reason})` : ""}` : f.kind);

/** "pain Hack Squat “knee twinge”; skipped (time) Leg Curl" — flags on exercises the trainer can see. */
function flagsText(l: LogRow, nameById: Map<string, string>): string {
  return (l.flags ?? [])
    .filter((f) => nameById.has(f.exerciseId))
    .map((f) => `${flagWord(f)} ${nameById.get(f.exerciseId)}${f.note ? ` “${f.note}”` : ""}`)
    .join("; ");
}

/**
 * One line over the whole window, so a draft can't miss a recurring problem:
 *   "Flags: pain on Hack Squat ×2 (2026-11-05 “knee twinge”, 2026-11-01); technique on Bench Press ×1 (2026-11-03)"
 * Null when nothing was flagged.
 */
export function flagSummary(logs: Pick<LogRow, "date" | "flags">[], nameById: Map<string, string>): string | null {
  const groups = new Map<string, { kind: string; name: string; hits: { date: string; note?: string; skipped: boolean }[] }>();
  const newestFirst = [...logs].sort((a, b) => b.date.localeCompare(a.date));
  for (const l of newestFirst) {
    for (const f of l.flags ?? []) {
      const name = nameById.get(f.exerciseId);
      if (!name) continue;
      const kind = isPainFlag(f) ? "pain" : flagWord(f);
      const key = `${kind}|${f.exerciseId}`;
      const g = groups.get(key) ?? { kind, name, hits: [] };
      g.hits.push({ date: l.date, note: f.note || undefined, skipped: kind === "pain" && f.kind === "skipped" });
      groups.set(key, g);
    }
  }
  if (groups.size === 0) return null;
  // Pain first — it changes what can be programmed.
  const order = (k: string) => (k === "pain" ? 0 : k === "technique" ? 1 : 2);
  const parts = [...groups.values()]
    .sort((a, b) => order(a.kind) - order(b.kind) || b.hits.length - a.hits.length)
    .map((g) => `${g.kind} on ${g.name} ×${g.hits.length} (${g.hits.map((h) => `${h.date}${h.skipped ? " skipped" : ""}${h.note ? ` “${h.note}”` : ""}`).join(", ")})`);
  return `Flags: ${parts.join("; ")}`;
}

/**
 * The client's training as dated, per-session lines, newest first — every
 * logged set (back-offs flagged, timed holds in seconds) plus cardio logs:
 *   "2026-11-05 Session 2 (Upper): Squat 140×5@9, 137.5×4@9.5 (back-off); Bench 107.5×3@9"
 * Capped by `budgetTokens` (see HISTORY_TOKEN_BUDGET): the newest weeks that fit
 * stay verbatim; older weeks become one summary line each.
 */
export function renderTrainingLog({
  logs,
  sets,
  catalog,
  timedExerciseIds,
  timedSlotIds,
  sessionLabels,
  sessionKeys,
  budgetTokens = HISTORY_TOKEN_BUDGET,
}: TrainingLogInput): string {
  const nameById = new Map(catalog.map((e) => [e.id, e.name]));
  const setsByLog = new Map<string, ParsedSet[]>();
  for (const set of sets as SetRow[]) {
    if (!nameById.has(set.exerciseId)) continue; // outside the trainer's catalog
    const parsed: ParsedSet = {
      exerciseId: set.exerciseId,
      setNumber: set.setNumber,
      backoff: set.type === "backoff",
      weight: set.weightKg ? Number(set.weightKg) : 0,
      reps: set.reps,
      rpe: set.rpe != null ? Number(set.rpe) : null,
      timed: isTimedSet(set, timedExerciseIds, timedSlotIds),
    };
    setsByLog.set(set.sessionLogId, [...(setsByLog.get(set.sessionLogId) ?? []), parsed]);
  }

  // Newest first; same-day logs keep their input order.
  const ordered = logs
    .map((l, i) => ({ l, i }))
    .sort((a, b) => b.l.date.localeCompare(a.l.date) || a.i - b.i)
    .map(({ l }) => l);

  const keyOf = (l: LogRow) => sessionKeys?.get(l.id) ?? l.programSessionId ?? l.id;

  const label = (l: LogRow) =>
    (l.programSessionId && sessionLabels?.get(l.programSessionId)) || (l.kind === "cardio" ? "Cardio" : "Freestyle");

  // the rows as they came: a set of an exercise outside the catalog still means the session was done
  const setsOf = Map.groupBy(sets, (s) => s.sessionLogId);
  const skipOf = (l: LogRow) => logSkip({ ...l, sets: setsOf.get(l.id) ?? [] });
  /** "Run not done (time)", "Session 2 (Upper) not done (pain)" — null for a session that was done. */
  const skipLine = (l: LogRow): string | null => {
    const skip = skipOf(l);
    return skip && `${l.cardio?.modality ?? label(l)} ${notDoneText(skip)}`;
  };

  const logLine = (l: LogRow): string | null => {
    const extras = [readinessText(l), flagsText(l, nameById)].filter(Boolean).map((x) => ` | ${x}`).join("");
    const skip = skipOf(l);
    if (skip) return `${l.date} ${label(l)}: ${l.cardio ? `${l.cardio.modality} ` : ""}${notDoneText(skip)}${extras}`;
    if (l.kind === "cardio") return l.cardio ? `${l.date} ${label(l)}: ${cardioText(l.cardio)}${extras}` : null;
    const parsed = setsByLog.get(l.id) ?? [];
    if (parsed.length === 0) return null;
    const body = byExercise(parsed)
      .map(([id, g]) => `${nameById.get(id)} ${g.map((p) => `${fmtSet(p)}${p.backoff ? " (back-off)" : ""}`).join(", ")}`)
      .join("; ");
    return `${l.date} ${label(l)}: ${body}${extras}`;
  };

  const weeks: { start: string; logs: LogRow[] }[] = [];
  for (const l of ordered) {
    const start = weekStart(l.date);
    const last = weeks[weeks.length - 1];
    if (last?.start === start) last.logs.push(l);
    else weeks.push({ start, logs: [l] });
  }

  const verbatim = weeks.map((w) => w.logs.map(logLine).filter((x): x is string => x !== null));
  const summaries = weeks.map((w) => summaryLine(w.start, w.logs, setsByLog, nameById, skipLine, keyOf));

  const flagged = flagSummary(logs, nameById);
  const head = flagged ? [flagged] : [];
  const cost = (lines: string[]) => estimateTokens([...head, ...lines].join("\n"));
  const compose = (k: number) => [...verbatim.slice(0, k).flat(), ...summaries.slice(k).filter((x): x is string => !!x)];

  // Prefer the most verbatim weeks whose text plus summaries of the rest fits.
  for (let k = weeks.length; k >= 0; k--) {
    const lines = compose(k);
    if (cost(lines) <= budgetTokens) return [...head, ...lines].join("\n");
  }

  // Even all-summaries overflows: keep what verbatim fits, then summaries newest-first, drop the rest.
  let k = 0;
  while (k < weeks.length && cost(verbatim.slice(0, k + 1).flat()) <= budgetTokens) k++;
  const lines = verbatim.slice(0, k).flat();
  let next = k;
  while (next < weeks.length) {
    const s = summaries[next];
    if (s && cost([...lines, s]) > budgetTokens) break;
    if (s) lines.push(s);
    next++;
  }
  const omitted = weeks.length - next;
  if (omitted > 0) lines.push(`(${plural(omitted, "older week")} omitted — over the context budget)`);
  return [...head, ...lines].join("\n");
}

function summaryLine(
  start: string,
  logs: LogRow[],
  setsByLog: Map<string, ParsedSet[]>,
  nameById: Map<string, string>,
  skipLine: (l: LogRow) => string | null,
  keyOf: (l: LogRow) => unknown
): string | null {
  const chronological = [...logs].reverse();
  // each session once, however often it was logged; one done after all isn't "not done"
  const lifted = new Set(chronological.filter((l) => l.kind !== "cardio" && (setsByLog.get(l.id)?.length ?? 0) > 0).map(keyOf));
  const cardioLogs = chronological.filter((l) => l.kind === "cardio" && l.cardio && !skipLine(l));
  const cardioDone = new Set(cardioLogs.map(keyOf));
  const notDone = [...new Map(chronological.map((l) => [keyOf(l), skipLine(l)] as const).filter(([k, line]) => line && !lifted.has(k) && !cardioDone.has(k))).values()];
  const exerciseCount = lifted.size;
  const cardio = cardioLogs.map((l) => l.cardio!);
  if (exerciseCount === 0 && cardio.length === 0 && notDone.length === 0) return null;

  const counts = [
    exerciseCount ? plural(exerciseCount, "exercise session") : null,
    cardioDone.size ? `${cardioDone.size} cardio` : null,
    ...notDone,
  ].filter(Boolean);

  const lifts = byExercise(chronological.flatMap((l) => (l.kind === "cardio" ? [] : setsByLog.get(l.id) ?? []))).map(
    ([id, g]) => {
      // Best: top e1RM for loaded lifts, longest hold for timed, most reps for bodyweight.
      const score = (p: ParsedSet) => (p.timed ? p.reps : p.weight ? estimate1rm(p.weight, p.reps) : p.reps);
      const best = g.reduce((a, b) => (score(b) > score(a) ? b : a));
      const tonnage = g.reduce((sum, p) => sum + (p.timed ? 0 : p.weight * p.reps), 0);
      return `${nameById.get(id)} best ${fmtSet(best)}, ${plural(g.length, "set")}${tonnage ? `, ${tonnage} kg` : ""}`;
    }
  );

  const minutes = cardio.reduce((sum, c) => sum + (c.durationMin ?? 0), 0);
  const km = cardio.reduce((sum, c) => sum + (c.distanceKm ?? 0), 0);
  const cardioPart = cardio.length
    ? [`cardio ${[minutes ? `${minutes} min` : null, km ? `${Math.round(km * 10) / 10} km` : null].filter(Boolean).join(", ") || plural(cardioDone.size, "session")}`]
    : [];

  return `Week of ${start} (summary): ${[counts.join(", "), ...lifts, ...cardioPart].join("; ")}`;
}

/** programSessionId → "Session 2 (Upper)" / "Cardio 1" across the given programs' weeks. */
export function sessionLabelsFor(
  programs: { sessions: { sessions: { id: string; kind?: string; seq: number; name: string }[] }[] }[]
): Map<string, string> {
  const labels = new Map<string, string>();
  for (const p of programs) {
    for (const w of p.sessions) {
      for (const s of w.sessions) {
        const base = `${s.kind === "cardio" ? "Cardio" : "Session"} ${s.seq}`;
        labels.set(s.id, s.name && s.name !== base ? `${base} (${s.name})` : base);
      }
    }
  }
  return labels;
}
