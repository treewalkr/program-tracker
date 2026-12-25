import { blockAnchorDate, blockWeekOfLog, isSkippedCardio, logWeekIndex, sessionsByWeekday, type CardioLog, type SessionKind, type SignalProgram } from "@pt/shared";

/**
 * The log page's date ↔ session link. Week windows are the block's 7-day
 * buckets from its anchor — the same buckets block pulse uses — so "week 3"
 * here is week 3 everywhere else.
 */

export interface DateSession {
  id: string;
  /** ISO 1=Mon…7=Sun; null/absent = "Any day". */
  weekday?: number | null;
  order: number;
  kind: SessionKind;
  seq: number;
}

export interface DateProgram {
  id: string;
  activatedAt?: string | null;
  /** The day Week 1 starts, when set; else the legacy anchor. */
  startsOn?: string | null;
  createdAt: string;
  weeks: { week: number; sessions: DateSession[] }[];
}

export interface DateLog {
  programId: string;
  date: string;
  programSessionId?: string | null;
  /** Read only for its "not done" mark. */
  cardio?: Pick<CardioLog, "skipped"> | null;
}

/** Why a session was picked for a date — the page turns it into the reason line. */
export type PickWhy =
  /** Placed on the date's weekday, not logged yet. */
  | "scheduled"
  /** Nothing open that day: the most recent open session placed earlier in the week. */
  | "earlier"
  /** Nothing placed is open: the first open "Any day" session. */
  | "any-day"
  /** Placed on that weekday, but already logged. */
  | "logged"
  /** Placed on that weekday: a cardio noted as not done. */
  | "not-done"
  /** Nothing fits: the week's first session. */
  | "first"
  /** Opened from a link that named the session and date (the overview's training week). */
  | "linked";

export interface SessionPick {
  week: number;
  sessionId: string;
  why: PickWhy;
}

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY_MS;
const isoOfDay = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

/** ISO weekday (1=Mon…7=Sun) of a YYYY-MM-DD date. */
export const isoWeekday = (iso: string): number => ((new Date(`${iso.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

function anchorDay(program: DateProgram, logs: DateLog[]): number {
  const anchor = blockAnchorDate(
    { id: program.id, activatedAt: program.activatedAt, startsOn: program.startsOn ?? null, createdAt: program.createdAt, clientId: null, name: "", status: "", weeks: [] },
    logs.map((l) => ({ programId: l.programId, date: l.date, sets: [] }))
  );
  return dayNumber(anchor);
}

/** The week's sessions as the picker lists them: Mon→Sun, then "Any day". */
export function sessionsInPickerOrder<S extends DateSession>(sessions: readonly S[]): S[] {
  const by = sessionsByWeekday(sessions);
  return [1, 2, 3, 4, 5, 6, 7, 0].flatMap((d) => by.get(d) ?? []);
}

/** The program week a date falls in: before the anchor → the first week, past the end → the last. */
export function weekForDate(program: DateProgram, logs: DateLog[], date: string): number {
  const weeks = program.weeks.map((w) => w.week).sort((a, b) => a - b);
  if (weeks.length === 0) return 1;
  const n = Math.max(1, Math.floor((dayNumber(date) - anchorDay(program, logs)) / 7) + 1);
  return [...weeks].reverse().find((w) => w <= n) ?? weeks[0];
}

/** A placed session's calendar day inside its week window; null for "Any day". */
export function scheduledDate(program: DateProgram, logs: DateLog[], week: number, session: Pick<DateSession, "weekday">): string | null {
  if (!session.weekday) return null;
  const start = anchorDay(program, logs) + 7 * (week - 1);
  const offset = (session.weekday - isoWeekday(isoOfDay(start)) + 7) % 7;
  return isoOfDay(start + offset);
}

const isLogged = (logs: DateLog[], sessionId: string) => logs.some((l) => l.programSessionId === sessionId);

/**
 * What the session picker says about a session: the newest day it was done, or the newest day it
 * was noted as not done when it never was. Null = no log. Both leave the session dealt with
 * (`isLogged`): neither is offered as open.
 */
export function sessionMark(logs: DateLog[], programId: string, sessionId: string): { date: string; done: boolean } | null {
  const mine = logs.filter((l) => l.programId === programId && l.programSessionId === sessionId);
  const done = mine.filter((l) => !isSkippedCardio(l.cardio));
  const date = (done.length ? done : mine).map((l) => l.date.slice(0, 10)).sort().at(-1);
  return date ? { date, done: done.length > 0 } : null;
}

/**
 * The session a date most likely logs. In the week holding the date: an open
 * session placed that weekday, else the most recent open one placed earlier in the
 * week, else an open "Any day" one, else the (logged) one placed that weekday,
 * else the week's first. `held`: the trainer picked the session by hand or has entries in the
 * sheet, so no date moves it (null) — Monday's session done on Wednesday is dated Wednesday.
 */
export function sessionForDate(program: DateProgram, logs: DateLog[], date: string, held = false): SessionPick | null {
  if (held) return null;
  const week = weekForDate(program, logs, date);
  const sessions = sessionsInPickerOrder(program.weeks.find((w) => w.week === week)?.sessions ?? []);
  if (sessions.length === 0) return null;
  const day = isoWeekday(date);
  const open = sessions.filter((s) => !isLogged(logs, s.id));
  const placed = sessions.find((s) => s.weekday === day);
  const pick = (s: DateSession | undefined, why: PickWhy) => (s ? { week, sessionId: s.id, why } : null);
  return (
    pick(open.find((s) => s.weekday === day), "scheduled") ??
    pick(
      open.findLast((s) => {
        const d = scheduledDate(program, logs, week, s);
        return d != null && d < date.slice(0, 10);
      }),
      "earlier"
    ) ??
    pick(open.find((s) => !s.weekday), "any-day") ??
    pick(placed, placed && sessionMark(logs, program.id, placed.id)?.done === false ? "not-done" : "logged") ??
    pick(sessions[0], "first")
  );
}

/**
 * The date a session logs on: its scheduled day in its week window, capped at
 * today (a future date is always a mistake). "Any day" → null: keep the date.
 */
export function dateForSession(
  program: DateProgram,
  logs: DateLog[],
  week: number,
  sessionId: string,
  today: string
): { date: string; scheduled: string; capped: boolean } | null {
  const session = program.weeks.find((w) => w.week === week)?.sessions.find((s) => s.id === sessionId);
  const scheduled = session ? scheduledDate(program, logs, week, session) : null;
  if (!scheduled) return null;
  return scheduled > today ? { date: today, scheduled, capped: true } : { date: scheduled, scheduled, capped: false };
}

/** How far back the page-open default looks for a missed session. */
export const OPEN_LOOKBACK_DAYS = 7;

/**
 * What the page opens on: the most recent session scheduled in the last week
 * (today included) that isn't logged yet, on its scheduled day. With none,
 * whatever `sessionForDate` picks for today.
 */
export function openingPick(
  program: DateProgram,
  logs: DateLog[],
  today: string
): (SessionPick & { date: string }) | null {
  const floor = isoOfDay(dayNumber(today) - (OPEN_LOOKBACK_DAYS - 1));
  let best: (SessionPick & { date: string }) | null = null;
  for (const w of [...program.weeks].sort((a, b) => a.week - b.week)) {
    for (const s of sessionsInPickerOrder(w.sessions)) {
      const d = scheduledDate(program, logs, w.week, s);
      if (!d || d > today || d < floor || isLogged(logs, s.id)) continue;
      if (!best || d > best.date) best = { week: w.week, sessionId: s.id, why: "scheduled", date: d };
    }
  }
  if (best) return best;
  const pick = sessionForDate(program, logs, today);
  return pick ? { ...pick, date: today } : null;
}

/**
 * A session and date named by a link (`?session=&date=`). Null when either is
 * missing, the session isn't in the program, the date isn't YYYY-MM-DD, or the
 * date is after today — the caller falls back to `openingPick`.
 */
export function linkedPick(
  program: DateProgram,
  sessionId: string | null,
  date: string | null,
  today: string
): (SessionPick & { date: string }) | null {
  if (!sessionId || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return null;
  const week = program.weeks.find((w) => w.sessions.some((s) => s.id === sessionId))?.week;
  return week == null ? null : { week, sessionId, why: "linked", date };
}

export interface WeekMismatch {
  /** late: dated after its session's week (it counts for that week). early: dated before it
   *  (the training week counts it for the dated week, F08). after-end: dated after the block's last day. */
  kind: "late" | "early" | "after-end";
  /** The block week the date falls in (not clamped: after the end it is past the last week). */
  dateWeek: number;
  /** The session's week window. */
  start: string;
  end: string;
  /** The block's last day. */
  endsOn: string;
  /** A date inside the session's week to move to (its scheduled day, else the week's last day,
   *  capped at today); null when the week hasn't started. */
  dateIn: string | null;
  /** The week the log will count for (`blockWeekOfLog`): the session's week for a make-up,
   *  else the date's week — a repeat, or a make-up more than a week after the block's end. */
  countsFor: number;
  /** The session already has a log: saving another one (keep both) counts on its date. */
  repeat: boolean;
}

/**
 * A log dated outside its session's week, for the logger's warning; null when it fits, or the
 * date is before Week 1 (a backfill, not a mistake). `countsFor` is the pulse's own rule.
 */
export function weekMismatch(
  program: DateProgram,
  logs: DateLog[],
  week: number,
  sessionId: string,
  date: string,
  today: string
): WeekMismatch | null {
  const length = program.weeks.length;
  if (length === 0 || !date) return null;
  const anchor = anchorDay(program, logs);
  const days = dayNumber(date) - anchor;
  if (!Number.isFinite(days) || days < 0) return null;
  const dateWeek = Math.floor(days / 7) + 1;
  if (dateWeek === week) return null;
  const start = isoOfDay(anchor + 7 * (week - 1));
  const end = isoOfDay(anchor + 7 * week - 1);
  const endsOn = isoOfDay(anchor + 7 * length - 1);
  const session = program.weeks.find((w) => w.week === week)?.sessions.find((s) => s.id === sessionId);
  const inWeek = (session && scheduledDate(program, logs, week, session)) || end;
  const dateIn = start > today ? null : inWeek > today ? today : inWeek;
  const kind = dateWeek > length ? "after-end" : dateWeek > week ? "late" : "early";
  // The pulse's rule, with this log added after the ones already saved (a tie goes to those).
  const sp = { id: program.id, activatedAt: program.activatedAt, startsOn: program.startsOn ?? null, createdAt: program.createdAt, clientId: null, name: "", status: "", weeks: program.weeks } as unknown as SignalProgram;
  const mine = logs.filter((l) => l.programId === program.id).map((l) => ({ programId: l.programId, date: l.date, programSessionId: l.programSessionId ?? null, sets: [] }));
  const candidate = { programId: program.id, date, programSessionId: sessionId, sets: [] };
  const all = [...mine, candidate];
  const countsFor = blockWeekOfLog(sp, all, candidate, logWeekIndex(sp, all));
  const repeat = mine.some((l) => l.programSessionId === sessionId);
  return { kind, dateWeek, start, end, endsOn, dateIn, countsFor, repeat };
}
