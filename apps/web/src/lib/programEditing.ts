import {
  applyForward,
  applyPlacementToAllWeeks,
  cloneProgramWeeks,
  copyWeekTo,
  deloadBasisWeek,
  forwardWeeks,
  isSkippedLog,
  matchAlternatingWeeks,
  placeSession,
  placeSessions,
  sessionKey,
  setAlternating,
  typeFitsKind,
  weekStructureDiff,
  type DeloadSettings,
  type MovementPattern,
  type ProgramExercise,
  type ProgramWeek,
} from "@pt/shared";
import type { ProgramDto, ProgramExampleDto, SessionLogDto, SessionTypeDto, TrainerApi } from "$lib/api/types";
import { isTransient, saveErrorText } from "$lib/api/errors";
import type { Answer, AskOptions } from "$lib/leaveGuard.svelte";
import { isDeloaded, toggleDeload, type DeloadUndo } from "$lib/deloadUndo";
import { setsForExercise, type ProgramLogView } from "$lib/programLogs";
import { copyNotice, forwardNotice, matchNotice, sameProgramDoc, type WeekTabDate } from "$lib/programEdit";

/**
 * Editing a saved program: the steps the program page (`programs/[id]`) and the plan chat's
 * program panel both take, so the two never drift. Each one is pure over the weeks it is given
 * (callers pass `$state.snapshot`s) and hands back the new weeks plus the toast line, if any;
 * the rules themselves stay in `@pt/shared` (weekEdits, copyWeekTo, deload, placement).
 */

/** The member's week for forward edits: past the end nothing is "later"; before the start it is W1; drafts have none. */
export function nowWeekOf(dates: readonly WeekTabDate[] | null): number | null {
  if (!dates) return null;
  const now = dates.find((d) => d.state === "now");
  if (now) return now.week;
  return dates.every((d) => d.state === "past") ? dates.length + 1 : 1;
}

/** Which weeks, sessions and exercises hold logs, read from the program's log view. */
export function logChecks(view: () => ProgramLogView | null, weeks: () => readonly ProgramWeek[]) {
  const logsOf = (sid: string): SessionLogDto[] => view()?.bySession.get(sid) ?? [];
  const weekLogs = (w: Pick<ProgramWeek, "sessions">, wi: number) => [...w.sessions.flatMap((s) => logsOf(s.id)), ...(view()?.otherByWeek.get(wi) ?? [])];
  /** What the week tab counts as logged: a session noted as not done isn't, though its log still protects the week. */
  const weekLogCount = (w: Pick<ProgramWeek, "sessions">, wi: number) => weekLogs(w, wi).filter((l) => !isSkippedLog(l)).length;
  const hasLogs = (week: number) => {
    const ws = weeks();
    const wi = ws.findIndex((w) => w.week === week);
    return wi >= 0 && weekLogs(ws[wi], wi).length > 0;
  };
  const sessionHasLogs = (_week: number, sid: string) => logsOf(sid).length > 0;
  const exerciseHasLogs = (_week: number, sid: string, e: Pick<ProgramExercise, "id" | "exerciseId">) =>
    logsOf(sid).some((l) => setsForExercise(l, e).length > 0);
  return { logsOf, weekLogCount, hasLogs, sessionHasLogs, exerciseHasLogs };
}

/** Shown while a program's logs couldn't be read: no week can be told from a logged one. */
export const LOGS_MISSING = "This program's logs didn't load, so logged weeks can't be told from the rest. Changes stay on the open week until they do.";
/** Said when a tool that writes several weeks is pressed meanwhile. */
export const LOGS_HELD = "Nothing changed: this writes other weeks, and the program's logs didn't load. Load them first.";

export interface ForwardContext {
  /** The logs couldn't be read: nothing goes forward, and the toast says the edit stayed on its week. */
  logsMissing?: boolean;
  nowWeek: number | null;
  sessionHasLogs: (week: number, sessionId: string) => boolean;
  exerciseHasLogs: (week: number, sessionId: string, exercise: ProgramExercise) => boolean;
  phasing: ProgramDto["phasing"] | null;
}

/**
 * Send the structure edits made on week `from` since `before` (sessions and exercises added,
 * removed, renamed, swapped, moved between prep and main) to the later weeks the member hasn't
 * finished. `weeks` is null when no later week changed; `text` is the toast ("Added Box Jump to
 * W4–W6 · W3 kept: has logs"), null when nothing was sent.
 */
export function forwardEdits(weeks: ProgramWeek[], from: number, before: ProgramWeek, ctx: ForwardContext): { weeks: ProgramWeek[] | null; text: string | null } {
  const after = weeks.find((w) => w.week === from);
  if (!after) return { weeks: null, text: null };
  const edits = weekStructureDiff(before, after);
  if (edits.length === 0) return { weeks: null, text: null };
  if (ctx.logsMissing) return { weeks: null, text: `Changed W${from} only: the program's logs didn't load.` };
  const r = applyForward(weeks, from, edits, {
    targets: forwardWeeks(weeks, from, ctx.nowWeek),
    sessionHasLogs: ctx.sessionHasLogs,
    exerciseHasLogs: ctx.exerciseHasLogs,
    phasing: ctx.phasing ?? null,
  });
  return { weeks: r.changed.length > 0 ? r.weeks : null, text: forwardNotice(edits, r) };
}

/** Planned deload weeks (block phasing) and weeks deloaded with the button: never overwritten by A/B matching. */
export function isDeloadWeek(program: Pick<ProgramDto, "weeks" | "phasing"> | null, undo: DeloadUndo, week: number): boolean {
  if (program?.phasing?.weeks?.some((p) => p.week === week && p.directive === "deload")) return true;
  const w = program?.weeks.find((x) => x.week === week);
  return w != null && isDeloaded(undo, w as ProgramWeek);
}

/** Asked when A/B weeks are turned off while week A and week B differ. */
export const ROTATION_OFF_ASK: AskOptions = {
  title: "Make every week the same?",
  body: "Week A and week B have different workouts. Logged and deload weeks stay as they are.",
  cancelLabel: "Keep A/B weeks",
  choices: [
    { id: "A", label: "Use Week A for every week", hint: "Week 2 copies week 1, week 4 copies week 3, and so on." },
    { id: "B", label: "Use Week B for every week", hint: "Week 1 copies week 2, week 3 copies week 4, and so on." },
    { id: "keep", label: "Keep each week's workouts", hint: "Only the A/B letters go. B weeks keep their own workouts." },
  ],
};

/**
 * Turning A/B weeks off once the trainer answered `ROTATION_OFF_ASK`: null when they kept the
 * A/B weeks; else the new weeks, with a toast when one routine was copied over the other.
 */
export function rotationOff(
  weeks: ProgramWeek[],
  answer: Answer,
  hasLogs: (week: number) => boolean,
  isDeload: (week: number) => boolean,
): { weeks: ProgramWeek[]; text: string | null } | null {
  if (answer === "cancel" || answer === "confirm" || answer === "alt") return null;
  if (answer === "choice:keep") return { weeks: setAlternating(weeks, false), text: null };
  const use = answer === "choice:B" ? "B" : "A";
  const { weeks: next, skipped } = matchAlternatingWeeks(weeks, use, hasLogs, isDeload);
  return { weeks: next, text: matchNotice(use, skipped) };
}

/** "Copy this week to…": logged weeks are skipped. `weeks` is null when nothing changed. */
export function copyWeekOnto(
  weeks: ProgramWeek[],
  from: number,
  targets: readonly number[],
  hasLogs: (week: number) => boolean,
): { weeks: ProgramWeek[] | null; text: string } {
  const { weeks: next, skipped } = copyWeekTo(weeks, from, targets, hasLogs);
  return { weeks: skipped.length < targets.length ? next : null, text: copyNotice(from, targets, skipped) };
}

/** Move a session to a day (and place in it) on week index `wi`; with `later`, the later unfinished weeks follow. */
export function placeInWeeks(
  weeks: ProgramWeek[],
  wi: number,
  sid: string,
  weekday: number | null,
  index: number,
  later: boolean,
  nowWeek: number | null,
): ProgramWeek[] {
  const week = weeks[wi];
  if (!week) return weeks;
  const out = weeks.map((w, i) => (i === wi ? placeSession(w, sid, weekday, index) : w));
  return later ? applyPlacementToAllWeeks(out, week.week, forwardWeeks(out, week.week, nowWeek)) : out;
}

/** Auto-place: every week on its own (the rules are deterministic, so identical weeks land identically). */
export function autoPlaceWeeks(
  weeks: ProgramWeek[],
  days: { trainingDays: number[]; cardioDays: number[] | null; longRunDay: number | null },
  patternOf: (exerciseId: string) => MovementPattern | string | null,
): ProgramWeek[] {
  return weeks.map((w) => ({ ...w, sessions: placeSessions(w.sessions, days, patternOf as never) }));
}

/** Deload week index `wi` by the member's rule, or undo it while it is still the deloaded result
 *  (`undo` is updated in place). The week-1 basis reads the block's first same-letter week. */
export function deloadToggle(undo: DeloadUndo, weeks: ProgramWeek[], wi: number, deload: DeloadSettings): ProgramWeek | null {
  const week = weeks[wi];
  if (!week) return null;
  const week1 = deload.loadBasis === "week1" ? deloadBasisWeek(weeks, week.week) : undefined;
  return toggleDeload(undo, week, deload, week1);
}

/** A type labels the session for the whole block: the same session (kind + seq) in every week,
 *  or every same-letter week in an A/B block. Changes `weeks` in place (the editor's live copy). */
export function labelAllWeeks(weeks: ProgramWeek[], key: string, letter: string | null | undefined, t: Pick<SessionTypeDto, "id" | "name" | "format">) {
  for (const w of weeks) {
    if (letter && w.rotation !== letter) continue;
    for (const x of w.sessions) {
      if (sessionKey(x) === key && typeFitsKind(t.format, x.kind)) {
        x.typeId = t.id;
        x.typeName = t.name;
      }
    }
  }
}

export type SaveOutcome =
  | { ok: true; program: ProgramDto }
  | { ok: false; error: string; stale: boolean };

/**
 * Save the weeks and phasing as the next version, from `program.version` (`baseVersion`). A 409
 * means another save landed first (another tab, an AI fill): only a reload gets past it, unless
 * the server already holds exactly these edits (a save whose reply was lost on gym Wi-Fi).
 */
export async function saveProgramDoc(api: Pick<TrainerApi, "saveProgram" | "program">, program: ProgramDto): Promise<SaveOutcome> {
  try {
    return { ok: true, program: await api.saveProgram(program.id, program.weeks, program.phasing ?? null, program.version) };
  } catch (e) {
    const stale = (e as { status?: unknown }).status === 409;
    const error = isTransient(e) ? saveErrorText(e) : `Save failed: ${saveErrorText(e)}`;
    if (!stale) return { ok: false, error, stale };
    const latest = await api.program(program.id).catch(() => null);
    if (latest && sameProgramDoc(latest, program)) return { ok: true, program: latest };
    return { ok: false, stale, error: latest ? "This program changed since you opened it. Reload to see the latest." : error };
  }
}

/** Save a live program's direction (every weekly draft follows it until it changes); a blank one clears it. */
export function saveDirection(api: Pick<TrainerApi, "saveProgramDirection">, programId: string, text: string): Promise<ProgramDto> {
  return api.saveProgramDirection(programId, text.trim() || null);
}

/** What "Mark as an example" asks: the goal and level other members are matched on, and when to reuse it. */
export interface ExampleMark {
  goal: string;
  level: ProgramExampleDto["level"];
  note: string;
}

/** Put a program in the example library (days a week defaults to its exercise sessions per week). */
export function markExample(api: Pick<TrainerApi, "createExample">, programId: string, mark: ExampleMark): Promise<ProgramExampleDto> {
  return api.createExample({ programId, goal: mark.goal.trim(), level: mark.level, note: mark.note.trim() || undefined });
}

// ---- add and remove program weeks (the program panel) ----

/** Most weeks a program holds (`ProgramWeeksDocument`). */
export const MAX_PROGRAM_WEEKS = 26;
type WeeksAndPlan = { weeks: ProgramWeek[]; phasing: ProgramDto["phasing"] | null };

/**
 * Add a week at the end, copied from the last week that isn't a deload (fresh ids, so nothing
 * logged comes with it); with A/B weeks, the last of its own letter. The block plan gets the
 * copied week's line too. Null at the limit.
 */
export function addProgramWeek(doc: WeeksAndPlan, isDeload: (week: number) => boolean): (WeeksAndPlan & { from: number }) | null {
  const n = doc.weeks.length;
  if (n === 0 || n >= MAX_PROGRAM_WEEKS) return null;
  const letter = doc.weeks.some((w) => w.rotation) ? ((n + 1) % 2 ? "A" : "B") : null;
  const pool = doc.weeks.filter((w) => !letter || w.rotation === letter);
  const src = [...pool].reverse().find((w) => !isDeload(w.week)) ?? pool.at(-1) ?? doc.weeks[n - 1];
  const [copy] = cloneProgramWeeks([src]);
  const week = { ...copy, week: n + 1, ...(letter ? { rotation: letter } : {}) } as ProgramWeek;
  const ph = doc.phasing;
  const line = ph?.weeks?.find((w) => w.week === src.week);
  const phasing = ph
    ? {
        ...ph,
        ...(ph.plannedWeeks != null ? { plannedWeeks: n + 1 } : {}),
        ...(ph.weeks ? { weeks: [...ph.weeks.filter((w) => w.week <= n), ...(line ? [{ ...line, week: n + 1 }] : [])] } : {}),
      }
    : null;
  return { weeks: [...doc.weeks, week], phasing, from: src.week };
}

/**
 * Why week `week` can't be removed, or null when it can: a program keeps at least one week, a
 * logged week (or any week up to the last logged one) stays, so the weeks after it can move up
 * without moving a log, and an A/B block only loses its last week, so the letters keep their order.
 */
export function removeWeekRefusal(weeks: readonly ProgramWeek[], week: number, hasLogs: (week: number) => boolean): string | null {
  if (weeks.length <= 1) return "A program needs at least one week.";
  const lastLogged = Math.max(0, ...weeks.filter((w) => hasLogs(w.week)).map((w) => w.week));
  if (week <= lastLogged) return lastLogged === 1 ? "Week 1 has logs, so it stays." : `Weeks 1–${lastLogged} have logs, so they stay.`;
  // A/B weeks are always odd = A, even = B: removing a middle week would swap the letters after it.
  const last = Math.max(...weeks.map((w) => w.week));
  if (week !== last && weeks.some((w) => w.rotation)) return `This block alternates A/B weeks, so only the last week (${last}) can be removed.`;
  return null;
}

/** Remove week `week`: the weeks after it move up, with their block-plan lines. Check `removeWeekRefusal` first. */
export function removeProgramWeek(doc: WeeksAndPlan, week: number): WeeksAndPlan {
  const weeks = doc.weeks.filter((w) => w.week !== week).map((w, i) => ({ ...w, week: i + 1 }));
  const ph = doc.phasing;
  const phasing = ph
    ? {
        ...ph,
        ...(ph.plannedWeeks != null ? { plannedWeeks: weeks.length } : {}),
        ...(ph.weeks ? { weeks: ph.weeks.filter((w) => w.week !== week).map((w) => (w.week > week ? { ...w, week: w.week - 1 } : w)) } : {}),
      }
    : null;
  return { weeks, phasing };
}
