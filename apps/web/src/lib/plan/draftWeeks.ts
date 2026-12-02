import {
  canonicalDraft,
  copyWeekTargets,
  deloadBasisWeek,
  deloadWeek,
  placeSessions,
  replaceWeeksOps,
  type AiProgramDraft,
  type CopyTarget,
  type DeloadSettings,
  type DraftEditOp,
  type DraftSession,
  type PlacementDaysInput,
  type ProgramSession,
  type ProgramWeek,
  type RoleRank,
} from "@pt/shared";

/**
 * The plan canvas's week tools on an AI draft: Copy this week to…, Deload this week, Auto-place and
 * Restore an earlier version. Each one works out whole weeks with the rules in `@pt/shared` (the
 * deload rule, placement) and is saved as one `revert` op (`replaceWeeksOps`): one version, one
 * Undo, the server replaying and checking it. Draft weeks are read as program weeks only to run
 * those rules; what comes back is copied onto the draft's own sessions, so nothing else changes.
 */

type DraftWeekLike = AiProgramDraft["weeks"][number];
/** A plain copy: drafts on the page are reactive proxies, which structuredClone refuses. */
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
type Opts = { labels?: readonly RoleRank[]; keepOrder?: boolean };

/** The draft's sessions as program sessions, for the shared rules (ids are their places: "s1", "s1e2"). */
export function draftSessionsAsProgram(sessions: readonly DraftSession[]): ProgramSession[] {
  const seq = { exercises: 0, cardio: 0 };
  return sessions.map((s, d) => {
    const kind = s.kind ?? "exercises";
    seq[kind] += 1;
    return {
      id: `s${d + 1}`,
      name: s.name,
      seq: seq[kind],
      weekday: s.weekday ?? null,
      order: d,
      kind,
      ...(s.notes ? { notes: s.notes } : {}),
      cardio: s.cardio ?? null,
      exercises: s.exercises.map((e, i) => ({
        id: `s${d + 1}e${i + 1}`,
        exerciseId: e.exerciseId ?? `pending:${e.exerciseName ?? i}`,
        ...(e.exerciseName ? { exerciseName: e.exerciseName } : {}),
        order: i,
        prescribedSets: e.prescribedSets,
        ...(e.role ? { role: e.role } : {}),
        ...(e.group ? { group: e.group } : {}),
        ...(e.block ? { block: e.block } : {}),
      })),
    } as ProgramSession;
  });
}

const asProgramWeek = (w: DraftWeekLike): ProgramWeek =>
  ({ week: w.week, ...(w.rotation ? { rotation: w.rotation } : {}), sessions: draftSessionsAsProgram(w.sessions) }) as ProgramWeek;

/** A week's sessions as the trainer sees them (role order for an AI draft, theirs once edited). */
function shownWeeks(draft: AiProgramDraft, o: Opts): DraftWeekLike[] {
  return plain(canonicalDraft(plain(draft), o.labels, { keepOrder: o.keepOrder ?? false }).weeks);
}

/** "Copy this week to…" targets: the same-letter weeks, every week, then each week; locked weeks never. */
export function draftCopyTargets(draft: Pick<AiProgramDraft, "weeks">, from: number): CopyTarget[] {
  const open = draft.weeks.filter((w) => !w.locked || w.week === from);
  return copyWeekTargets(open as never, from).filter((t) => t.weeks.length > 0);
}

/** Copy week `from` onto `targets` (each keeps its number and letter): the ops, or null when nothing changes. */
export function copyWeekOps(draft: AiProgramDraft, from: number, targets: readonly number[], o: Opts = {}): DraftEditOp[] | null {
  const shown = shownWeeks(draft, o);
  const src = shown.find((w) => w.week === from);
  if (!src) return null;
  const weeks = targets.filter((t) => t !== from).map((week) => ({ week, sessions: plain(src.sessions) }));
  return replaceWeeksOps(plain(draft), weeks, o.labels, { keepOrder: o.keepOrder });
}

/**
 * Deload week `week` by the member's rule (`deloadWeek`; the week-1 basis reads the block's first
 * same-letter week): fewer sets, lighter loads, capped effort. Cardio and movement prep stay.
 */
export function deloadWeekOps(draft: AiProgramDraft, week: number, settings: DeloadSettings, o: Opts = {}): DraftEditOp[] | null {
  const shown = shownWeeks(draft, o);
  const at = shown.find((w) => w.week === week);
  if (!at) return null;
  const all = shown.map(asProgramWeek);
  const basis = settings.loadBasis === "week1" ? deloadBasisWeek(all, week) : undefined;
  const done = deloadWeek(asProgramWeek(at), settings, basis);
  const sessions = at.sessions.map((s, d) => ({
    ...plain(s),
    exercises: s.exercises.map((e, i) => ({ ...plain(e), prescribedSets: done.sessions[d].exercises[i].prescribedSets })),
  }));
  return replaceWeeksOps(plain(draft), [{ week, sessions }], o.labels, { keepOrder: o.keepOrder });
}

/**
 * Auto-place: every open week's sessions spread over the member's exercise and cardio days by the
 * placement rules (`placeSessions`; identical weeks land identically). Only the days change.
 */
export function autoPlaceOps(
  draft: AiProgramDraft,
  days: PlacementDaysInput,
  patternOf: (exerciseId: string) => string | null | undefined,
  o: Opts = {},
): DraftEditOp[] | null {
  const shown = shownWeeks(draft, o);
  const weeks = shown
    .filter((w) => !w.locked)
    .map((w) => {
      const placed = placeSessions(draftSessionsAsProgram(w.sessions), days, patternOf as never);
      const dayOf = new Map(placed.map((p) => [p.id, p.weekday ?? null]));
      return {
        week: w.week,
        sessions: w.sessions.map((s, d) => {
          const wd = dayOf.get(`s${d + 1}`) ?? null;
          const { weekday: _w, ...rest } = plain(s);
          return (wd ? { ...rest, weekday: wd } : rest) as DraftSession;
        }),
      };
    });
  return replaceWeeksOps(plain(draft), weeks, o.labels, { keepOrder: o.keepOrder });
}

/**
 * Put an earlier version back as the next one: its weeks as they were shown then (role order for an
 * AI version, the trainer's for a hand edit). Null when its weeks are the latest's already; a reason
 * when it can't be (a different number of weeks, or a locked week it would change).
 */
export function restoreOps(
  latest: AiProgramDraft,
  older: { draft: AiProgramDraft; trainerOrder?: boolean | null },
  o: Opts = {},
): { ops: DraftEditOp[] | null; why: string | null } {
  const was = canonicalDraft(plain(older.draft), o.labels, { keepOrder: older.trainerOrder ?? false }).weeks;
  const nums = (ws: readonly { week: number }[]) => ws.map((w) => w.week).join(",");
  if (nums(was) !== nums(latest.weeks)) return { ops: null, why: "It has a different number of weeks. Pick it in the block plan instead." };
  const ops = replaceWeeksOps(plain(latest), was.map((w) => ({ week: w.week, sessions: w.sessions })), o.labels, { keepOrder: o.keepOrder });
  return { ops, why: null };
}
