import { localDateOf, mainWork, movementPrep, PortalWeek, PortalWeekDto, sessionDateIn, skipsWholeSession, type PortalExercise, type PortalLogEntry, type PortalSession, type PortalSet } from "@pt/shared";
import { cardioFormOf as planForm, cardioFormOfLog, cardioLogOf, readCardioForm, type CardioForm, type CardioFormError } from "$lib/cardioForm";
import { EMPTY_READINESS, parseFlags, readinessInput, parseReadiness, sessionFlags, type ExerciseFlags, type ReadinessForm } from "$lib/logFlags";
import { asPrescribed, cellNumber, isBlank, LOG_KG_MAX, repsMax, setSkipReason, skipExercise, toLoggedSet, withExtraSet, type Prescription, type SheetField, type SheetRow } from "$lib/logSheet";
import type { PortalLogInput } from "$lib/api/portalTypes";
import { uuid } from "$lib/uuid";
import { asSent, draftLoad, savedLoad, startLoad, type LoadMode } from "$lib/loadMode";

export { setLoad, startLoad, type LoadMode } from "$lib/loadMode";

/**
 * The portal's log form, pure: a session becomes set rows prefilled with what
 * was prescribed (so "did it as planned" is one tap on Save), cardio becomes
 * its form, and a draft survives a reload on this phone. A set saved untouched
 * goes out marked `asPlanned`, and RPE is never prefilled: the coach only sees
 * effort the client reported. Movement prep is a checklist, never rows: the
 * one-tap save writes main sets only.
 */

export interface PortalRow extends SheetRow {
  /** The exercise's name, for superset rounds that mix two lifts on one card. */
  name: string;
  /** What was prescribed for this set; null = an extra set. */
  rx: Prescription | null;
  timed: boolean;
  /** Bodyweight or with load (ignored on a timed set). Older drafts lack it: `parsePortalDraft` fills it in. */
  load: LoadMode;
  /** The member switched this set's mode by hand: a switch on an earlier set no longer carries to it. */
  loadPicked?: boolean;
  /** The kg and reps the row opened with; a row still on them (and no RPE) saves as planned. */
  planned?: { weight: string; reps: string };
}

/** One prescribed set as the logger reads it — the API already resolved %1RM to kg. */
export function prescriptionOfPortal(ps: PortalSet): Prescription {
  const rpe = ps.amrap ? (ps.stopRpe ?? ps.targetRpe) : (ps.targetRpe ?? (ps.targetRir != null ? 10 - ps.targetRir : undefined));
  return {
    reps: ps.reps,
    repsMin: ps.repsMin ?? null,
    amrap: ps.amrap,
    durationSeconds: ps.durationSeconds ?? null,
    targetWeightKg: ps.targetWeightKg,
    targetRpe: rpe ?? null,
  };
}

const cell = (v: number | null) => (v == null ? "" : v);

/** Rows for a exercise session's main work, in prescribed order, prefilled as prescribed (prep is a checklist). */
export function rowsOfSession(session: PortalSession): PortalRow[] {
  return mainWork(session.exercises).flatMap((e) =>
    e.prescribedSets.map((ps) => {
      const rx = prescriptionOfPortal(ps);
      const bodyweight = e.bodyweight ?? false;
      // no target kg: the client's own last load on this lift, like the trainer's sheet
      const last = ps.lastWeightKg != null ? { date: "", weightKg: ps.lastWeightKg, reps: 0, rpe: null } : null;
      const load = ps.durationSeconds != null ? "kg" : startLoad(e, ps);
      const plan = asPrescribed(rx, { bodyweight: bodyweight || load === "bw", swapped: false, last });
      const weight = cell(plan.weight);
      const reps = cell(plan.reps);
      return {
        key: `${e.id}:${ps.setNumber}`,
        exerciseId: e.exerciseId,
        slotExerciseId: e.exerciseId,
        programExerciseId: e.id,
        setNumber: ps.setNumber,
        type: ps.type,
        prescribedReps: plan.reps,
        weight,
        reps,
        // effort is the client's to report: the target RPE shows beside the cell, never in it
        rpe: "",
        name: e.exerciseName,
        rx,
        timed: ps.durationSeconds != null,
        load,
        planned: { weight: String(weight), reps: String(reps) },
        ...(e.group ? { group: e.group } : {}),
      };
    }),
  );
}

/**
 * An extra set after the exercise's last one: empty, nothing prescribed. Its key is its own
 * for good: removing an extra renumbers the ones after it, so a key made from the set number repeats.
 * A set it follows may be marked missed; the added one never is.
 */
export function extraRow(like: PortalRow, setNumber: number, key = `${like.programExerciseId}:x${uuid()}`): PortalRow {
  return { ...like, key, setNumber, type: "working", prescribedReps: null, weight: "", reps: "", rpe: "", rx: null, extra: true, copied: undefined, loadPicked: undefined, planned: undefined, skipped: undefined, exerciseSkip: undefined };
}

/** The cardio form for a session: the plan's modality, time and distance (never the RPE). */
export function cardioFormOf(c: PortalSession["cardio"]): CardioForm {
  return planForm(c);
}

/** A saved set on a slot the coach has given another exercise since: the one it was done with, no target of the new one. */
const rowAsLogged = (r: PortalRow, s: PortalLogEntry["sets"][number], name: string | undefined): PortalRow => ({
  ...r,
  key: `${r.programExerciseId}:${s.extra ? "x" : ""}${s.setNumber}`,
  exerciseId: s.exerciseId,
  setNumber: s.setNumber,
  type: s.type,
  prescribedReps: null,
  name: name ?? r.name,
  rx: null,
  timed: s.timed ?? false,
  load: "kg",
  ...(s.extra ? { extra: true } : {}),
});

/** A row for a slot the session no longer has: nothing prescribed, the exercise's own name when the entry sent it. */
const emptyRow = (programExerciseId: string, exerciseId: string): PortalRow => ({
  key: `${programExerciseId}:1`, programExerciseId, exerciseId, slotExerciseId: exerciseId, setNumber: 1, type: "working", prescribedReps: null, weight: "", reps: "", rpe: "", name: "Exercise", rx: null, timed: false, load: "kg",
});

/** A set not logged of an exercise the slot no longer holds: blank, nothing of the new one's plan in it. */
const notDone = (r: PortalRow, exerciseId: string, name: string | undefined): PortalRow => ({
  ...r, exerciseId, name: name ?? r.name, prescribedReps: null, rx: null, weight: "", reps: "", timed: false, load: "kg", planned: undefined, skipped: true,
});

/** The set was done with an exercise the coach has swapped out since. The portal has no swap of its own. */
export const swappedOut = (r: Pick<PortalRow, "exerciseId" | "slotExerciseId">): boolean => r.exerciseId !== r.slotExerciseId;

/**
 * Undo skip on a slot that only held a skip for an exercise the coach has swapped out since: doing it
 * now means the new one, so the slot opens as the plan has it. With sets logged or a pain kept under the
 * old exercise, or the slot gone from the session, the rows stay.
 */
export function openSwappedSlot(session: PortalSession, rows: PortalRow[], programExerciseId: string, flags: ExerciseFlags): PortalRow[] {
  const slot = rows.filter((r) => r.programExerciseId === programExerciseId);
  if (flags[programExerciseId] || !slot.every((r) => swappedOut(r) && !r.exerciseSkip && isBlank(r.weight) && isBlank(r.reps))) return rows;
  const plan = rowsOfSession(session).filter((r) => r.programExerciseId === programExerciseId);
  if (slot.length === 0 || plan.length === 0) return rows;
  return rows.flatMap((r) => (r.programExerciseId !== programExerciseId ? [r] : r === slot[0] ? plan : []));
}

/**
 * Rows for the client's own saved log: each prescribed set shows what was saved
 * (a set left out reopens as missed), sets added on the day come back as extras.
 * A set saved as planned stays planned until it's edited. When the coach has put another
 * exercise in a slot since, its sets stay under the one they were done with (`swappedSince`), and so do
 * a skip or pain given for an exercise with no sets; when the coach has taken the exercise out, it
 * comes last, under its own name.
 */
export function rowsOfEntry(session: PortalSession, entry: PortalLogEntry): PortalRow[] {
  const saved = new Map(entry.sets.map((s) => [`${s.programExerciseId}:${s.setNumber}`, s]));
  const used = new Set<string>();
  const out: PortalRow[] = [];
  const fill = (r: PortalRow, s: PortalLogEntry["sets"][number]): PortalRow => {
    const weight = s.weightKg ?? "";
    // no kg on a set with reps was done at bodyweight
    // seconds stay seconds when the coach has changed the slot to reps since (and the other way round)
    const timed = s.timed ?? r.timed;
    const load: LoadMode = timed ? r.load : savedLoad(s.weightKg);
    return { ...r, timed, weight, reps: s.reps, rpe: s.rpe ?? "", load, planned: s.asPlanned ? { weight: String(weight), reps: String(s.reps) } : undefined };
  };
  const slots = new Map(session.exercises.map((e) => [e.id, e]));
  /** slot → the exercise this log is about there: the one its sets were done with, else the one a skip or pain was given for */
  const logged = new Map([...(entry.flags ?? []), ...entry.sets].flatMap((x) => (x.programExerciseId ? [[x.programExerciseId, x.exerciseId] as const] : [])));
  const nameOf = (exerciseId: string) => entry.exerciseNames?.[exerciseId];
  const setsOf = (pe: string) => entry.sets.filter((s) => s.programExerciseId === pe);
  const base = rowsOfSession(session);
  for (const [i, r] of base.entries()) {
    const did = logged.get(r.programExerciseId) ?? r.exerciseId;
    if (did !== r.exerciseId) {
      const sets = setsOf(r.programExerciseId);
      // no sets, only a skip or pain: the slot's rows stand for the exercise it was given for
      if (sets.length === 0) out.push(notDone(r, did, nameOf(did)));
      // the whole slot as it was logged, where its first set stood
      else if (base[i - 1]?.programExerciseId !== r.programExerciseId) out.push(...sets.map((s) => fill(rowAsLogged(r, s, nameOf(s.exerciseId)), s)));
      continue;
    }
    const key = `${r.programExerciseId}:${r.setNumber}`;
    const s = saved.get(key);
    if (s) used.add(key);
    out.push(s ? fill(r, s) : { ...r, skipped: true, planned: undefined });
    // after an exercise's last prescribed set: what the client added on the day
    if (base[i + 1]?.programExerciseId !== r.programExerciseId) {
      for (const x of entry.sets) {
        const k = `${x.programExerciseId}:${x.setNumber}`;
        if (x.programExerciseId !== r.programExerciseId || used.has(k)) continue;
        used.add(k);
        // a saved extra's key comes from its number, so reopening the log gives the same rows
        out.push(fill(extraRow(r, x.setNumber, `${r.programExerciseId}:x${x.setNumber}`), x));
      }
    }
  }
  for (const [pe, did] of logged) {
    if (slots.has(pe)) continue;
    const row = emptyRow(pe, did);
    const sets = setsOf(pe);
    out.push(...(sets.length ? sets.map((s) => fill(rowAsLogged(row, s, nameOf(s.exerciseId)), s)) : [notDone(row, did, nameOf(did))]));
  }
  return out;
}

export interface PortalLogForm {
  rows: PortalRow[];
  cardio: CardioForm;
  readiness: ReadinessForm;
  notes: string;
  date: string;
  /** "Something hurt" per exercise (programExerciseId → flag), the trainer sheet's vocabulary. */
  flags: ExerciseFlags;
  /** When the client first changed anything (ISO), for the session's duration. */
  startedAt?: string | null;
  /** Movement-prep items ticked (program-exercise ids). */
  prepDone?: string[];
}

/** The session's prep items ticked in `done`, in session order (stale ids dropped). */
export function prepTicked(session: Pick<PortalSession, "exercises">, done: readonly string[] | undefined): string[] {
  const on = new Set(done ?? []);
  return movementPrep(session.exercises).map((e) => e.id).filter((id) => on.has(id));
}

/**
 * "Save · 12 sets · prep 3/4" parts: main sets the save writes, prep ticked of all. Null prep = the session has none.
 * `skipped`: every exercise is skipped whole, so the save notes the session as not done.
 */
export function saveSummary(session: PortalSession, f: Pick<PortalLogForm, "rows" | "prepDone">): { sets: number; skipped: boolean; prep: { done: number; total: number } | null } {
  const total = movementPrep(session.exercises).length;
  const sets = session.kind === "cardio" ? 0 : f.rows.map(asSent).filter(toLog).length;
  return {
    sets,
    skipped: sets === 0 && skipsWholeSession(session, sessionFlags(f.rows, {})),
    prep: total > 0 && session.kind !== "cardio" ? { done: prepTicked(session, f.prepDone).length, total } : null,
  };
}

/** Under this, the form was filled in after the session, not during it. */
const LIVE_MIN = 5;
const LIVE_MAX = 300;

/** Minutes from the first entry to Save — only for a session logged live today. */
export function durationOf(f: Pick<PortalLogForm, "startedAt" | "date">, now: number): number | null {
  if (!f.startedAt || f.date !== localDateOf(now)) return null;
  const min = Math.round((now - Date.parse(f.startedAt)) / 60_000);
  return Number.isFinite(min) && min >= LIVE_MIN && min <= LIVE_MAX ? min : null;
}

export type BuildResult =
  /** `skipped`: the log says the session wasn't done (a skipped cardio, or every exercise skipped). */
  | { input: PortalLogInput; sets: number; skipped: boolean }
  | { error: "nothing" | "activity" | Exclude<CardioFormError, "modality"> }
  /** Sets with a cell still to fill, or a number out of range: which, how many, and the first one's slot (to page to it). */
  | { error: "kg" | "reps" | "range"; sets: number; programExerciseId: string };

/**
 * A set this log means to hold: every prescribed one not marked missed, and an added one with
 * anything in it (an added set left blank just isn't sent). 0 is an answer, a blank isn't.
 */
const toLog = (r: PortalRow): boolean => !r.skipped && (!r.extra || !isBlank(r.weight) || !isBlank(r.reps) || !isBlank(r.rpe));

/** One cell that stops the save: `missing` still blank, `range` a number no log takes, `whole` a part of a rep. */
export interface CellIssue {
  kind: "missing" | "range" | "whole";
  key: string;
  programExerciseId: string;
  field: SheetField;
  /** The set counts seconds, not reps. */
  timed: boolean;
}

/** What stops the log from being saved, in the order the sets are on the page: the server's own limits, caught before sending. */
export function cellIssues(session: PortalSession, rows: readonly PortalRow[]): CellIssue[] {
  const noKg = new Set(setsMissingKg(session, rows).map((r) => r.key));
  const holds = timedSlots(session);
  return rows.map(asSent).filter(toLog).flatMap((r) => {
    const at = { key: r.key, programExerciseId: r.programExerciseId, timed: r.timed ?? holds.has(r.programExerciseId) };
    const out: CellIssue[] = [];
    const kg = cellNumber(r.weight);
    if (noKg.has(r.key)) out.push({ ...at, field: "weight", kind: "missing" });
    else if (kg !== undefined && !(kg >= 0 && kg <= LOG_KG_MAX)) out.push({ ...at, field: "weight", kind: "range" });
    const reps = cellNumber(r.reps);
    if (reps === undefined) out.push({ ...at, field: "reps", kind: "missing" });
    else if (!(reps >= 0 && reps <= repsMax(at))) out.push({ ...at, field: "reps", kind: "range" });
    else if (!Number.isInteger(reps)) out.push({ ...at, field: "reps", kind: "whole" });
    const rpe = cellNumber(r.rpe);
    if (rpe !== undefined && !(rpe >= 1 && rpe <= 10)) out.push({ ...at, field: "rpe", kind: "range" });
    return out;
  });
}

/** Slots whose every set is prescribed in seconds, for rows of an older draft that don't say `timed`. */
const timedSlots = (session: PortalSession) =>
  new Set(session.exercises.filter((e) => e.prescribedSets.length > 0 && e.prescribedSets.every((s) => s.durationSeconds != null)).map((e) => e.id));

/**
 * Sets to log left in kg mode with no kg. Exempt: BW sets (no load is their answer), and
 * timed holds (prescribed in seconds, so the page shows no kg cell), read from the session
 * as well as the rows, so a draft saved by an older version (no `timed` on its rows) still
 * checks right. 0 kg is an answer, not a blank.
 */
export function setsMissingKg(session: PortalSession, rows: readonly PortalRow[]): PortalRow[] {
  const timed = timedSlots(session);
  return rows.filter(toLog).filter((r) => r.load !== "bw" && !(r.timed ?? timed.has(r.programExerciseId)) && isBlank(r.weight));
}

/** The save payload, or why there's nothing to save yet. */
export function buildPortalLog(session: PortalSession, f: PortalLogForm, replace: boolean, now = Date.now()): BuildResult {
  // a correction isn't the session: its own few minutes never replace how long the session took
  const durationMin = replace ? null : durationOf(f, now);
  const base = {
    programSessionId: session.id,
    date: f.date,
    ...(durationMin != null ? { durationMin } : {}),
    ...readinessInput(f.readiness),
    notes: f.notes.trim() || undefined,
    ...(replace ? { onDuplicate: "replace" as const } : {}),
  };
  if (session.kind === "cardio") {
    const built = cardioLogOf(f.cardio);
    if ("error" in built) return { error: built.error === "modality" ? "activity" : built.error };
    return {
      input: {
        ...base,
        kind: "cardio",
        cardio: built.cardio,
        sets: [],
      },
      sets: 0,
      skipped: built.cardio.skipped != null,
    };
  }
  const saved = f.rows.map(asSent).filter(toLog);
  // pain and whole-exercise skips: the same flags the trainer's sheet sends, so the pain signal fires
  const flags = sessionFlags(f.rows, f.flags ?? {});
  const skipped = saved.length === 0 && skipsWholeSession(session, flags);
  if (saved.length === 0 && !skipped) return { error: "nothing" };
  const [first, ...more] = cellIssues(session, f.rows);
  if (first) {
    const error = first.kind !== "missing" ? "range" : first.field === "weight" ? "kg" : "reps";
    return { error, sets: 1 + more.filter((i) => i.field === first.field && i.kind === first.kind).length, programExerciseId: first.programExerciseId };
  }
  const prepDone = prepTicked(session, f.prepDone);
  return {
    input: { ...base, kind: "exercises", sets: saved.map(portalSet), ...(flags.length ? { flags } : {}), ...(prepDone.length ? { prepDone } : {}) },
    sets: saved.length,
    skipped,
  };
}

/** Untouched since the page opened it: still on the prefilled kg and reps, no RPE given. */
export const savedAsPlanned = (r: PortalRow): boolean =>
  r.planned != null && String(r.weight) === r.planned.weight && String(r.reps) === r.planned.reps && isBlank(r.rpe);

function portalSet(r: PortalRow) {
  const set = toLoggedSet(r);
  return savedAsPlanned(r) ? { ...set, asPlanned: true } : set;
}

/** The form the page opens with: the client's own saved log when there is one, else the plan. */
/**
 * The date a new log opens on: the planned day when it has already passed this
 * week (a Tuesday run logged on Thursday was done Tuesday, most likely), else today.
 * For a week that has ended, a session with no planned day opens on the week's last day.
 */
export function defaultLogDate(session: Pick<PortalSession, "weekday">, weekStart: string | null, today: string, weekEnd: string | null = null): string {
  // a week that has ended (last week's catch-up) never opens past its last day
  const latest = weekEnd && weekEnd < today ? weekEnd : today;
  if (!weekStart || !session.weekday) return latest;
  const planned = sessionDateIn(weekStart, session.weekday);
  return planned < latest ? planned : latest;
}

/** The form a session opens with on `today`, in its week. */
export const openedForm = (session: PortalSession, week: Pick<PortalWeek, "startDate" | "endDate"> | null, today: string): PortalLogForm =>
  formOfSession(session, defaultLogDate(session, week?.startDate ?? null, today, week?.endDate ?? null));

/** The day turned while the form was open: an untouched one moves to the new day's date, one with entries keeps its own. */
export const dateOnNewDay = (session: PortalSession, week: Pick<PortalWeek, "startDate" | "endDate"> | null, form: PortalLogForm, was: string, today: string): string =>
  sameForm(form, openedForm(session, week, was)) ? openedForm(session, week, today).date : form.date;

/** The date field's new value: an emptied field (the picker's Clear) keeps the last date, on screen and in the save. */
export const pickedDate = (picked: string, last: string): string => picked || last;

export function formOfSession(session: PortalSession, today: string): PortalLogForm {
  const entry = session.log?.loggedBy === "client" ? session.log.entry : undefined;
  if (!entry) return { rows: rowsOfSession(session), cardio: cardioFormOf(session.cardio), readiness: { ...EMPTY_READINESS }, notes: "", date: today, flags: {}, prepDone: [] };
  let rows = session.kind === "cardio" ? rowsOfSession(session) : rowsOfEntry(session, entry);
  const flags: ExerciseFlags = {};
  for (const fl of entry.flags ?? []) {
    const pe = fl.programExerciseId;
    if (!pe) continue;
    if (fl.kind === "skipped") rows = setSkipReason(skipExercise(rows, pe), pe, fl.reason ?? null);
    else flags[pe] = { kind: fl.kind, note: fl.note ?? "" };
  }
  return {
    rows,
    flags,
    cardio: entry.cardio ? cardioFormOfLog(entry.cardio, session.cardio) : cardioFormOf(session.cardio),
    readiness: parseReadiness({ energy: entry.perceivedEnergy, readiness: entry.readiness }),
    notes: entry.notes ?? "",
    date: session.log?.date ?? today,
    // an older log with sets on a slot that's prep now reopens as that item ticked
    prepDone: prepTicked(session, [...(entry.prepDone ?? []), ...entry.sets.flatMap((s) => (s.programExerciseId ? [s.programExerciseId] : []))]),
  };
}

// ---------------------------------------------------------------------------
// Draft: this phone keeps the half-filled form until it's saved
// ---------------------------------------------------------------------------

/** A draft is the member's own: kept under their id, so another member on this phone never opens it. */
export const portalDraftKey = (clientId: string, sessionId: string) => `pt:portal-log-draft:${clientId}:${sessionId}`;

/** An older build kept drafts by session alone. */
const legacyDraftKey = (sessionId: string) => `pt:portal-log-draft:${sessionId}`;

/**
 * This member's stored draft for a session. An older build's draft (by session alone) moves
 * to the member's key: a program session is one member's, and the page only opens sessions
 * from that member's own week, so it can only be theirs.
 */
export function readPortalDraft(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">, clientId: string, sessionId: string): string | null {
  try {
    const key = portalDraftKey(clientId, sessionId);
    const own = storage.getItem(key);
    const old = storage.getItem(legacyDraftKey(sessionId));
    if (old == null) return own;
    if (own == null) storage.setItem(key, old);
    storage.removeItem(legacyDraftKey(sessionId));
    return own ?? old;
  } catch {
    return null;
  }
}

export function portalDraftJson(f: PortalLogForm): string {
  return JSON.stringify({ ...f, savedAt: new Date().toISOString() });
}

/** A stored draft's form, without when it was written: the same form twice is no change. */
function draftBody(json: string | null): string | null {
  if (json == null) return null;
  try {
    const { savedAt: _at, ...form } = JSON.parse(json) as Record<string, unknown>;
    return JSON.stringify(form);
  } catch {
    return json;
  }
}

/**
 * Compare-and-set for a tab's draft write: `next` is the draft now (null: nothing worth
 * keeping), `stored` what storage holds, `last` what this tab last wrote or found there.
 * The same form as last time → skip. Storage changed since → another tab (or a frozen
 * tab's stale copy is this one): conflict, never overwrite. Else write.
 */
export function draftWrite(next: string | null, stored: string | null, last: string | null): "skip" | "conflict" | "write" {
  if (draftBody(next) === draftBody(last)) return "skip";
  return stored === last ? "write" : "conflict";
}

/**
 * A stored draft over the session as it is now. Junk → null. When the coach changed the
 * session since (a set or exercise added or removed, a target changed), what still
 * matches by row key is kept on the fresh rows, extras on exercises still there come
 * back, notes, readiness and flags stay, and `merged` says the session moved under it.
 */
export function parsePortalDraft(raw: string | null, fresh: PortalRow[], freshCardio?: CardioForm): (PortalLogForm & { merged: boolean }) | null {
  if (!raw) return null;
  let d: Partial<PortalLogForm> & { readiness?: unknown };
  try {
    d = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!d || !Array.isArray(d.rows) || typeof d.notes !== "string" || typeof d.date !== "string" || !d.cardio) return null;
  const stored = ownKeys(d.rows.filter((row): row is PortalRow => !!row && typeof row.key === "string")).map((row) => draftLoad(row, fresh));
  const { rows, merged, swapped } = mergeDraftRows(stored, fresh);
  const r = (d.readiness ?? {}) as Record<string, unknown>;
  const peIds = new Set(fresh.map((x) => x.programExerciseId));
  const flags = Object.fromEntries(Object.entries(parseFlags(d.flags)).filter(([pe]) => (fresh.length === 0 || peIds.has(pe)) && !swapped.has(pe)));
  return {
    flags,
    startedAt: typeof d.startedAt === "string" && !Number.isNaN(Date.parse(d.startedAt)) ? d.startedAt : null,
    rows,
    // an older build's minutes/zone strings read as the current form
    cardio: readCardioForm(d.cardio, freshCardio),
    notes: d.notes,
    date: d.date,
    readiness: parseReadiness({ energy: r.energy, readiness: r }),
    prepDone: Array.isArray(d.prepDone) ? d.prepDone.filter((x): x is string => typeof x === "string") : [],
    merged,
  };
}

/** An older build could give two added sets one key, which the page can't draw: the later one gets its own. */
function ownKeys(rows: PortalRow[]): PortalRow[] {
  const seen = new Set<string>();
  return rows.map((r) => {
    const key = seen.has(r.key) ? `${r.programExerciseId}:x${uuid()}` : r.key;
    seen.add(key);
    return key === r.key ? r : { ...r, key };
  });
}

/**
 * What a set's prescription looks like to the member: changed here means the coach edited it.
 * Never the prefill (`planned`): with no target it's the member's own last load, which moves with
 * their other logs.
 */
const rxSig = (r: PortalRow) => JSON.stringify([r.name, r.type, r.prescribedReps, r.rx, r.timed ?? false, r.group ?? null]);

/** One stored row's entries on the fresh row: a set left as planned takes the coach's new target. */
function overlay(fresh: PortalRow, was: PortalRow): PortalRow {
  // the coach swapped the exercise in this slot (same program-exercise id): a new slot, nothing carries
  if (swappedIn(fresh, was)) return fresh;
  if (rxSig(fresh) === rxSig(was)) return was;
  const kept = { exerciseId: was.exerciseId, rpe: was.rpe, skipped: was.skipped, exerciseSkip: was.exerciseSkip, loadPicked: was.loadPicked, load: was.loadPicked ? was.load : fresh.load };
  const asPlanned = !!was.planned && String(was.weight) === was.planned.weight && String(was.reps) === was.planned.reps;
  if (asPlanned) return { ...fresh, ...kept };
  return { ...fresh, ...kept, load: was.load, weight: was.weight, reps: was.reps, copied: was.copied, planned: undefined };
}

/**
 * The coach put another exercise in this row's slot. The portal has no swap of its own, so
 * any difference is the coach's (a saved log's sets keep their exercise on both sides).
 */
const swappedIn = (fresh: PortalRow, was: PortalRow) => !!was.exerciseId && fresh.exerciseId !== was.exerciseId;

/**
 * Stored rows over fresh ones by key; extras on exercises still there follow their exercise. Only the
 * prescribed sets are compared: extras are the member's own (the ones a saved log reopens with too).
 * `swapped`: program-exercise ids whose exercise the coach changed (their skips, extras and flags go).
 */
export function mergeDraftRows(stored: PortalRow[], opened: PortalRow[]): { rows: PortalRow[]; merged: boolean; swapped: Set<string> } {
  const fresh = opened.filter((r) => !r.extra);
  const byKey = new Map(stored.filter((r) => !r.extra).map((r) => [r.key, r]));
  const base = stored.filter((r) => !r.extra);
  const sameShape = base.length === fresh.length && fresh.every((r) => byKey.has(r.key));
  const changed = !sameShape || fresh.some((r) => rxSig(r) !== rxSig(byKey.get(r.key)!));
  if (!changed) return { rows: stored, merged: false, swapped: new Set() };
  const swapped = new Set(fresh.filter((f) => byKey.has(f.key) && swappedIn(f, byKey.get(f.key)!)).map((f) => f.programExerciseId));
  // a whole-exercise skip covers the coach's new sets on that exercise too
  const skipOf = new Map(base.filter((r) => r.exerciseSkip && !swapped.has(r.programExerciseId)).map((r) => [r.programExerciseId, r.exerciseSkip]));
  let rows = fresh.map((f) => {
    const was = byKey.get(f.key);
    const row = was ? overlay(f, was) : f;
    const skip = skipOf.get(f.programExerciseId);
    return skip && !row.exerciseSkip ? { ...row, exerciseSkip: skip } : row;
  });
  const peIds = new Set(opened.map((r) => r.programExerciseId));
  for (const x of stored.filter((r) => r.extra && peIds.has(r.programExerciseId) && !swapped.has(r.programExerciseId))) {
    rows = withExtraSet(rows, x.programExerciseId, (n) => ({ ...x, key: `${x.programExerciseId}:x${n}`, setNumber: n }));
  }
  return { rows, merged: true, swapped };
}

// ---------------------------------------------------------------------------
// Pristine vs touched: what the client actually changed
// ---------------------------------------------------------------------------

const rowSig = (r: PortalRow) => [r.key, r.timed ? "" : r.load, String(r.weight), String(r.reps), String(r.rpe), r.skipped ? "missed" : "", r.exerciseSkip ? `skip:${r.exerciseSkip.reason ?? ""}` : ""];

/** True when the form is exactly what the page opened with — nothing to keep as a draft. */
export function sameForm(a: PortalLogForm, b: PortalLogForm): boolean {
  const sig = (f: PortalLogForm) => {
    const flags = Object.entries(f.flags ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, v.kind, v.note.trim()]);
    return JSON.stringify([f.rows.map(rowSig), f.cardio, f.readiness, f.notes.trim(), f.date, flags, [...(f.prepDone ?? [])].sort()]);
  };
  return sig(a) === sig(b);
}

/** Exercises (by programExerciseId) whose sets differ from the prefill, or got an extra set. */
export function touchedExercises(pristine: readonly PortalRow[], rows: readonly PortalRow[]): Set<string> {
  const before = new Map(pristine.map((r) => [r.key, rowSig(r).join("|")]));
  const out = new Set<string>();
  for (const r of rows) if (before.get(r.key) !== rowSig(r).join("|")) out.add(r.programExerciseId);
  return out;
}

// ---------------------------------------------------------------------------
// Offline: the week last opened on this phone, so a dropped connection mid-workout
// can still open the session and finish the form (the save waits for a connection)
// ---------------------------------------------------------------------------

export const PORTAL_WEEK_CACHE_KEY = "pt:portal-week";

/** The copies are the member's: kept with their id, opened only for them. */
export const portalWeekCacheJson = (w: PortalWeek, clientId: string): string => JSON.stringify({ clientId, data: w });

/** The whole week page as last loaded on this phone, so the home page opens offline too. */
export const PORTAL_WEEK_DTO_CACHE_KEY = "pt:portal-week-dto";

export const portalWeekDtoCacheJson = (d: PortalWeekDto, clientId: string): string => JSON.stringify({ clientId, data: d });

/** A stored copy's data, when it was kept for this member; another member's (or an older build's, kept without one) → undefined. */
function copyOf(raw: string | null, clientId: string): unknown {
  if (!raw) return undefined;
  try {
    const c = JSON.parse(raw) as { clientId?: unknown; data?: unknown } | null;
    return c && typeof c === "object" && c.clientId === clientId ? c.data : undefined;
  } catch {
    return undefined;
  }
}

/** This member's cached week page whose loggable week is still on; anything else → null. */
export function cachedWeekDto(raw: string | null, today: string, clientId: string): PortalWeekDto | null {
  const parsed = copyOf(raw, clientId);
  if (parsed === undefined) return null;
  const d = PortalWeekDto.safeParse(parsed);
  if (!d.success) return null;
  const on = d.data.weeks.find((w) => w.loggable);
  return on && on.endDate >= today ? d.data : null;
}

/** This member's cached week and one of its sessions, while that week is still on; anything else → null. */
export function cachedSession(raw: string | null, sessionId: string, today: string, clientId: string): { week: PortalWeek; session: PortalSession } | null {
  const parsed = copyOf(raw, clientId);
  if (parsed === undefined) return null;
  const w = PortalWeek.safeParse(parsed);
  if (!w.success || !w.data.loggable || w.data.endDate < today) return null;
  const session = w.data.sessions.find((s) => s.id === sessionId);
  return session ? { week: w.data, session } : null;
}

/**
 * One of last week's open sessions from this member's cached week page, while this week is still on
 * (last week's list rides in the page copy, not the current-week copy); anything else → null.
 */
export function cachedLastWeekSession(raw: string | null, sessionId: string, today: string, clientId: string): { week: PortalWeek; session: PortalSession } | null {
  const last = cachedWeekDto(raw, today, clientId)?.lastWeek;
  const session = last?.loggable ? last.sessions.find((s) => s.id === sessionId) : undefined;
  return last && session ? { week: last, session } : null;
}
