/**
 * Hand edits on an AI draft: move exercises, make or break supersets, move
 * them between sessions, and change what is in it — sets, exercises, cues,
 * roles, sessions and cardio — no AI call. Pure functions on `AiProgramDraft`.
 *
 * The trainer edits what they see. An AI-made draft is shown in role order, so
 * the first edit starts from the role-sorted list; a draft the trainer has
 * already edited (`keepOrder`) is shown as stored. Either way the result is
 * stored in the trainer's order, never re-sorted, with groups tidied
 * (normalizeGroups) — the trainer's order wins from then on. An op whose
 * result looks the same as before is reported as `changed: false` (the UI
 * disables it).
 *
 * Session blocks: each session lists movement prep first, then main work. A
 * move or superset stays inside its block; `block` moves rows across; rows
 * moved to another session land in its main work.
 *
 * `ref` = { day, slot }, both 1-based, into the draft as stored — the same
 * addressing `diffDrafts` uses. Each op edits one week (`week`, by number;
 * absent = the draft's first week); one request edits one week.
 */
import { z } from "zod";
import { DraftExerciseRef, DraftSession, DraftWeek, type AiProgramDraft } from "./ai";
import { blockOf, isPrep, MAX_MAIN_EXERCISES, MAX_PREP_EXERCISES, mainWork, movementPrep, orderByBlock, SESSION_BLOCK_NAMES, SessionBlock } from "./blocks";
import { CardioPrescription, EXERCISE_ROLE_INFO, ExerciseRole, isBuiltinRole, PrescribedSet, sortExercisesByRole, type ProgramExercise, type RoleRank } from "./domain";
import { exerciseUnits, groupKind, normalizeGroups, withSetCount } from "./groups";
import { progressExercise } from "./progression";
import { diffWeekSessions, rxLabel, type SlotChange } from "./slots";
import { forwardWeeks } from "./weekEdits";

export const DraftRef = z.object({
  day: z.number().int().min(1).max(14),
  slot: z.number().int().min(1).max(MAX_PREP_EXERCISES + MAX_MAIN_EXERCISES),
});
export type DraftRef = z.infer<typeof DraftRef>;

const Refs = z.array(DraftRef).min(1).max(40);
/** The draft week an op edits (by number); absent = the first week. */
const OpWeek = z.number().int().min(1).max(26).optional();
/** "This week and later": the structure change also goes to the later weeks (same A/B letter, never a locked week). */
const Forward = z.boolean().optional();
const Day = z.number().int().min(1).max(14);
/** Most sessions one draft week holds. */
export const MAX_DRAFT_SESSIONS = 14;

/** One step of a hand edit. A request replays its ops in order on the stored draft. */
export const DraftEditOp = z.discriminatedUnion("op", [
  /** Move rows up or down inside their session. A row stepping out of a superset leaves it. */
  z.object({ op: z.literal("move"), refs: Refs, dir: z.enum(["up", "down"]), week: OpWeek }),
  /** Join the neighbour's superset (or start one with it). */
  z.object({ op: z.literal("superset"), ref: DraftRef, with: z.enum(["above", "below"]), week: OpWeek }),
  /** Take a row out of its superset; it lands just after the group. */
  z.object({ op: z.literal("leave"), ref: DraftRef, week: OpWeek }),
  /** Append rows to the end of a session's main work, out of any superset. */
  z.object({ op: z.literal("moveTo"), refs: Refs, day: z.number().int().min(1).max(14), week: OpWeek }),
  /** Move rows to the end of their session's movement prep or main work, out of any superset. With `forward`, the later weeks' same rows move too. */
  z.object({ op: z.literal("block"), refs: Refs, to: SessionBlock, week: OpWeek, forward: Forward }),
  /** Make the rows (2+, one session) one new superset at the first row's place. */
  z.object({ op: z.literal("group"), refs: Refs.min(2), week: OpWeek }),
  /**
   * Undo: put the draft's own exercises back in an earlier arrangement. Each
   * entry names an exercise of the current draft, so nothing new comes in;
   * `sets` restores a set count a superset had grown.
   */
  z.object({
    op: z.literal("restore"),
    week: OpWeek,
    sessions: z
      .array(
        z
          .array(
            z.object({
              from: DraftRef,
              group: z.string().regex(/^[A-Z]$/).nullable(),
              sets: z.number().int().min(1).max(20),
              /** The row's stored block; absent = none stored (main, or a legacy prep label). */
              block: SessionBlock.optional(),
            })
          )
          .max(MAX_PREP_EXERCISES + MAX_MAIN_EXERCISES)
      )
      .min(1)
      .max(14),
  }),
  /** One exercise's prescribed sets (count, reps, load, RPE, rest, tempo, RIR, mode). In a superset a new count is the group's rounds. */
  z.object({ op: z.literal("sets"), ref: DraftRef, sets: z.array(PrescribedSet).min(1).max(20), week: OpWeek }),
  /** Another exercise in the row (a catalog id, or a new name added to the library on approve); its sets are kept. */
  z.object({
    op: z.literal("swap"),
    ref: DraftRef,
    exerciseId: z.string().uuid().optional(),
    exerciseName: z.string().trim().min(1).max(160).optional(),
    week: OpWeek,
    forward: Forward,
  }),
  /** A new exercise at the end of a session's movement prep or main work. */
  z.object({ op: z.literal("add"), day: Day, block: SessionBlock.optional(), exercise: DraftExerciseRef, week: OpWeek, forward: Forward }),
  z.object({ op: z.literal("remove"), ref: DraftRef, week: OpWeek, forward: Forward }),
  /** The member cue (the exercise's notes); empty clears it. */
  z.object({ op: z.literal("cue"), ref: DraftRef, notes: z.string().max(1000), week: OpWeek }),
  /** The role label; null clears it. */
  z.object({ op: z.literal("role"), ref: DraftRef, role: ExerciseRole.nullable(), week: OpWeek }),
  /** A session's name, type, day or notes (only the fields given). Name and type go forward; day and notes stay in the week. */
  z.object({
    op: z.literal("session"),
    day: Day,
    name: z.string().trim().min(1).max(160).optional(),
    type: z.string().max(40).nullable().optional(),
    weekday: z.number().int().min(1).max(7).nullable().optional(),
    notes: z.string().max(2000).optional(),
    week: OpWeek,
    forward: Forward,
  }),
  /** A new session at the end of the week: an exercise session with its first exercise, or a cardio session. */
  z.object({ op: z.literal("addSession"), session: DraftSession, week: OpWeek, forward: Forward }),
  z.object({ op: z.literal("removeSession"), day: Day, week: OpWeek, forward: Forward }),
  /** A cardio session's prescription. */
  z.object({ op: z.literal("cardio"), day: Day, cardio: CardioPrescription, week: OpWeek }),
  /**
   * Undo for the edits above: put whole weeks back as they were shown. Sent on
   * its own; a locked week or a week the draft doesn't have is refused.
   * `expect` stamps the weeks as the edit left them (draftWeeksStamp): when
   * they changed since (a newer edit, another tab), the undo is stale.
   */
  z.object({
    op: z.literal("revert"),
    weeks: z.array(DraftWeek).min(1).max(26),
    expect: z.string().min(1).max(64),
    /** Set on the inverse an edit hands back: this revert is that edit's Undo, worded as one ("Undid: …"). */
    undo: z.literal(true).optional(),
  }),
]);
export type DraftEditOp = z.infer<typeof DraftEditOp>;

export const DraftEditOps = z.array(DraftEditOp).min(1).max(20);

/** An op that cannot apply to this draft (stale ref, empty session, …). */
export class DraftEditError extends Error {}

/** What a stale Undo says; the editor turns Undo off when it sees it. */
export const DRAFT_UNDO_STALE = "This draft changed since that edit; Undo is off";
/** An Undo made for weeks that have changed since (the API answers 409). */
export class DraftEditStale extends DraftEditError {
  constructor() {
    super(DRAFT_UNDO_STALE);
  }
}

export interface DraftEditResult {
  draft: AiProgramDraft;
  /** Plain wording per op, e.g. "moved Plank to Session 2". */
  changes: string[];
  /** False when the result shows the same as the input (nothing to save). */
  changed: boolean;
  /** One op that puts the input draft back (Undo). */
  inverse: DraftEditOp;
}

/** Prefix of the chat line that tells the AI about a hand edit. */
export const DRAFT_EDIT_NOTE_PREFIX = "Edited the draft by hand";

const REVISION_PREFIX = "Edited by you: ";
/** Longest version-history label before the rest is summarised as "…and N more". */
const REVISION_MAX = 160;
const REVISION_MORE = /\s…and (\d+) more$/;
/** What a hand-edit version says once its edits cancel out. */
export const DRAFT_EDIT_UNDONE = "changes undone";

/**
 * Version-history label: "Edited by you: moved Plank to Session 2". Kept short:
 * changes past REVISION_MAX chars (plus `more` already hidden) read "…and N more".
 */
export function draftEditRevisionMessage(changes: string[], more = 0): string {
  if (changes.length === 0 && more === 0) return `${REVISION_PREFIX}${DRAFT_EDIT_UNDONE}`;
  const shown: string[] = [];
  let len = 0;
  for (const c of changes) {
    // The first change always shows (cut if it alone is too long).
    if (shown.length > 0 && len + 2 + c.length > REVISION_MAX) break;
    shown.push(shown.length === 0 && c.length > REVISION_MAX ? `${c.slice(0, REVISION_MAX - 1)}…` : c);
    len += (shown.length > 1 ? 2 : 0) + c.length;
  }
  const hidden = changes.length - shown.length + more;
  if (shown.length === 0) return `${REVISION_PREFIX}${hidden} changes`;
  return `${REVISION_PREFIX}${shown.join("; ")}${hidden > 0 ? ` …and ${hidden} more` : ""}`;
}

/** The changes a hand-edit label lists, and how many it summarised away. */
export function parseDraftEditRevision(message: string | null | undefined): { changes: string[]; more: number } {
  if (!message?.startsWith(REVISION_PREFIX)) return { changes: [], more: 0 };
  let body = message.slice(REVISION_PREFIX.length);
  const m = body.match(REVISION_MORE);
  const more = m ? Number(m[1]) : 0;
  if (m) body = body.slice(0, m.index);
  if (body === DRAFT_EDIT_UNDONE || body === "") return { changes: [], more };
  return { changes: body.split("; "), more };
}

export interface DraftEditNoteOpts {
  /** A later note for the same version (the trainer chatted in between). */
  continued?: boolean;
  /** The edits cancel out: the version shows the same as the one before it. */
  undone?: boolean;
}

const NOTE_HEAD = new RegExp(`^${DRAFT_EDIT_NOTE_PREFIX} \\(v(\\d+)(, continued)?\\): `);
const undoneBody = (version: number) => `${DRAFT_EDIT_UNDONE}, the draft is back to v${version - 1}`;

/** Chat line the AI reads: "Edited the draft by hand (v3): moved Plank to Session 2." */
export function draftEditNote(version: number, changes: string[], opts: DraftEditNoteOpts = {}): string {
  const head = `${DRAFT_EDIT_NOTE_PREFIX} (v${version}${opts.continued ? ", continued" : ""})`;
  const body = opts.undone ? undoneBody(version) : changes.join("; ");
  return `${head}: ${body}.`.slice(0, 4000);
}

/** Read a hand-edit note back: its version, whether it continues one, and its changes. */
export function parseDraftEditNote(content: string): { version: number; continued: boolean; changes: string[] } | null {
  const m = content.match(NOTE_HEAD);
  if (!m) return null;
  const version = Number(m[1]);
  const body = content.slice(m[0].length).replace(/\.$/, "");
  const changes = body === "" || body === undoneBody(version) ? [] : body.split("; ");
  return { version, continued: !!m[2], changes };
}

/**
 * Fold one more hand edit into the latest hand-edit version instead of a new
 * one. `lastNote` = the version's edit note when it is still the newest chat
 * line (it is rewritten); null when the trainer chatted since (a new
 * "continued" note is added). `same` = the version now shows the same as its
 * parent: kept, but labelled "changes undone".
 */
export function foldDraftEdit(opts: {
  version: number;
  revisionMessage: string | null | undefined;
  lastNote: string | null;
  changes: string[];
  same: boolean;
}): { revisionMessage: string; note: string } {
  const prev = parseDraftEditRevision(opts.revisionMessage);
  const before = opts.lastNote ? parseDraftEditNote(opts.lastNote) : null;
  const continued = opts.lastNote ? (before?.continued ?? false) : true;
  return {
    revisionMessage: opts.same
      ? `${REVISION_PREFIX}${DRAFT_EDIT_UNDONE}`
      : draftEditRevisionMessage([...prev.changes, ...opts.changes], prev.more),
    note: draftEditNote(opts.version, [...(before?.changes ?? []), ...opts.changes], { continued, undone: opts.same }),
  };
}

// ---------------------------------------------------------------------------

type Ex = DraftExerciseRef;
/** A working copy of an exercise, tagged with where it came from ("day:slot", 0-based). */
type W = Ex & { __k: string };

/**
 * Deep copy of plain draft JSON. Not structuredClone: UI state proxies
 * (Svelte $state) can't be structured-cloned, and drafts are JSON anyway.
 */
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const nameOf = (e: Ex) => e.exerciseName ?? e.exerciseId ?? "exercise";
const list = (names: string[]) => names.join(", ");

/** "Session 2" / "Cardio 1" per draft session, numbered per kind. */
export function draftSessionLabels(sessions: readonly { kind?: string | null }[]): string[] {
  const n = { exercises: 0, cardio: 0 };
  return sessions.map((s) => (s.kind === "cardio" ? `Cardio ${++n.cardio}` : `Session ${++n.exercises}`));
}

/**
 * How a draft is shown. `keepOrder` = the trainer has hand-edited it, so its
 * stored order is theirs and is never role-sorted (the generation's
 * `trainerOrder`).
 */
export interface DraftOrderOpts {
  keepOrder?: boolean;
}

/** A session's exercises in display order: role order for an AI-made draft, as stored once the order is the trainer's. */
export function shownExerciseOrder<T extends { role?: string | null; group?: string | null }>(
  l: readonly T[],
  labels?: readonly RoleRank[],
  opts: DraftOrderOpts = {}
): T[] {
  return opts.keepOrder ? orderByBlock(l) : sortExercisesByRole(l, labels);
}

/** Groups tidied and lettered by appearance, prep first, in role order unless the order is the trainer's — what the trainer sees. */
function canonicalList<T extends Ex>(l: readonly T[], labels?: readonly RoleRank[], keepOrder = false): T[] {
  return keepOrder ? normalizeGroups(orderByBlock(l)) : normalizeGroups(sortExercisesByRole(normalizeGroups(l), labels));
}

function strip(e: W): Ex {
  const { __k: _k, ...rest } = e;
  return rest as Ex;
}

/** JSON with object keys sorted, so key order never reads as a change. */
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, val) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : val
  );

/** The draft as shown: each session's exercises with tidy groups, role-sorted unless `keepOrder`. */
export function canonicalDraft(d: AiProgramDraft, labels?: readonly RoleRank[], opts: DraftOrderOpts = {}): AiProgramDraft {
  return {
    ...d,
    weeks: d.weeks.map((w) => ({
      ...w,
      sessions: w.sessions.map((s) => ({ ...s, exercises: canonicalList(s.exercises, labels, opts.keepOrder) })),
    })),
  };
}

export function sameDraft(a: AiProgramDraft, b: AiProgramDraft): boolean {
  return canon(a) === canon(b);
}

/** A week's sessions as the schema reads them, so a filled-in default never changes a stamp. */
const SessionsRead = z.array(DraftSession);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A deep copy with every `exerciseId` string mapped. */
const swapIds = (v: unknown, map: (id: string) => string): unknown =>
  JSON.parse(JSON.stringify(v), (k, x) => (k === "exerciseId" && typeof x === "string" ? map(x) : x));

/**
 * A short fingerprint of some weeks as shown (number and sessions, key order
 * and schema defaults ignored). Not a secret: it only tells a stale Undo from
 * a current one.
 */
export function draftWeeksStamp(weeks: readonly { week: number; sessions: readonly unknown[] }[]): string {
  const read = (s: readonly unknown[]) => {
    const r = SessionsRead.safeParse(s);
    if (r.success) return r.data;
    // Ids that aren't uuids (the demo's) fail the read: read with uuid stand-ins, so the defaults
    // (session kind, set fields) still fill in and the stamp doesn't hang on the id format.
    const to = new Map<string, string>();
    const from = new Map<string, string>();
    const stand = (id: string) => {
      if (UUID.test(id)) return id;
      let u = to.get(id);
      if (!u) {
        u = `00000000-0000-4000-8000-${String(to.size + 1).padStart(12, "0")}`;
        to.set(id, u);
        from.set(u, id);
      }
      return u;
    };
    const again = SessionsRead.safeParse(swapIds(s, stand));
    return again.success ? swapIds(again.data, (u) => from.get(u) ?? u) : s;
  };
  const text = canon([...weeks].sort((a, b) => a.week - b.week).map((w) => [w.week, read(w.sessions)]));
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
}

/** The stamp of these week numbers in a draft, as shown once the trainer has edited it. */
function stampOf(d: AiProgramDraft, weeks: readonly number[]): string {
  const want = new Set(weeks);
  return draftWeeksStamp(canonicalDraft(d, undefined, { keepOrder: true }).weeks.filter((w) => want.has(w.week)));
}

/** Working state of one week: one list per session, every exercise tagged with its origin. */
class Work {
  lists: W[][];
  /** The week's sessions (copies: session ops change them). */
  sessions: DraftSession[];
  /** Starts from the week as shown (role-sorted unless `keepOrder`). */
  constructor(
    sessions: DraftSession[],
    readonly labels: readonly RoleRank[] | undefined,
    keepOrder: boolean
  ) {
    this.sessions = sessions.map((s) => clone(s));
    this.lists = sessions.map((s, d) =>
      canonicalList(
        s.exercises.map((e, i) => ({ ...clone(e), __k: `${d}:${i}` })),
        labels,
        keepOrder
      )
    );
  }

  /** "Session 2" / "Cardio 1" per session, as they stand now. */
  get tags(): string[] {
    return draftSessionLabels(this.sessions);
  }

  /** The exercise at a stored ref (refs address the draft this Work started from). */
  get(ref: DraftRef): W {
    const key = `${ref.day - 1}:${ref.slot - 1}`;
    for (const l of this.lists) {
      const e = l.find((x) => x.__k === key);
      if (e) return e;
    }
    throw new DraftEditError(`no exercise at session ${ref.day}, slot ${ref.slot}`);
  }

  where(e: W): { d: number; i: number } {
    for (let d = 0; d < this.lists.length; d++) {
      const i = this.lists[d].indexOf(e);
      if (i >= 0) return { d, i };
    }
    throw new DraftEditError("exercise not found");
  }

  /** Tidy every session: groups re-lettered, one-member groups dropped. Order stays the trainer's. */
  settle() {
    this.lists = this.lists.map((l) => normalizeGroups(l));
  }

  /** Re-find an exercise after settle() (objects are copied when groups change). */
  find(key: string): W {
    for (const l of this.lists) {
      const e = l.find((x) => x.__k === key);
      if (e) return e;
    }
    throw new DraftEditError("exercise not found");
  }

  /** The week's sessions the lists describe. */
  result(): DraftSession[] {
    return this.sessions.map((s, d) => ({ ...clone(s), exercises: this.lists[d].map(strip) }));
  }
}

/** A letter no exercise in the list uses, so a new group never merges with a neighbour. */
function freshLetter(l: readonly Ex[]): string {
  const used = new Set(l.map((e) => e.group).filter(Boolean));
  for (let c = 90; c >= 65; c--) {
    const g = String.fromCharCode(c);
    if (!used.has(g)) return g;
  }
  throw new DraftEditError("too many supersets in one session");
}

function ungroup(e: W) {
  delete e.group;
}

/** The superset an exercise is in after settle(): "superset A in Session 1: Box Jump + Plank". */
function describeGroup(w: Work, key: string, verb = ""): string {
  const e = w.find(key);
  const { d } = w.where(e);
  const members = w.lists[d].filter((x) => x.group && x.group === e.group);
  if (members.length < 2) return `${verb}${nameOf(e)} in ${w.tags[d]}`;
  return `${verb}${groupKind(members.length).toLowerCase()} ${e.group} in ${w.tags[d]}: ${members.map(nameOf).join(" + ")}`;
}

/** Sessions an exercise may live in. */
function assertExerciseSession(w: Work, d: number) {
  if (w.sessions[d]?.kind === "cardio") throw new DraftEditError(`${w.tags[d]} is a cardio session`);
}

function assertNotEmpty(w: Work) {
  w.lists.forEach((l, d) => {
    if (w.sessions[d].kind !== "cardio" && l.length === 0) {
      throw new DraftEditError(`${w.tags[d]} would have no exercises`);
    }
    if (l.length > 0 && mainWork(l).length === 0) throw new DraftEditError(`${w.tags[d]} would have no main work`);
    if (movementPrep(l).length > MAX_PREP_EXERCISES) {
      throw new DraftEditError(`${w.tags[d]} would have more than ${MAX_PREP_EXERCISES} movement prep exercises`);
    }
    if (mainWork(l).length > MAX_MAIN_EXERCISES) throw new DraftEditError(`${w.tags[d]} would have more than ${MAX_MAIN_EXERCISES} exercises`);
  });
}

function uniqueRefs(w: Work, refs: readonly DraftRef[]): W[] {
  const out = [...new Set(refs.map((r) => w.get(r)))];
  // Top to bottom, session by session.
  return out.sort((a, b) => {
    const x = w.where(a);
    const y = w.where(b);
    return x.d - y.d || x.i - y.i;
  });
}

// ---- moves -----------------------------------------------------------------

/**
 * One row one step. Inside a superset it swaps with the next member; at the
 * group's edge it leaves the group and steps over the unit beyond it. An
 * ungrouped row steps over a whole neighbouring group, never into it.
 */
function moveOne(l: W[], e: W, dir: -1 | 1, blocked: (x: W) => boolean): boolean {
  const i = l.indexOf(e);
  const units = exerciseUnits(l);
  const ui = units.findIndex((u) => i >= u.start && i < u.start + u.items.length);
  const u = units[ui];
  // A unit in the other block is a wall: a move stays inside its block.
  const other = (v: { items: readonly W[] } | undefined) => !!v && blockOf(v.items[0]) !== blockOf(e);
  if (u.group && u.items.length > 1) {
    const j = i + dir;
    if (j >= u.start && j < u.start + u.items.length) {
      if (blocked(l[j])) return false;
      [l[i], l[j]] = [l[j], l[i]];
      return true;
    }
    // At the group's edge: out of the group, past the unit beyond it.
    const next = units[ui + dir];
    const beyond = other(next) ? undefined : next;
    if (beyond?.items.some(blocked)) return false;
    l.splice(i, 1);
    ungroup(e);
    if (dir === -1) l.splice(beyond ? beyond.start : u.start, 0, e);
    else l.splice(beyond ? beyond.start + beyond.items.length - 1 : u.start + u.items.length - 1, 0, e);
    return true;
  }
  const v = units[ui + dir];
  if (!v || other(v) || v.items.some(blocked)) return false;
  l.splice(i, 1);
  l.splice(dir === -1 ? v.start : v.start + v.items.length - 1, 0, e);
  return true;
}

function applyMove(w: Work, refs: readonly DraftRef[], dir: "up" | "down"): string[] {
  const picked = uniqueRefs(w, refs);
  const order = dir === "up" ? picked : [...picked].reverse();
  const sel = new Set<W>(picked);
  const moved = new Map<number, string[]>();
  for (const e of order) {
    const { d } = w.where(e);
    if (moveOne(w.lists[d], e, dir === "up" ? -1 : 1, (x) => sel.has(x))) {
      moved.set(d, [...(moved.get(d) ?? []), nameOf(e)]);
    }
  }
  w.settle();
  return [...moved].map(([d, names]) => `moved ${list(dir === "up" ? names : names.reverse())} ${dir} in ${w.tags[d]}`);
}

/** Move one row up or down within its session. */
export function moveDraftExercise(draft: AiProgramDraft, ref: DraftRef, dir: "up" | "down", labels?: readonly RoleRank[],
  opts: DraftOrderOpts = {}
) {
  return applyDraftEdit(draft, [{ op: "move", refs: [ref], dir }], labels, opts);
}

// ---- supersets ---------------------------------------------------------------

function applySuperset(w: Work, ref: DraftRef, side: "above" | "below"): string[] {
  const e = w.get(ref);
  const { d, i } = w.where(e);
  const l = w.lists[d];
  const n = l[side === "above" ? i - 1 : i + 1];
  if (!n) throw new DraftEditError(`nothing ${side} ${nameOf(e)}`);
  if (e.group && n.group === e.group) throw new DraftEditError(`${nameOf(e)} is already in that superset`);
  if (blockOf(n) !== blockOf(e)) throw new DraftEditError("a superset stays inside movement prep or main work");
  // Neighbours are adjacent, so joining is only a letter change; the old group may dissolve.
  const g = n.group ?? freshLetter(l);
  n.group = g;
  e.group = g;
  w.settle();
  return [describeGroup(w, e.__k)];
}

/** Join the neighbour's superset, or start one with it. */
export function supersetWith(draft: AiProgramDraft, ref: DraftRef, side: "above" | "below", labels?: readonly RoleRank[],
  opts: DraftOrderOpts = {}
) {
  return applyDraftEdit(draft, [{ op: "superset", ref, with: side }], labels, opts);
}

function applyLeave(w: Work, ref: DraftRef): string[] {
  const e = w.get(ref);
  const { d, i } = w.where(e);
  const l = w.lists[d];
  const g = e.group;
  if (!g) throw new DraftEditError(`${nameOf(e)} is not in a superset`);
  let end = i;
  while (l[end + 1]?.group === g) end++;
  l.splice(i, 1);
  ungroup(e);
  l.splice(end, 0, e);
  w.settle();
  return [`took ${nameOf(e)} out of superset ${g} in ${w.tags[d]}`];
}

/** Take a row out of its superset; it lands just after the group, and a one-member group dissolves. */
export function leaveSuperset(draft: AiProgramDraft, ref: DraftRef, labels?: readonly RoleRank[],
  opts: DraftOrderOpts = {}
) {
  return applyDraftEdit(draft, [{ op: "leave", ref }], labels, opts);
}

function applyGroup(w: Work, refs: readonly DraftRef[]): string[] {
  const picked = uniqueRefs(w, refs);
  if (picked.length < 2) throw new DraftEditError("pick two or more exercises");
  const { d, i: first } = w.where(picked[0]);
  if (picked.some((e) => w.where(e).d !== d)) throw new DraftEditError("pick exercises from one session");
  if (picked.some((e) => blockOf(e) !== blockOf(picked[0]))) throw new DraftEditError("pick exercises from one block");
  const sel = new Set(picked);
  const l = w.lists[d].filter((e) => !sel.has(e));
  // Land at the first row's place, but never inside another superset.
  let at = first;
  while (l[at - 1]?.group && l[at - 1].group === l[at]?.group) at++;
  const g = freshLetter(w.lists[d]);
  for (const e of picked) e.group = g;
  l.splice(at, 0, ...picked);
  w.lists[d] = l;
  w.settle();
  return [describeGroup(w, picked[0].__k, "made ")];
}

/** Make the selected rows (2+, one session) one superset at the first one's place. */
export function supersetSelected(draft: AiProgramDraft, refs: DraftRef[], labels?: readonly RoleRank[],
  opts: DraftOrderOpts = {}
) {
  return applyDraftEdit(draft, [{ op: "group", refs }], labels, opts);
}

// ---- sessions ------------------------------------------------------------------

function applyMoveTo(w: Work, refs: readonly DraftRef[], day: number): string[] {
  const t = day - 1;
  if (!w.lists[t]) throw new DraftEditError(`no session ${day}`);
  assertExerciseSession(w, t);
  const picked = uniqueRefs(w, refs);
  for (const e of picked) {
    const { d, i } = w.where(e);
    w.lists[d].splice(i, 1);
    ungroup(e);
    toBlock(e, "main");
    w.lists[t].push(e);
  }
  assertNotEmpty(w);
  w.settle();
  return [`moved ${list(picked.map(nameOf))} to ${w.tags[t]}`];
}

/** Set a row's block; main is stored as no block unless a legacy prep label needs it said. */
function toBlock(e: W, to: SessionBlock) {
  delete e.block;
  if (blockOf(e) !== to) e.block = to;
}

function applyBlock(w: Work, refs: readonly DraftRef[], to: SessionBlock, fx: Forward | null = null): string[] {
  const picked = uniqueRefs(w, refs).filter((e) => blockOf(e) !== to);
  const moved = new Map<number, string[]>();
  const places = picked.map((e) => placeOf(w, e));
  for (const e of picked) {
    const { d, i } = w.where(e);
    const l = w.lists[d];
    l.splice(i, 1);
    ungroup(e);
    toBlock(e, to);
    // The list is prep first: the end of prep is right after the last prep row.
    l.splice(to === "prep" ? l.filter(isPrep).length : l.length, 0, e);
    moved.set(d, [...(moved.get(d) ?? []), nameOf(e)]);
  }
  assertNotEmpty(w);
  w.settle();
  // Forward, as weekEdits does: each later week's same row, when it has room and keeps main work.
  for (const at of places) {
    forEachForward(fx, at.tag, (s) => {
      const j = exerciseAt(s, at.id, at.occurrence);
      if (j < 0 || blockOf(s.exercises[j]) === to || !roomIn(s.exercises, to)) return false;
      if (to === "prep" && mainWork(s.exercises).length <= 1) return false;
      const e = clone(s.exercises[j]) as W;
      ungroup(e);
      toBlock(e, to);
      const rest = s.exercises.filter((_, k) => k !== j);
      rest.splice(to === "prep" ? rest.filter(isPrep).length : rest.length, 0, strip(e));
      s.exercises = normalizeGroups(rest);
      return true;
    });
  }
  return [...moved].map(([d, names]) => `moved ${list(names)} to ${SESSION_BLOCK_NAMES[to].toLowerCase()} in ${w.tags[d]}`);
}

/** Move rows to the end of their session's movement prep or main work. */
export function moveToBlockInDraft(draft: AiProgramDraft, refs: DraftRef[], to: SessionBlock, labels?: readonly RoleRank[],
  opts: DraftOrderOpts = {}
) {
  return applyDraftEdit(draft, [{ op: "block", refs, to }], labels, opts);
}

/** Append rows to the end of a session's main work (out of any superset). */
export function moveToSession(draft: AiProgramDraft, refs: DraftRef[], day: number, labels?: readonly RoleRank[],
  opts: DraftOrderOpts = {}
) {
  return applyDraftEdit(draft, [{ op: "moveTo", refs, day }], labels, opts);
}

// ---- undo ---------------------------------------------------------------------------

function applyRestore(w: Work, sessions: Extract<DraftEditOp, { op: "restore" }>["sessions"]): string[] {
  if (sessions.length !== w.lists.length) throw new DraftEditError("the draft's sessions changed");
  const used = new Set<W>();
  const total = w.lists.reduce((n, l) => n + l.length, 0);
  w.lists = sessions.map((items, d) => {
    if (items.length > 0) assertExerciseSession(w, d);
    const l = items.map((it) => {
      const src = w.get(it.from);
      if (used.has(src)) throw new DraftEditError("an exercise is listed twice");
      used.add(src);
      const e: W = { ...src, prescribedSets: withSetCount(src.prescribedSets, it.sets) };
      if (it.group) e.group = it.group;
      else ungroup(e);
      if (it.block) e.block = it.block;
      else delete e.block;
      return e;
    });
    return normalizeGroups(orderByBlock(l));
  });
  if (used.size !== total) throw new DraftEditError("every exercise must be placed");
  assertNotEmpty(w);
  return ["order and supersets put back"];
}

// ---- content edits (sets, exercises, sessions, cardio) ---------------------------

type ContentOp = Exclude<DraftEditOp, { op: "move" | "superset" | "leave" | "moveTo" | "block" | "group" | "restore" | "revert" }>;
/** Ops that only rearrange rows: their Undo is a `restore`. Every other op's Undo is a `revert`. */
const ARRANGE_OPS: ReadonlySet<DraftEditOp["op"]> = new Set(["move", "superset", "leave", "moveTo", "block", "group", "restore"]);

/**
 * Later weeks a forward edit reaches: their sessions as shown, changed in
 * place. `hit` collects the weeks an edit really changed.
 */
interface Forward {
  targets: number[];
  weeks: Map<number, DraftSession[]>;
  phasing: AiProgramDraft["phasing"];
  hit: Set<number>;
}

/** An exercise's identity across weeks: its catalog id, else its name. */
const identity = (e: Ex) => e.exerciseId ?? (e.exerciseName ?? "").trim().toLowerCase();
/** Where an exercise sits across weeks: its session's tag, identity and occurrence among same-identity rows. */
function placeOf(w: Work, e: W): { tag: string; id: string; occurrence: number } {
  const { d } = w.where(e);
  const id = identity(e);
  return { tag: w.tags[d], id, occurrence: w.lists[d].filter((x) => identity(x) === id).indexOf(e) };
}
function sessionAt(sessions: DraftSession[], tag: string): number {
  return draftSessionLabels(sessions).indexOf(tag);
}
function exerciseAt(s: DraftSession, id: string, occurrence: number): number {
  let n = -1;
  return s.exercises.findIndex((x) => identity(x) === id && ++n === occurrence);
}
const roomIn = (l: readonly Ex[], block: SessionBlock) =>
  block === "prep" ? movementPrep(l).length < MAX_PREP_EXERCISES : mainWork(l).length < MAX_MAIN_EXERCISES;

/** Run `fn` on each forward week's matching session; it returns true when it changed it. */
function forEachForward(fx: Forward | null, tag: string, fn: (s: DraftSession, sessions: DraftSession[], week: number) => boolean) {
  if (!fx) return;
  for (const n of fx.targets) {
    const sessions = fx.weeks.get(n)!;
    const d = sessionAt(sessions, tag);
    if (d < 0) continue;
    if (fn(sessions[d], sessions, n)) fx.hit.add(n);
  }
}

/** An added exercise's sets in each forward week, chained with the block's rules as weekEdits does. */
function chainForward(e: Ex, fx: Forward): Map<number, Ex> {
  const out = new Map<number, Ex>();
  let base = e;
  for (const n of fx.targets) {
    const plan = fx.phasing?.weeks?.find((p) => p.week === n);
    const next = progressExercise(base as unknown as ProgramExercise, plan?.progression) as unknown as Ex;
    out.set(n, next);
    if (plan?.directive !== "deload") base = next;
  }
  return out;
}

/** "3×5 @RPE 8 · 100 kg" without the noise of an empty field. */
const rxText = (sets: readonly PrescribedSet[]) => rxLabel(sets as PrescribedSet[]);

function applySets(w: Work, ref: DraftRef, sets: readonly PrescribedSet[]): string[] {
  const e = w.get(ref);
  const { d } = w.where(e);
  const next = sets.map((s, i) => ({ ...clone(s), setNumber: i + 1 }));
  const count = e.prescribedSets.length;
  e.prescribedSets = next;
  // In a superset the count is the group's rounds: every member follows.
  if (e.group && next.length !== count) {
    for (const m of w.lists[d]) if (m !== e && m.group === e.group) m.prescribedSets = withSetCount(m.prescribedSets, next.length);
  }
  w.settle();
  return [`${nameOf(e)}: ${rxText(next)}`];
}

function applySwap(w: Work, op: Extract<DraftEditOp, { op: "swap" }>, fx: Forward | null): string[] {
  if (!op.exerciseId && !op.exerciseName) throw new DraftEditError("pick an exercise or type its name");
  const e = w.get(op.ref);
  const from = nameOf(e);
  const at = placeOf(w, e);
  const swap = (x: Ex) => {
    if (op.exerciseId) x.exerciseId = op.exerciseId;
    else delete x.exerciseId;
    if (op.exerciseName) x.exerciseName = op.exerciseName;
    else delete x.exerciseName;
  };
  swap(e);
  forEachForward(fx, at.tag, (s) => {
    const i = exerciseAt(s, at.id, at.occurrence);
    if (i < 0) return false;
    swap(s.exercises[i]);
    return true;
  });
  return [`swapped ${from} for ${nameOf(e)} in ${at.tag}`];
}

function applyAdd(w: Work, op: Extract<DraftEditOp, { op: "add" }>, fx: Forward | null): string[] {
  const d = op.day - 1;
  if (!w.lists[d]) throw new DraftEditError(`no session ${op.day}`);
  assertExerciseSession(w, d);
  const block = op.block ?? "main";
  const { group: _g, ...bare } = clone(op.exercise);
  const e: W = { ...bare, __k: "new" };
  toBlock(e, block);
  const l = w.lists[d];
  l.splice(block === "prep" ? l.filter(isPrep).length : l.length, 0, e);
  assertNotEmpty(w);
  w.settle();
  const tag = w.tags[d];
  if (fx) {
    const chain = chainForward(strip(e), fx);
    forEachForward(fx, tag, (s, _all, n) => {
      if (s.kind === "cardio" || !roomIn(s.exercises, block)) return false;
      const x = chain.get(n)!;
      s.exercises.splice(block === "prep" ? s.exercises.filter(isPrep).length : s.exercises.length, 0, clone(x));
      return true;
    });
  }
  return [`added ${nameOf(e)} to ${block === "prep" ? `movement prep in ${tag}` : tag}`];
}

function applyRemove(w: Work, op: Extract<DraftEditOp, { op: "remove" }>, fx: Forward | null): string[] {
  const e = w.get(op.ref);
  const at = placeOf(w, e);
  const { d, i } = w.where(e);
  w.lists[d].splice(i, 1);
  assertNotEmpty(w);
  w.settle();
  forEachForward(fx, at.tag, (s) => {
    const j = exerciseAt(s, at.id, at.occurrence);
    if (j < 0) return false;
    const rest = s.exercises.filter((_, k) => k !== j);
    // Never empties a later week's session, nor leaves it without main work.
    if (rest.length === 0 || mainWork(rest).length === 0) return false;
    s.exercises = normalizeGroups(rest);
    return true;
  });
  return [`removed ${nameOf(e)} from ${at.tag}`];
}

const quote = (t: string) => `“${t.length > 60 ? `${t.slice(0, 59)}…` : t}”`;

function applyCue(w: Work, ref: DraftRef, notes: string): string[] {
  const e = w.get(ref);
  const t = notes.trim();
  if (t) e.notes = t;
  else delete e.notes;
  return [t ? `${nameOf(e)}: cue ${quote(t)}` : `${nameOf(e)}: cue removed`];
}

/** A role's name as the trainer reads it ("Movement prep"), never its stored key. */
function roleName(role: string, labels: readonly RoleRank[] | undefined): string {
  const named = labels?.find((l) => l.key === role)?.name;
  if (named) return named;
  return isBuiltinRole(role) ? EXERCISE_ROLE_INFO[role].name : "a label of yours";
}

function applyRole(w: Work, ref: DraftRef, role: string | null): string[] {
  const e = w.get(ref);
  if (role) e.role = role as Ex["role"];
  else delete e.role;
  // The legacy Movement prep label moves a row with no block into prep: the session must keep main work.
  assertNotEmpty(w);
  return [role ? `${nameOf(e)}: role ${roleName(role, w.labels)}` : `${nameOf(e)}: no role`];
}

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function applySession(w: Work, op: Extract<DraftEditOp, { op: "session" }>, fx: Forward | null): string[] {
  const d = op.day - 1;
  const s = w.sessions[d];
  if (!s) throw new DraftEditError(`no session ${op.day}`);
  const tag = w.tags[d];
  const out: string[] = [];
  const oldName = s.name;
  if (op.name !== undefined && op.name !== s.name) {
    out.push(`renamed ${tag} to ${quote(op.name)}`);
    s.name = op.name;
  }
  if (op.type !== undefined && (op.type || undefined) !== s.type) {
    out.push(op.type ? `${tag}: type ${op.type}` : `${tag}: no type`);
    if (op.type) s.type = op.type;
    else delete s.type;
  }
  if (op.weekday !== undefined && (op.weekday ?? null) !== (s.weekday ?? null)) {
    out.push(`${tag}: ${op.weekday ? DAY_NAMES[op.weekday - 1] : "any day"}`);
    s.weekday = op.weekday;
  }
  if (op.notes !== undefined && (op.notes.trim() || undefined) !== s.notes) {
    const t = op.notes.trim();
    out.push(t ? `${tag}: note ${quote(t)}` : `${tag}: note removed`);
    if (t) s.notes = t;
    else delete s.notes;
  }
  // Name and type are structure: they go forward. Day and notes stay in this week.
  // A rename reaches only weeks that still had the old name (one the trainer renamed there stays).
  forEachForward(fx, tag, (x) => {
    let hit = false;
    if (op.name !== undefined && x.name === oldName && x.name !== op.name) {
      x.name = op.name;
      hit = true;
    }
    if (op.type !== undefined && (op.type || undefined) !== x.type) {
      if (op.type) x.type = op.type;
      else delete x.type;
      hit = true;
    }
    return hit;
  });
  return out;
}

function applyAddSession(w: Work, session: DraftSession, fx: Forward | null): string[] {
  if (w.sessions.length >= MAX_DRAFT_SESSIONS) throw new DraftEditError(`a week holds at most ${MAX_DRAFT_SESSIONS} sessions`);
  const s = clone(session);
  const d = w.sessions.length;
  w.sessions.push({ ...s, exercises: [] });
  w.lists.push(normalizeGroups(orderByBlock(s.exercises.map((e, i) => ({ ...e, __k: `new:${i}` })))));
  assertNotEmpty(w);
  const tag = w.tags[d];
  if (fx) {
    const chains = s.exercises.map((e) => chainForward(e, fx));
    for (const n of fx.targets) {
      const sessions = fx.weeks.get(n)!;
      if (sessions.length >= MAX_DRAFT_SESSIONS || draftSessionLabels(sessions).includes(tag)) continue;
      sessions.push({ ...clone(s), exercises: s.exercises.map((e, i) => ({ ...clone(chains[i].get(n)!), ...(e.group ? { group: e.group } : {}) })) });
      fx.hit.add(n);
    }
  }
  return [s.name.trim() === tag ? `added ${tag}` : `added ${tag} ${quote(s.name)}`];
}

function applyRemoveSession(w: Work, day: number, fx: Forward | null): string[] {
  const d = day - 1;
  const s = w.sessions[d];
  if (!s) throw new DraftEditError(`no session ${day}`);
  if (w.sessions.length <= 1) throw new DraftEditError("a week needs at least one session");
  const tag = w.tags[d];
  w.sessions.splice(d, 1);
  w.lists.splice(d, 1);
  forEachForward(fx, tag, (x, sessions) => {
    if (sessions.length <= 1) return false;
    sessions.splice(sessions.indexOf(x), 1);
    return true;
  });
  return [`removed ${tag} ${quote(s.name)}`];
}

/** "Bike 45 min · zone 2": what a cardio prescription asks for, short. */
function cardioWords(c: CardioPrescription): string {
  const head = [c.modality, c.durationMin ? `${c.durationMin} min` : "", c.distanceKm ? `${c.distanceKm} km` : ""].filter(Boolean).join(" ");
  const how = [c.hrZone ? `zone ${c.hrZone}` : "", c.intensity ?? "", c.targetRpe ? `RPE ${c.targetRpe}` : "", c.intervals?.length ? `${c.intervals.length} intervals` : ""].filter(Boolean);
  return [head, ...how].join(" · ");
}

function applyCardio(w: Work, day: number, cardio: CardioPrescription): string[] {
  const d = day - 1;
  const s = w.sessions[d];
  if (!s) throw new DraftEditError(`no session ${day}`);
  if (s.kind !== "cardio") throw new DraftEditError(`${w.tags[d]} is not a cardio session`);
  s.cardio = clone(cardio);
  return [`${w.tags[d]}: ${cardioWords(cardio)}`];
}

function applyContent(w: Work, op: ContentOp, fx: Forward | null): string[] {
  switch (op.op) {
    case "sets":
      return applySets(w, op.ref, op.sets);
    case "swap":
      return applySwap(w, op, fx);
    case "add":
      return applyAdd(w, op, fx);
    case "remove":
      return applyRemove(w, op, fx);
    case "cue":
      return applyCue(w, op.ref, op.notes);
    case "role":
      return applyRole(w, op.ref, op.role);
    case "session":
      return applySession(w, op, fx);
    case "addSession":
      return applyAddSession(w, op.session, fx);
    case "removeSession":
      return applyRemoveSession(w, op.day, fx);
    case "cardio":
      return applyCardio(w, op.day, op.cardio);
  }
}

/** "W2", "W2–W5" or "W2, W4, W6". */
export function weekRangeText(weeks: readonly number[]): string {
  const ws = [...new Set(weeks)].sort((a, b) => a - b);
  if (ws.length > 2 && ws.every((n, i) => i === 0 || n === ws[i - 1] + 1)) return `W${ws[0]}–W${ws.at(-1)}`;
  return ws.map((n) => `W${n}`).join(", ");
}

/**
 * Undo by whole weeks. Nothing about the weeks sent is trusted: they must be
 * the weeks the edit changed, still as it left them (`expect`, else
 * DraftEditStale), and pass what every edit keeps — sessions with main work,
 * the prep and main caps, no exercises in a cardio session. (The schema has
 * already held the set and session limits.)
 */
function applyRevert(draft: AiProgramDraft, shown: AiProgramDraft, op: Extract<DraftEditOp, { op: "revert" }>, labels?: readonly RoleRank[]): DraftEditResult {
  const seen = new Set<number>();
  const out = clone(shown);
  const before: DraftWeek[] = [];
  for (const w of op.weeks) {
    if (seen.has(w.week)) throw new DraftEditError(`week ${w.week} is listed twice`);
    seen.add(w.week);
    const i = draft.weeks.findIndex((x) => x.week === w.week);
    if (i < 0) throw new DraftEditError(`no week ${w.week}`);
    if (draft.weeks[i].locked) throw new DraftEditError(`week ${w.week} is yours — it stays as you wrote it`);
  }
  if (stampOf(draft, [...seen]) !== op.expect) throw new DraftEditStale();
  for (const w of op.weeks) {
    const i = draft.weeks.findIndex((x) => x.week === w.week);
    // An undo only puts back weeks its edit changed.
    if (canon(shown.weeks[i].sessions) === canon(w.sessions)) throw new DraftEditError(`week ${w.week} is already like that`);
    const work = new Work(w.sessions, labels, true);
    work.lists.forEach((l, d) => l.length > 0 && assertExerciseSession(work, d));
    assertNotEmpty(work);
    before.push(clone(shown.weeks[i]));
    out.weeks[i] = { ...out.weeks[i], sessions: clone(w.sessions) };
  }
  const weeks = [...seen];
  const changes = op.undo ? undoWording(before, op.weeks, draft.weeks.length > 1) : revertWording(before, op.weeks, draft.weeks.length > 1);
  return { draft: out, changes, changed: true, inverse: { op: "revert", weeks: before, expect: stampOf(out, weeks), undo: true } };
}

/** Up to this many changes a week are spelled out; more are counted, naming the first exercises. */
const REVERT_LINES = 2;

/** One change in the words the other ops use ("swapped Squat for Front Squat", "Squat: 4 × 5"). */
function changeWords(c: SlotChange, after: DraftWeek): string {
  switch (c.kind) {
    case "swap":
      return `swapped ${c.from} for ${c.to}`;
    case "rx": {
      const e = c.afterSlot != null ? after.sessions[c.day - 1]?.exercises[c.afterSlot - 1] : undefined;
      return `${c.exercise}: ${e ? rxText(e.prescribedSets) : c.to}`;
    }
    case "added":
      return `added ${c.exercise}`;
    case "removed":
      return `removed ${c.exercise}`;
    case "cardio":
      return `${c.exercise}: ${c.to}`;
    default:
      return c.from ? `${c.exercise}: ${c.from} → ${c.to}` : `${c.exercise}: ${c.to}`;
  }
}

/** "W3–W6", "W2, W4". */
function weeksLabel(weeks: readonly number[]): string {
  const w = [...weeks].sort((a, b) => a - b);
  return w.length > 2 && w.every((n, i) => i === 0 || n === w[i - 1] + 1) ? `W${w[0]}–W${w.at(-1)}` : w.map((n) => `W${n}`).join(", ");
}

/**
 * What a whole-week replacement changed (an Undo, or weeks set by hand as a whole: a copied week,
 * an earlier version put back, a deloaded or placed week), read from the weeks themselves. A few
 * changes are spelled out ("swapped Squat for Front Squat, Row: 3×10"); more are counted with the
 * first exercises named ("13 changes: Squat, Row, Curl and more"). Weeks with the same changes
 * share a line ("W2–W6: …").
 */
function revertWording(before: readonly DraftWeek[], after: readonly DraftWeek[], tagged: boolean): string[] {
  const lines = new Map<string, number[]>();
  for (const w of after) {
    const was = before.find((b) => b.week === w.week);
    const changes = was ? diffWeekSessions(was, w) : [];
    let text: string;
    if (changes.length === 0) text = "cues, notes or order changed";
    else if (changes.length <= REVERT_LINES) text = changes.map((c) => changeWords(c, w)).join(", ");
    else {
      const names = [...new Set(changes.map((c) => (c.kind === "swap" ? c.to : c.exercise) ?? ""))].filter(Boolean);
      text = `${changes.length} changes: ${names.slice(0, 3).join(", ")}${names.length > 3 ? " and more" : ""}`;
    }
    lines.set(text, [...(lines.get(text) ?? []), w.week]);
  }
  return [...lines].map(([text, weeks]) => (tagged ? `${weeksLabel(weeks)}: ${text}` : text));
}

/** One change an Undo made, from the week as the edit left it to the week put back. */
function undoWords(c: SlotChange, before: DraftWeek, after: DraftWeek): string {
  const ex = (w: DraftWeek, slot: number | null) => (slot != null ? w.sessions[c.day - 1]?.exercises[slot - 1] : undefined);
  switch (c.kind) {
    case "swap":
      return `${c.from} → ${c.to}`;
    case "rx": {
      const was = ex(before, c.beforeSlot);
      const now = ex(after, c.afterSlot);
      return `${c.exercise} ${was ? rxText(was.prescribedSets) : c.from} → ${now ? rxText(now.prescribedSets) : c.to}`;
    }
    case "added":
      return `${c.exercise} put back`;
    case "removed":
      return `${c.exercise} taken out`;
    default:
      return c.from ? `${c.exercise} ${c.from} → ${c.to}` : `${c.exercise} ${c.to}`;
  }
}

/**
 * What an Undo put back, worded as an Undo whatever the edit was ("Undid: W1 Romanian Deadlift
 * 3×10 @RPE 7 → 3×8 @RPE 7"), so neither the trainer nor the AI reads it as a new edit. A few
 * changes are spelled out; more are counted with the first exercises named.
 */
function undoWording(before: readonly DraftWeek[], after: readonly DraftWeek[], tagged: boolean): string[] {
  const lines = new Map<string, number[]>();
  for (const w of after) {
    const was = before.find((b) => b.week === w.week);
    const changes = was ? diffWeekSessions(was, w) : [];
    let text: string;
    if (!was || changes.length === 0) text = "cues, notes or order put back";
    else if (changes.length <= REVERT_LINES) text = changes.map((c) => undoWords(c, was, w)).join(", ");
    else {
      const names = [...new Set(changes.map((c) => (c.kind === "swap" ? c.to : c.exercise) ?? ""))].filter(Boolean);
      text = `${changes.length} changes: ${names.slice(0, 3).join(", ")}${names.length > 3 ? " and more" : ""}`;
    }
    lines.set(text, [...(lines.get(text) ?? []), w.week]);
  }
  return [...lines].map(([text, weeks]) => `Undid: ${tagged ? `${weeksLabel(weeks)} ` : ""}${text}`);
}

/**
 * Replace whole weeks of an AI draft by hand (copy a week onto others, put an earlier version
 * back, deload or place a week): one `revert` op that sends only the weeks that change, with the
 * stamp the server checks. Locked weeks and weeks the draft doesn't have are left out; null when
 * nothing would change.
 */
export function replaceWeeksOps(
  draft: AiProgramDraft,
  weeks: readonly { week: number; sessions: DraftSession[] }[],
  labels?: readonly RoleRank[],
  opts: DraftOrderOpts = {}
): DraftEditOp[] | null {
  const shown = canonicalDraft(draft, labels, { keepOrder: opts.keepOrder ?? false });
  const send = weeks.filter((w) => {
    const i = draft.weeks.findIndex((x) => x.week === w.week);
    return i >= 0 && !draft.weeks[i].locked && canon(shown.weeks[i].sessions) !== canon(w.sessions);
  });
  if (!send.length) return null;
  const out = send.map((w) => ({ week: w.week, sessions: clone(w.sessions) as DraftSession[] }));
  return [{ op: "revert", weeks: out as DraftWeek[], expect: stampOf(draft, out.map((w) => w.week)) }];
}

// ---- replay ----------------------------------------------------------------------------

/**
 * Replay ops on a draft. Refs in each op address the draft as it stands before
 * that op (as stored). The first op starts from the draft as shown (role order
 * unless `keepOrder`); the result is in the trainer's order. Throws
 * DraftEditError when an op cannot apply.
 *
 * Ops edit one week. A structure op sent with `forward` (swap, add, remove,
 * session name or type, add or remove a session) also reaches the later weeks
 * `forwardWeeks` names — the same A/B letter, never a locked week — matching
 * sessions by their tag ("Session 2") and exercises by catalog id (else name)
 * and occurrence; a week without the match, or without room, is left alone.
 * Sets, cues, roles and cardio stay in their week. Undo: a `restore` when the
 * ops only rearranged rows, else a `revert` of every week they changed.
 */
export function applyDraftEdit(
  draft: AiProgramDraft,
  ops: readonly DraftEditOp[],
  labels?: readonly RoleRank[],
  opts: DraftOrderOpts = {}
): DraftEditResult {
  const keepOrder = opts.keepOrder ?? false;
  // Other weeks are stored as shown, so the order the trainer saw stays theirs.
  const shown = canonicalDraft(draft, labels, { keepOrder });
  const first = ops[0];
  if (first?.op === "revert" && ops.length === 1) return applyRevert(draft, shown, first, labels);
  if (ops.some((op) => op.op === "revert")) throw new DraftEditError("an undo is sent on its own");
  const weekOf = (op: DraftEditOp) => ("week" in op && op.week) || draft.weeks[0].week;
  const weekNo = weekOf(first);
  if (ops.some((op) => weekOf(op) !== weekNo)) throw new DraftEditError("edit one week at a time");
  const wi = draft.weeks.findIndex((w) => w.week === weekNo);
  if (wi < 0) throw new DraftEditError(`no week ${weekNo}`);
  if (draft.weeks[wi].locked) throw new DraftEditError(`week ${weekNo} is yours — it stays as you wrote it`);
  const start = draft.weeks[wi].sessions;
  // A block move sent forward reaches other weeks: its Undo is a revert, like a content edit.
  const reaches = (op: DraftEditOp) => op.op === "block" && op.forward === true;
  const arrangeOnly = ops.every((op) => ARRANGE_OPS.has(op.op) && !reaches(op));
  // The week as the trainer saw it; Undo puts this back.
  const shownAt = new Work(start, labels, keepOrder).lists;
  let cur = start;
  const changes: string[] = [];
  let restoring = false;
  const multiWeek = draft.weeks.length > 1;
  const targets = forwardWeeks(draft.weeks, weekNo, null).filter((n) => !draft.weeks.find((w) => w.week === n)?.locked);
  const fx: Forward = {
    targets,
    weeks: new Map(targets.map((n) => [n, clone(shown.weeks.find((w) => w.week === n)!.sessions)])),
    phasing: draft.phasing,
    hit: new Set(),
  };
  // Where each exercise of `cur` sat in the input week ("day:slot", 0-based).
  let origin = start.map((s, d) => s.exercises.map((_, i) => `${d}:${i}`));
  for (const [n, op] of ops.entries()) {
    // After the first op `cur` is already in the trainer's order.
    const w = new Work(cur, labels, keepOrder || n > 0);
    let said: string[];
    if (op.op === "move") said = applyMove(w, op.refs, op.dir);
    else if (op.op === "superset") said = applySuperset(w, op.ref, op.with);
    else if (op.op === "leave") said = applyLeave(w, op.ref);
    else if (op.op === "moveTo") said = applyMoveTo(w, op.refs, op.day);
    else if (op.op === "group") said = applyGroup(w, op.refs);
    else if (op.op === "block" && reaches(op)) {
      const hitBefore = new Set(fx.hit);
      said = applyBlock(w, op.refs, op.to, fx);
      const reached = [...fx.hit].filter((x) => !hitBefore.has(x));
      said = said.map((c) => (reached.length ? `${c} (${weekRangeText([weekNo, ...reached])})` : multiWeek ? `${c} (W${weekNo})` : c));
    } else if (op.op === "block") said = applyBlock(w, op.refs, op.to);
    else if (op.op === "restore") {
      said = applyRestore(w, op.sessions).map((c) => `Undid: ${multiWeek ? `W${weekNo} ` : ""}${c}`);
      restoring = true;
    } else if (op.op === "revert") throw new DraftEditError("an undo is sent on its own");
    else {
      const forward = "forward" in op && op.forward === true;
      const hitBefore = new Set(fx.hit);
      said = applyContent(w, op, forward ? fx : null);
      const reached = [...fx.hit].filter((x) => !hitBefore.has(x));
      if (reached.length) said = said.map((c) => `${c} (${weekRangeText([weekNo, ...reached])})`);
      else if (multiWeek) said = said.map((c) => `${c} (W${weekNo})`);
    }
    // In a block of several weeks the change list says which week it edited.
    if (multiWeek && !restoring && ARRANGE_OPS.has(op.op) && !reaches(op)) said = said.map((c) => `${c} (W${weekNo})`);
    changes.push(...said);
    if (arrangeOnly) {
      const prev = origin;
      origin = w.lists.map((l) =>
        l.map((e) => {
          const [d, i] = e.__k.split(":").map(Number);
          return prev[d][i];
        })
      );
    }
    cur = w.result();
  }

  const out: AiProgramDraft = {
    ...clone(draft),
    weeks: shown.weeks.map((w, i) =>
      i === wi ? { ...clone(w), sessions: cur } : fx.hit.has(w.week) ? { ...clone(w), sessions: fx.weeks.get(w.week)! } : clone(w)
    ),
  };
  // A restore is exact; other ops count only what the trainer can see.
  const before = restoring ? start : shown.weeks[wi].sessions;
  const changed = canon(before) !== canon(cur) || [...fx.hit].some((n) => canon(shown.weeks.find((w) => w.week === n)!.sessions) !== canon(fx.weeks.get(n)));

  if (!arrangeOnly) {
    // Undo lists only the weeks the edit really changed, stamped as it left them.
    const after = canonicalDraft(out, labels, { keepOrder: true });
    const touched = shown.weeks.filter((w, i) => (i === wi || fx.hit.has(w.week)) && canon(w.sessions) !== canon(after.weeks[i].sessions));
    const weeks = touched.length ? touched.map((w) => clone(w)) : [clone(shown.weeks[wi])];
    return { draft: out, changes, changed, inverse: { op: "revert", weeks, expect: stampOf(out, weeks.map((w) => w.week)), undo: true } };
  }
  // Undo: every input exercise back to where it was shown, with its group and set count.
  const at = new Map<string, DraftRef>();
  origin.forEach((l, d) => l.forEach((k, i) => at.set(k, { day: d + 1, slot: i + 1 })));
  const inverse: DraftEditOp = {
    op: "restore",
    ...(multiWeek ? { week: weekNo } : {}),
    sessions: shownAt.map((l) =>
      l.map((e) => ({ from: at.get(e.__k)!, group: e.group ?? null, sets: e.prescribedSets.length, ...(e.block ? { block: e.block } : {}) }))
    ),
  };
  return { draft: out, changes, changed, inverse };
}

/** Would this op change what the trainer sees? (Menus disable the ones that would not.) */
export function canApplyDraftEdit(
  draft: AiProgramDraft,
  op: DraftEditOp,
  labels?: readonly RoleRank[],
  opts: DraftOrderOpts = {}
): boolean {
  try {
    return applyDraftEdit(draft, [op], labels, opts).changed;
  } catch (err) {
    if (err instanceof DraftEditError) return false;
    throw err;
  }
}

