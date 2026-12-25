import {
  SCHEME_PRESETS,
  cloneProgramWeeks,
  defaultCardio,
  mainWork,
  newBlockFillBlocker,
  nextSeq,
  placeSessions,
  raiseLoads,
  schemePreset,
  selectExamples,
  sessionTag,
  sessionsByWeekday,
  stampAlternating,
  stampWeeks,
  typeFitsKind,
  cardioIssues,
  type CardioPrescription,
  type ExampleLevel,
  type PlacementDaysInput,
  type ProgramSession,
  type ProgramWeek,
  type SessionKind,
  type WeekPlan,
} from "@pt/shared";
import type {
  ClientDto,
  ExerciseDto,
  PeriodizationSchemeDto,
  ProgramDto,
  ProgramExampleDto,
  ProgramPhasingDto,
  SessionTypeDto,
} from "$lib/api/types";
import { rowsToWeekPlans } from "$lib/phasing";
import { validateProgramDoc } from "$lib/programDoc";
import { exercisesForSave, pendingWrite, type CustomWeekRow, type DraftForm, type SessionRow } from "$lib/programForm";

/**
 * The plan chat's hand-built draft (blank, or filled from pasted notes): the new-program form
 * (`programForm.ts`) with its template week held as program sessions, so the canvas edits them in
 * the program panel's session cards. It stays on this device (`localDraft.ts`) until the trainer
 * saves it: a half-built week can't pass the program schema, so it isn't a generation. Saving
 * stamps the template week (or Week A and Week B) into every week, as the builder does, and
 * posts it with `createProgram`. Pure: the canvas and its tests read it without a page.
 */

/** The form, with the template week (Week A when `weekB` is set) as program sessions. */
export interface HandDraft extends Omit<DraftForm, "sessions" | "weekB"> {
  sessions: ProgramSession[];
  /** Alternate A/B weeks: the even-week routine; null = same every week. */
  weekB: ProgramSession[] | null;
}

/** Where a member's hand draft is kept on this device (apart from the builder's, so neither overwrites the other). */
export const handDraftKey = (clientId: string) => `pt.plan.hand.${clientId}`;

/** A week holds up to 14 sessions (the builder's limit). */
export const MAX_HAND_SESSIONS = 14;
/** Block lengths a hand draft takes (an AI fill takes at most 12 of them). */
export const HAND_WEEKS = Array.from({ length: 26 }, (_, i) => i + 1);

/* ---------------- schemes ---------------- */

/** Built-in presets are picked as `preset:<key>` in the scheme select. */
export const PRESET = "preset:";
export const presetOf = (value: string) => (value.startsWith(PRESET) ? schemePreset(value.slice(PRESET.length)) : undefined);

/** The trainer's first scheme, else Linear strength 3:1 (or the first preset not hidden): the builder's default. */
export function defaultSchemePick(schemes: readonly Pick<PeriodizationSchemeDto, "id">[], hidden: readonly string[]): string {
  if (schemes[0]) return schemes[0].id;
  const visible = SCHEME_PRESETS.filter((p) => !hidden.includes(p.key));
  const preset = visible.find((p) => p.key === "linear-3-1") ?? visible[0];
  return preset ? `${PRESET}${preset.key}` : "";
}

/** The weeks the draft's scheme sets: a saved scheme or preset, the custom rows, or none. */
export function handSchemeWeeks(h: Pick<HandDraft, "schemeMode" | "selectedSchemeId" | "customWeeks">, schemes: readonly PeriodizationSchemeDto[]): WeekPlan[] {
  if (h.schemeMode === "custom") return rowsToWeekPlans(h.customWeeks);
  if (h.schemeMode !== "saved") return [];
  const preset = presetOf(h.selectedSchemeId);
  if (preset) return [...preset.weeks];
  return schemes.find((s) => s.id === h.selectedSchemeId)?.weeks ?? [];
}

/** The scheme's name for the canvas head: "Linear strength 3:1", "Custom", "No scheme". */
export function handSchemeName(h: Pick<HandDraft, "schemeMode" | "selectedSchemeId" | "usePhasing">, schemes: readonly PeriodizationSchemeDto[]): string {
  if (!h.usePhasing || h.schemeMode === "none") return "No scheme";
  if (h.schemeMode === "custom") return "Custom";
  return presetOf(h.selectedSchemeId)?.name ?? schemes.find((s) => s.id === h.selectedSchemeId)?.name ?? "No scheme";
}

/**
 * Pick a scheme (a saved one, a preset, "custom" or "none"). A preset also sets This phase and
 * Next phase; a scheme with weeks sets the block length.
 */
export function pickHandScheme<T extends HandDraft>(h: T, value: string, schemes: readonly PeriodizationSchemeDto[]): T {
  const next: T = { ...h };
  if (value === "custom" || value === "none") next.schemeMode = value;
  else {
    next.schemeMode = value ? "saved" : "none";
    next.selectedSchemeId = value;
    const preset = presetOf(value);
    if (preset) {
      next.phase = preset.phase;
      next.nextPhase = preset.nextPhase;
    }
  }
  const weeks = handSchemeWeeks(next, schemes);
  if (weeks.length > 0) next.plannedWeeks = weeks.length;
  return next;
}

/* ---------------- a blank start ---------------- */

const DEFAULT_CUSTOM: CustomWeekRow[] = [
  { directive: "base", metric: "", deltaPercent: null },
  { directive: "+volume", metric: "overall_volume", deltaPercent: 5 },
  { directive: "+intensity", metric: "intensity", deltaPercent: 2.5 },
  { directive: "transition", metric: "", deltaPercent: null },
];

/** An empty exercise session on the given day ("Session N" until the trainer names it). */
export function emptySession(list: readonly Pick<ProgramSession, "kind" | "seq" | "weekday">[], kind: SessionKind, weekday: number | null, newId: () => string): ProgramSession {
  return {
    id: newId(),
    name: "",
    seq: nextSeq(list, kind),
    weekday,
    order: list.filter((s) => (s.weekday ?? null) === weekday).length,
    kind,
    exercises: [],
    cardio: kind === "cardio" ? defaultCardio() : null,
  };
}

/** The next training day no session holds yet, else null (any day). */
export function nextFreeDay(list: readonly Pick<ProgramSession, "weekday" | "kind">[], trainingDays: readonly number[] | null | undefined): number | null {
  const used = new Set(list.filter((s) => s.kind === "exercises").map((s) => s.weekday));
  return (trainingDays ?? []).find((d) => !used.has(d)) ?? null;
}

/**
 * The plan defaults for a blank start: the trainer's default scheme (its weeks set the block
 * length, a preset its phases), one empty session per weekly session in the member's profile on
 * their training days, same routine every week.
 */
export function blankHandDraft(o: {
  name: string;
  sessionsPerWeek: number | null | undefined;
  trainingDays: readonly number[] | null | undefined;
  schemes: readonly PeriodizationSchemeDto[];
  hidden: readonly string[];
  /** A scheme to start from instead of the default ("Use this" on the compare card). */
  scheme?: string | null;
  /** The training goal to open with (the member's current block's). */
  goalId?: string | null;
  newId: () => string;
}): HandDraft {
  const n = Math.min(7, Math.max(1, o.sessionsPerWeek ?? 3));
  const sessions: ProgramSession[] = [];
  for (let i = 0; i < n; i++) sessions.push(emptySession(sessions, "exercises", nextFreeDay(sessions, o.trainingDays), o.newId));
  const base: HandDraft = {
    name: o.name,
    description: "",
    plannedWeeks: 4,
    phase: "accumulation",
    nextPhase: "deload",
    usePhasing: true,
    schemeMode: "none",
    selectedSchemeId: "",
    customWeeks: DEFAULT_CUSTOM.map((r) => ({ ...r })),
    schemeName: "",
    goalId: o.goalId ?? null,
    sessions,
    weekB: null,
  };
  return pickHandScheme(base, o.scheme ?? defaultSchemePick(o.schemes, o.hidden), o.schemes);
}

/** The name a blank draft opens with: the member's first block, else a new one. */
export const blankName = (firstName: string, first: boolean) => (first ? `${firstName}'s first block` : `${firstName}'s next block`);

/* ---------------- what stands between the trainer and Save ---------------- */

/** "Weeks 1–4", "Week 1"; with A/B weeks, "Week A (W1, W3)". */
export function weekCover(letter: "A" | "B" | null, plannedWeeks: number): string {
  const n = Math.max(1, plannedWeeks);
  if (!letter) return n === 1 ? "Week 1" : `Weeks 1–${n}`;
  const weeks = Array.from({ length: n }, (_, i) => i + 1).filter((w) => (letter === "A" ? w % 2 === 1 : w % 2 === 0));
  return weeks.length ? `Week ${letter} (${weeks.map((w) => `W${w}`).join(", ")})` : `Week ${letter}`;
}

/** A session as the trainer sees it: its name, else its track tag ("Session 2", "Cardio 1"). */
export const handSessionLabel = (s: Pick<ProgramSession, "name" | "kind" | "seq">) => s.name.trim() || sessionTag(s);

/**
 * The first thing standing between the trainer and Save, naming the weeks it covers: "Weeks 1–4 ·
 * Session 2 needs a main exercise." Null once the draft can be saved. The stamped weeks are
 * checked last against the program schema (`validateProgramDoc`), which names the week too.
 */
export function handBlocker(h: HandDraft, stamped?: () => ProgramWeek[]): string | null {
  if (h.name.trim() === "") return "Name the program to save it.";
  const lists: ["A" | "B" | null, ProgramSession[]][] = h.weekB ? [["A", h.sessions], ["B", h.weekB]] : [[null, h.sessions]];
  for (const [letter, list] of lists) {
    const where = weekCover(letter, h.plannedWeeks);
    if (list.length === 0) return `${where} has no sessions. Add one to save it.`;
    for (const s of list) {
      const label = handSessionLabel(s);
      if (s.kind === "exercises" && mainWork(s.exercises).length === 0) {
        return `${where} · ${label} needs a main exercise. Movement prep isn't counted.`;
      }
      if (s.kind === "cardio") {
        const rx = s.cardio ?? null;
        if (!rx || !rx.modality.trim()) return `${where} · ${label} needs a modality.`;
        const issue = cardioIssues(rx)[0];
        if (issue) return `${where} · ${label}: ${issue}.`;
      }
    }
  }
  if (stamped) {
    const doc = validateProgramDoc(stamped());
    if (!doc.ok) return `${doc.message}.`;
  }
  return null;
}

/** Why "Save & fill with AI" is off: too long for the AI (12 weeks at most), or no week left after the trainer's. */
export const handFillBlocker = (h: Pick<HandDraft, "plannedWeeks" | "weekB">) => newBlockFillBlocker(Math.max(1, h.plannedWeeks), h.weekB !== null);

/** The weeks a fill writes after saving: from W2 (W3 with A/B weeks) to the end. */
export function handFillWeeks(h: Pick<HandDraft, "plannedWeeks" | "weekB">): number[] {
  const from = h.weekB ? 3 : 2;
  return Array.from({ length: Math.max(0, h.plannedWeeks - from + 1) }, (_, i) => from + i);
}

/* ---------------- saving ---------------- */

/** A cardio session as saved: the editor's prescription, with blanks dropped (as the builder saves it). */
export function cardioForSave(rx: CardioPrescription): CardioPrescription {
  const out: CardioPrescription = { ...rx, modality: rx.modality.trim() || "Cardio" };
  if (!out.intensity?.trim()) delete out.intensity;
  if (out.distanceKm != null && !(out.distanceKm > 0)) delete out.distanceKm;
  return out;
}

type Catalog = readonly Pick<ExerciseDto, "id" | "name">[];
type Types = readonly Pick<SessionTypeDto, "id" | "name" | "format">[];

/** One template week as saved: names filled in, groups tidied, the type checked, within-day order recounted as shown. */
export function templateSessions(list: readonly ProgramSession[], catalog: Catalog, types: Types, newId: () => string): ProgramSession[] {
  const orderOf = new Map([...sessionsByWeekday(list).values()].flatMap((day) => day.map((s, i) => [s, i] as const)));
  return list.map((s) => {
    const order = orderOf.get(s) ?? 0;
    const type = s.typeId ? types.find((t) => t.id === s.typeId && typeFitsKind(t.format, s.kind)) : undefined;
    const { typeId: _t, typeName: _n, ...rest } = s;
    const base: ProgramSession = {
      ...rest,
      ...(type ? { typeId: type.id, typeName: type.name } : {}),
      id: newId(),
      name: handSessionLabel(s).slice(0, 160),
      weekday: s.weekday ?? null,
      order,
    };
    if (s.kind === "cardio") return { ...base, exercises: [], cardio: cardioForSave(s.cardio ?? defaultCardio()) };
    return {
      ...base,
      cardio: null,
      exercises: exercisesForSave(s.exercises).map((e, i) => ({
        ...e,
        id: newId(),
        exerciseName: catalog.find((c) => c.id === e.exerciseId)?.name ?? e.exerciseName,
        order: i,
      })),
    };
  });
}

/** The draft's weeks: the template stamped into every week, or Week A into odd weeks and Week B into even ones. */
export function handWeeks(h: HandDraft, catalog: Catalog, types: Types, newId: () => string): ProgramWeek[] {
  const n = Math.max(1, h.plannedWeeks);
  const a = templateSessions(h.sessions, catalog, types, newId);
  return h.weekB ? stampAlternating(a, templateSessions(h.weekB, catalog, types, newId), n) : stampWeeks(a, n);
}

/** The block plan as saved: the scheme's weeks (or none), the phases, the length. */
export function handPhasing(h: HandDraft, schemes: readonly PeriodizationSchemeDto[]): ProgramPhasingDto | null {
  if (!h.usePhasing) return null;
  const weeks = handSchemeWeeks(h, schemes);
  return {
    plannedWeeks: Math.max(1, h.plannedWeeks),
    phase: h.phase.trim() || "block",
    nextPhase: h.nextPhase.trim() || null,
    ...(weeks.length > 0 ? { weeks } : {}),
  };
}

/** What "Save as draft" posts (`POST /v1/programs`). */
export function handProgramInput(h: HandDraft, o: { clientId: string; catalog: Catalog; types: Types; schemes: readonly PeriodizationSchemeDto[]; newId: () => string }) {
  return {
    clientId: o.clientId,
    name: h.name.trim(),
    description: h.description.trim() || null,
    goalId: h.goalId ?? null,
    weeks: handWeeks(h, o.catalog, o.types, o.newId),
    phasing: handPhasing(h, o.schemes),
  };
}

/* ---------------- the builder's form (Paste notes reads into it) ---------------- */

/** The hand draft as the builder's form: what Paste notes keeps (plan settings) when it fills the sessions. */
export function toDraftForm(h: HandDraft): DraftForm {
  const row = (s: ProgramSession): SessionRow => ({
    key: s.id,
    name: s.name,
    kind: s.kind,
    ...(s.typeId ? { typeId: s.typeId } : {}),
    cardio: s.cardio ?? defaultCardio(),
    exercises: s.exercises,
  });
  const { sessions, weekB, ...rest } = h;
  return { ...rest, sessions: sessions.map(row), weekB: weekB ? weekB.map(row) : null };
}

/**
 * The builder's form (from Paste notes' "Use this") as a hand draft: each week's sessions
 * numbered per track and spread over the member's training days, as saving would place them.
 */
export function fromDraftForm(f: DraftForm, o: { days: PlacementDaysInput; types: Types; patternOf?: (exerciseId: string) => string | null }): HandDraft {
  const list = (rows: readonly SessionRow[]): ProgramSession[] => {
    const n = { exercises: 0, cardio: 0 };
    const sessions = rows.map((r) => {
      const type = r.typeId ? o.types.find((t) => t.id === r.typeId) : undefined;
      return {
        id: r.key,
        name: r.name,
        seq: ++n[r.kind],
        weekday: null,
        order: 0,
        kind: r.kind,
        ...(type ? { typeId: type.id, typeName: type.name } : {}),
        exercises: r.kind === "exercises" ? r.exercises : [],
        cardio: r.kind === "cardio" ? r.cardio : null,
      } satisfies ProgramSession;
    });
    return placeSessions(sessions, o.days, o.patternOf ?? (() => null));
  };
  const { sessions, weekB, ...rest } = f;
  return { ...rest, sessions: list(sessions), weekB: weekB && weekB.length ? list(weekB) : null };
}

/**
 * The canvas's keep-on-this-device loop: an edit waits `ms` for the next one before it is written
 * (`edited` is the edit effect's body); closing the draft writes a waiting edit at once, so a name
 * typed just before × is kept. `edited` returns no cleanup: a re-run reschedules anyway, and a
 * cancel on unmount would drop the edit before `close` writes it. `stop` drops a waiting write
 * (the draft was saved or thrown away).
 */
export function handKeeper(write: () => void, ms = 400) {
  const p = pendingWrite(write, ms);
  return {
    edited: (): void => p.schedule(),
    close: () => p.flush(),
    stop: () => p.cancel(),
  };
}

/** A kept draft read back: an older or damaged copy is dropped rather than crash the canvas. */
export function readHandDraft(v: unknown): HandDraft | null {
  if (!v || typeof v !== "object") return null;
  const h = v as Partial<HandDraft>;
  if (typeof h.name !== "string" || !Array.isArray(h.sessions) || typeof h.plannedWeeks !== "number") return null;
  if (!h.sessions.every((s) => s && typeof s === "object" && Array.isArray((s as ProgramSession).exercises))) return null;
  return { ...(h as HandDraft), weekB: Array.isArray(h.weekB) ? h.weekB : null };
}

/* ---------------- copy the last block ---------------- */

/** The block a copy starts from: the live one, else the newest that ran (archived), else none. */
export function lastBlock<T extends Pick<ProgramDto, "status" | "createdAt">>(programs: readonly T[]): T | null {
  const live = programs.find((p) => p.status === "active");
  if (live) return live;
  return [...programs].filter((p) => p.status === "archived").sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0] ?? null;
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
/** The copy's name: "Accumulation" → "Accumulation II", "Strength II" → "Strength III", "Block 2" → "Block 3". */
export function nextBlockName(name: string): string {
  const t = name.trim();
  const num = /^(.*?)(\d+)$/.exec(t);
  if (num) return `${num[1]}${Number(num[2]) + 1}`;
  const roman = /^(.*\s)(I|II|III|IV|V|VI|VII|VIII|IX)$/.exec(t);
  if (roman) return `${roman[1]}${ROMAN[ROMAN.indexOf(roman[2]) + 1]}`;
  return `${t} II`.slice(0, 120);
}

/**
 * What "Copy as a draft" posts for the last block: its weeks with fresh ids and the working weights
 * moved up 2.5% (`raiseLoads`; reps and RPE targets kept), its plan, a new name, linked back to it.
 * No training goal here: the server takes the source block's, an archived one included.
 */
export function copyBlockInput(p: Pick<ProgramDto, "id" | "name" | "description" | "weeks" | "phasing">, clientId: string) {
  return {
    clientId,
    name: nextBlockName(p.name),
    description: p.description ?? null,
    weeks: raiseLoads(cloneProgramWeeks(p.weeks)),
    phasing: p.phasing ?? null,
    createdFromProgramId: p.id,
  };
}

/* ---------------- examples ---------------- */

/** The examples that fit the member (goal words, level, days), closest first, and the whole library. */
export function examplesFor(examples: readonly ProgramExampleDto[], client: Pick<ClientDto, "goals" | "experience" | "sessionsPerWeek"> | null) {
  const fit = client
    ? selectExamples(examples, { goals: client.goals, level: (client.experience ?? null) as ExampleLevel | null, daysPerWeek: client.sessionsPerWeek }, { limit: 3 })
    : [];
  return { fit, rest: examples.filter((e) => !fit.includes(e)) };
}

/* ---------------- compare schemes ---------------- */

export interface SchemeChoice {
  /** The scheme select's value: a saved scheme's id or `preset:<key>`. */
  value: string;
  name: string;
  weeks: WeekPlan[];
  /** Built-in presets carry their goal, phases and one line on when to use them. */
  goal: string | null;
  phase: string | null;
  nextPhase: string | null;
  summary: string | null;
  mine: boolean;
}

const GOAL_WORDS: [RegExp, string][] = [
  [/\b(meet|peak|compet|max(?:imal)? strength|test day)/i, "peaking"],
  [/\b(muscle|hypertroph|size|bulk|physique)/i, "hypertrophy"],
  [/\b(strong|strength|squat|bench|deadlift|hinge|lift(?:ing)?|powerlift)/i, "strength"],
];

/** The preset goal a member's goals read as: peaking, hypertrophy, strength, else general. */
export function goalOf(goals: string | null | undefined): string {
  for (const [re, goal] of GOAL_WORDS) if (re.test(goals ?? "")) return goal;
  return "general";
}

/**
 * Every scheme the trainer can start from, best fit for the member first: the trainer's own
 * schemes, then the presets they haven't hidden whose goal matches the member's (a beginner's
 * novice and return-to-training plans ahead), then the rest. Order only; nothing is hidden.
 */
export function schemeChoices(
  schemes: readonly PeriodizationSchemeDto[],
  hidden: readonly string[],
  client: Pick<ClientDto, "goals" | "experience"> | null,
): SchemeChoice[] {
  const goal = goalOf(client?.goals);
  const beginner = client?.experience === "beginner";
  const score = (p: (typeof SCHEME_PRESETS)[number]) =>
    (p.goal === goal ? 4 : 0) + (beginner && (p.key === "novice-linear" || p.key === "return-to-train") ? 3 : 0) + (!beginner && p.key === "novice-linear" ? -2 : 0);
  const presets = SCHEME_PRESETS.filter((p) => !hidden.includes(p.key))
    .map((p, i) => ({ p, i, s: score(p) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(({ p }) => ({
      value: `${PRESET}${p.key}`,
      name: p.name,
      weeks: [...p.weeks],
      goal: p.goal,
      phase: p.phase,
      nextPhase: p.nextPhase,
      summary: p.summary,
      mine: false,
    }));
  const own = schemes.map((s) => ({ value: s.id, name: s.name, weeks: s.weeks, goal: null, phase: null, nextPhase: null, summary: null, mine: true }));
  return [...own, ...presets];
}
