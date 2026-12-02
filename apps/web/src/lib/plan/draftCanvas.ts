import {
  diffDrafts,
  draftSessionLabels,
  exerciseUnits,
  mainWork,
  newSet,
  type AiProgramDraft,
  type PrescribedSet,
  type WeekDirective,
} from "@pt/shared";
import type { AiDraftDto, ExerciseDto, ExerciseInput } from "$lib/api/types";

/**
 * The plan canvas's reading of one AI draft: the plan strip under its title, the week tabs'
 * status, phase label and change dot, and the row keys. Pure; the canvas renders them.
 */

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** "Mon" for an ISO weekday, "Any day" for none. */
export const dayShort = (weekday: number | null | undefined): string => (weekday ? DAYS[weekday - 1] : "Any day");

/** The day picker in a session head: Any day, then Mon–Sun ("0" = any). */
export const DAY_OPTIONS = ["Any day", ...DAYS].map((label, i) => ({ value: String(i), label }));

/** A week tab's small phase label. */
export const DIRECTIVE_SHORT: Record<WeekDirective, string> = {
  base: "base",
  "+volume": "+vol",
  "+intensity": "+int",
  deload: "deload",
  test: "test",
  transition: "trans",
};

/**
 * The plan strip: the phase (and where it leads), the sessions per week and their days.
 * "Accumulation → intensification · 4 sessions · Mon Wed Fri". (The week tabs name each week's
 * direction; a count of them read as a count of phases, which it isn't.)
 */
export function planStrip(d: Pick<AiDraftDto, "phasing" | "weeks">, week?: number | null): { scheme: string | null; parts: string[] } {
  const p = d.phasing ?? null;
  const shown = (week != null ? d.weeks.find((w) => w.week === week) : undefined) ?? d.weeks[0];
  const sessions = shown?.sessions ?? [];
  const days = [...new Set(sessions.map((s) => s.weekday).filter((x): x is number => x != null))].sort((a, b) => a - b);
  const parts = [
    `${sessions.length} ${sessions.length === 1 ? "session" : "sessions"}`,
    days.length ? days.map(dayShort).join(" ") : "any days",
  ];
  const scheme = p ? (p.nextPhase ? `${cap(p.phase)} → ${p.nextPhase}` : cap(p.phase)) : null;
  return { scheme, parts };
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export type WeekStatus = "ready" | "bare" | "locked";

/** Ready: every exercise session has main work. Bare: one doesn't. Locked: a fill week the trainer wrote. */
export function weekStatus(w: { locked?: boolean | null; sessions: readonly { kind?: string | null; exercises?: readonly unknown[] }[] }): WeekStatus {
  if (w.locked) return "locked";
  const bare = w.sessions.some((s) => (s.kind ?? "exercises") === "exercises" && mainWork((s.exercises ?? []) as { block?: "prep" | "main"; role?: string }[]).length === 0);
  return bare ? "bare" : "ready";
}

/** Weeks whose content changed since the version before (a dot on the tab). */
export function changedWeeks(prev: AiDraftDto | null | undefined, cur: AiDraftDto | null | undefined): Set<number> {
  if (!prev || !cur) return new Set();
  return new Set(
    diffDrafts(prev as AiProgramDraft, cur as AiProgramDraft)
      .map((c) => c.week)
      .filter((w): w is number => w != null)
  );
}

/** Row keys in display order: "A", "B"… per exercise unit, "A1", "A2" inside a superset. */
export function rowKeys(rows: readonly { group?: string | null }[]): string[] {
  const keys: string[] = [];
  exerciseUnits(rows).forEach((u, ui) => {
    const L = ui < 26 ? String.fromCharCode(65 + ui) : `${ui + 1}`;
    u.items.forEach((_, k) => keys.push(u.items.length > 1 && u.group ? `${L}${k + 1}` : L));
  });
  return keys;
}

/** The sets a newly added exercise starts with: 3 × 8 in main work, 2 × 10 easy in movement prep. */
export function startingSets(block: "prep" | "main"): PrescribedSet[] {
  return block === "prep"
    ? [1, 2].map((n) => newSet({ setNumber: n, reps: 10, targetRpe: undefined, restSeconds: 30 }))
    : [1, 2, 3].map((n) => newSet({ setNumber: n }));
}

/**
 * An exercise the picker made up from a typed name: on a draft it stays a name only, and is
 * added to the library when the draft is approved. Its id is empty.
 */
export function namedExercise(input: ExerciseInput): ExerciseDto {
  return {
    id: "",
    name: input.name.trim(),
    primaryMuscleGroup: input.primaryMuscleGroup,
    secondaryMuscleGroups: input.secondaryMuscleGroups ?? [],
    equipment: input.equipment,
    movementPatterns: input.movementPatterns ?? [],
    functionalMovement: input.functionalMovement ?? null,
    note: null,
    custom: true,
    archivedAt: null,
    usedIn: 0,
  };
}

/** A draft row for an exercise from the picker: its catalog id when it has one, and its name. */
export function draftExercise(ex: Pick<ExerciseDto, "id" | "name">, block: "prep" | "main") {
  return { ...(ex.id ? { exerciseId: ex.id } : {}), exerciseName: ex.name, prescribedSets: startingSets(block) };
}

/** The tag a session added now gets ("Session 4" / "Cardio 2"), and a starting name. */
export function nextSessionName(sessions: readonly { kind?: string | null }[], kind: "exercises" | "cardio"): string {
  return draftSessionLabels([...sessions, { kind }]).at(-1)!;
}

type GroupWeek = { sessions: readonly { exercises?: readonly { exerciseId?: string | null; exerciseName?: string | null; group?: string | null }[] }[] };

/**
 * Supersets made or broken between two versions of a week (the slot diff reads exercises, not
 * their grouping, so "0 changes" would follow a superset): one line per group that is new
 * ("superset in Session 1: Squat + Row") or gone ("ungrouped in Session 1: Squat + Row").
 */
export function groupChanges(prev: GroupWeek | null | undefined, cur: GroupWeek | null | undefined, tags: readonly string[] = []): string[] {
  if (!prev || !cur) return [];
  const name = (e: { exerciseId?: string | null; exerciseName?: string | null }) => e.exerciseName || e.exerciseId || "Exercise";
  const groupsOf = (s: GroupWeek["sessions"][number] | undefined) => {
    const by = new Map<string, string[]>();
    for (const e of s?.exercises ?? []) if (e.group) by.set(e.group, [...(by.get(e.group) ?? []), name(e)]);
    return [...by.values()].filter((m) => m.length > 1).map((m) => [...m].sort().join(" + "));
  };
  const out: string[] = [];
  const n = Math.max(prev.sessions.length, cur.sessions.length);
  for (let d = 0; d < n; d++) {
    const was = new Set(groupsOf(prev.sessions[d]));
    const now = new Set(groupsOf(cur.sessions[d]));
    const where = tags[d] ?? `Session ${d + 1}`;
    for (const g of now) if (!was.has(g)) out.push(`superset in ${where}: ${g}`);
    for (const g of was) if (!now.has(g)) out.push(`ungrouped in ${where}: ${g}`);
  }
  return out;
}
