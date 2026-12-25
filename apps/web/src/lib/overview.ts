import {
  trackingStartDate,
  blockPosition,
  blockAnchorDate,
  blockDayOfDate,
  blockWeekOfDate,
  blockWeekOfLog,
  cardioTargetEnded,
  cardioUnitLabel,
  cardioWeekStart,
  dayIntensityLevels,
  logWeekIndex,
  dayVolume,
  isSkippedCardio,
  sessionsByWeekday,
  timedSetTest,
  nowOfDate,
  portalCardio,
  type DayVolume,
  type SkipReason,
} from "@pt/shared";
import { SKIP_REASON_LABEL } from "./cardioForm";
import type { ClientDto, OverviewLogDto, ProgramDto } from "$lib/api/types";
import { fmtWeightRound } from "./units.svelte";

/**
 * A planned session's state on its date. `unlogged` is the grace period: a past
 * session not logged yet but within `GRACE_DAYS` of today (clients report late,
 * trainers log in batches); only older ones are `missed`. `skipped` is a cardio
 * session the client marked "not done": neutral, never counted as logged.
 */
export type SessionStatus = "logged" | "skipped" | "missed" | "unlogged" | "today" | "upcoming";
export type DayStatus = SessionStatus | "rest" | "before-start";

export interface StripSession {
  /** Program session id; null for a log no current-program session names. */
  id: string | null;
  name: string;
  status: SessionStatus;
  /** False for a log on a day that had nothing of its own planned. */
  planned: boolean;
  /** From the program session, or the log for an unplanned extra. */
  kind: "exercises" | "cardio";
  /** Set when a planned session was logged on another day of its week. */
  loggedOn?: string;
  /** Why a `skipped` session wasn't done. */
  skipReason?: SkipReason;
}

export interface StripDay {
  date: string;
  /** 1=Mon … 7=Sun */
  weekday: number;
  /** missed > unlogged > today > upcoming > logged; rest = nothing planned or logged;
   *  before-start = nothing logged before the block / client began (never missed). */
  status: DayStatus;
  sessions: StripSession[];
  /** What was logged on this date; null when nothing was. */
  volume: DayVolume | null;
  /** 0 = nothing logged, 1–4 = vs the client's usual day (see `dayIntensityLevels`). */
  level: 0 | 1 | 2 | 3 | 4;
  /** The session the logger opens on: the day's first planned session not logged yet. */
  openSessionId?: string;
  /** Partly done: something was logged, and a planned session is still missed or not logged.
   *  Drawing only — `status` keeps the worst state for counting and sorting. */
  partial: boolean;
}

/** missed → not logged yet → due today → on track → nothing this week. Missed and not-logged
 *  look back to `carriedFrom` (the previous block week; so Monday still sees last Fri–Sun); the rest read this week. */
export type ClientException = "missed" | "unlogged" | "today" | "on-track" | "none";

export interface ClientStrip {
  client: ClientDto;
  program: string | null;
  /** Calendar weeks oldest → current, seven days each. */
  weeks: StripDay[][];
  /** This week's sessions with no weekday ("any day") — they get no cell. */
  unscheduled: number;
  /** This week's cardio progress vs the client target — hidden when unset. `since` is the
   *  week's first day: the block week (`cardioWeekStart`), else this row's Monday. After the
   *  block has ended (`ended`) there is no target: only what was done (`cardioDoneLabel`), hidden
   *  when nothing was (the portal's rule, `portalCardio`). */
  cardio?: { done: number; target: number; unitLabel: string; since: string; sessions: number; minutes: number; ended?: true } | null;
  exception: ClientException;
  /** First day of the look-back (`carriedFromDate`): missed / not-logged days from here to
   *  yesterday count for the exception, the counter and "From last week". */
  carriedFrom: string;
  /** The block's last day, once it has passed: nothing is planned (or missed) after it. */
  ended?: string;
}

/** Local calendar date as YYYY-MM-DD. `toISOString()` is UTC and reads as
 *  yesterday before 07:00 in +07:00 — never use it for calendar days. */
export function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The seven local dates (Mon→Sun) of the week containing `now`. */
export function weekDatesOf(now: Date): string[] {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return localIso(d);
  });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Nov 2–8", or "Oct 27 – Nov 2" when the week crosses a month. */
export function weekRangeLabel(weekDates: string[]): string {
  const [a, b] = [weekDates[0], weekDates[6]];
  const ma = MONTHS[Number(a.slice(5, 7)) - 1];
  const mb = MONTHS[Number(b.slice(5, 7)) - 1];
  const da = Number(a.slice(8, 10));
  const db = Number(b.slice(8, 10));
  return ma === mb ? `${ma} ${da}–${db}` : `${ma} ${da} – ${mb} ${db}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** After the block has ended, the week's cardio as done, no target (the portal's wording):
 *  "1 session · 30 min". */
export const cardioDoneLabel = (c: { sessions: number; minutes: number }) => `${plural(c.sessions, "session")} · ${Math.round(c.minutes)} min`;

/** Days after its date a planned session stays `unlogged` before it reads as `missed`. */
export const GRACE_DAYS = 2;

/**
 * First day of the look-back for missed / not-logged days (the exception sort, the counter and
 * "From last week"): the first day of the member's previous block week (the same anchor as the
 * grid, pulse and portal), so a block week is shown whole until the next one ends. With no
 * program, or before Week 1, the previous Mon–Sun calendar week. The window runs to yesterday,
 * so the current block week's past days are always inside too.
 */
export function carriedFromDate(program: ProgramDto | null, logs: OverviewLogDto[], today: string): string {
  if (program) {
    const programLogs = logs.filter((l) => l.programId === program.id);
    const anchor = blockAnchorDate(program, programLogs).slice(0, 10);
    if (anchor <= today) return addDays(anchor, (blockWeekOfDate(program, programLogs, today) - 2) * 7);
  }
  return addDays(weekDatesOf(new Date(nowOfDate(today)))[0], -7);
}

/** Calendar date `days` away from an ISO date (local, DST-safe). */
export function addDays(iso: string, days: number): string {
  const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)) + days);
  return localIso(d);
}

/** `count` calendar weeks (Mon→Sun dates) ending with the week containing `now`, oldest first. */
export function stripWeeks(now: Date, count = 6): string[][] {
  const current = weekDatesOf(now);
  return Array.from({ length: count }, (_, i) => current.map((d) => addDays(d, -7 * (count - 1 - i))));
}

const STATUS_RANK: SessionStatus[] = ["missed", "unlogged", "today", "upcoming", "skipped", "logged"];

/**
 * One client's contributions strip: every day of `weeks`, its planned sessions
 * and what was logged, shaded by logged volume against the client's usual day.
 *
 * Each day plans the sessions of its own block week (`blockWeekOfDate`, the anchor the
 * logger, pulse and portal use), so blocks that don't start on a Monday read right. A
 * session counts as logged when a log in the same block week names its slot (kind +
 * session number; F08: the wrong week picked ahead still counts by date). A make-up — a
 * session's first log, dated after its week (`blockWeekOfLog`, #11) — ticks only the
 * session it names and shows on its own date as an extra named with its week. Logs
 * without a resolvable session satisfy their own date.
 * Nothing before the block anchor or the client's creation is ever missed —
 * those days show logs only (F07). Nothing is planned after the block's last
 * written week, so nothing there is missed either. Logs from other programs show as logged.
 * A past session not logged is `unlogged` for `GRACE_DAYS`, then `missed`.
 */
export function buildClientStrip(
  client: ClientDto,
  program: ProgramDto | null,
  logs: OverviewLogDto[],
  weeks: string[][],
  today: string
): ClientStrip {
  const graceFrom = addDays(today, -GRACE_DAYS);
  const strip: ClientStrip = {
    client,
    program: program?.name ?? null,
    weeks: [],
    unscheduled: 0,
    exception: "none",
    carriedFrom: carriedFromDate(program, logs, today),
  };

  const hasPlan = !!program?.weeks?.length;
  const programLogs = program ? logs.filter((l) => l.programId === program.id) : [];
  if (client.cardioTarget) {
    // "This week's cardio" is the block week (any program's cardio counts), like the portal and the pace signal.
    const since = cardioWeekStart(program, programLogs, today);
    const c = portalCardio(client.cardioTarget, logs, nowOfDate(today), since, cardioTargetEnded(program, programLogs, today));
    strip.cardio = c
      ? {
          done: c.done,
          target: c.target,
          unitLabel: cardioUnitLabel(client.cardioTarget.unit),
          since,
          sessions: c.sessions ?? 0,
          minutes: c.minutes ?? 0,
          ...(c.ended ? { ended: true as const } : {}),
        }
      : null;
  }
  // After the last written week's last day the block has ended: no planned sessions there.
  const pos = hasPlan && program ? blockPosition(program, programLogs, nowOfDate(today)) : null;
  const endsOn = pos?.endsOn ?? null;
  if (pos?.state === "ended" && endsOn) strip.ended = endsOn;
  // Days before tracking started (a Week 1 moved before activation) are never missed.
  const anchorDay = program ? trackingStartDate(program, programLogs).slice(0, 10) : null;
  const clientDay = client.createdAt ? localIso(new Date(client.createdAt)) : null;
  const startDay = anchorDay && clientDay && clientDay > anchorDay ? clientDay : anchorDay;

  const slot = (s: { kind?: string | null; seq: number }) => `${s.kind ?? "exercises"}:${s.seq}`;
  const allSessions = program?.weeks?.flatMap((w) => w.sessions) ?? [];
  const slotById = new Map(allSessions.map((s) => [s.id, slot(s)] as const));
  const nameById = new Map(allSessions.map((s) => [s.id, s.name] as const));
  const timed = program ? timedSetTest(program) : undefined;
  const logsByDate = new Map<string, OverviewLogDto[]>();
  for (const l of logs) {
    const d = l.date.slice(0, 10);
    logsByDate.set(d, [...(logsByDate.get(d) ?? []), l]);
  }
  const extraName = (l: OverviewLogDto) =>
    (l.programSessionId && nameById.get(l.programSessionId)) || (l.kind === "cardio" ? "Logged cardio" : "Logged session");
  // A late log counts for the session it names, wherever that session's week sits in the strip.
  const index = program ? logWeekIndex(program, programLogs) : null;
  const lateWeek = new Map<OverviewLogDto, number>();
  for (const l of programLogs) {
    const w = blockWeekOfLog(program!, programLogs, l, index!);
    if (w < blockWeekOfDate(program!, programLogs, l.date)) lateWeek.set(l, w);
  }
  /** session id → the date a late log was logged on (a real log, not a skip) */
  const lateLoggedOn = new Map<string, string>();
  /** session id → why it was skipped, when only late skips name it */
  const lateSkipped = new Map<string, SkipReason>();
  for (const l of [...lateWeek.keys()].sort((a, b) => a.date.localeCompare(b.date))) {
    const id = l.programSessionId!;
    if (isSkippedCardio(l.cardio)) {
      if (!lateSkipped.has(id)) lateSkipped.set(id, l.cardio!.skipped!.reason);
    } else if (!lateLoggedOn.has(id)) lateLoggedOn.set(id, l.date.slice(0, 10));
  }

  // Each day plans the sessions of its own block week (the same `blockWeekOfDate` as the pulse,
  // the logger and the portal), so a block that starts on a Thursday reads right on every row.
  // 0 = before Week 1, nothing planned; after the last written week, nothing either.
  const anchor = program ? blockAnchorDate(program, programLogs).slice(0, 10) : null;
  const weekOfDay = (d: string) => {
    if (!program || !anchor || d < anchor) return 0;
    return Math.floor(blockDayOfDate(program, programLogs, d) / 7) + 1;
  };
  // A log dated before Week 1 (a session done a day early) counts for Week 1, as in the pulse.
  const weekOfLogDay = (d: string) => Math.max(1, weekOfDay(d));
  const plannedByWeek = new Map<number, Map<number, NonNullable<ProgramDto["weeks"]>[number]["sessions"]>>();
  const plannedOf = (n: number) => {
    if (!hasPlan || !program || n < 1 || n > program.weeks.length) return null;
    if (!plannedByWeek.has(n)) plannedByWeek.set(n, sessionsByWeekday(program.weeks.find((w) => w.week === n)?.sessions ?? []));
    return plannedByWeek.get(n)!;
  };
  const todayWeek = weekOfDay(today);
  strip.unscheduled = strip.ended ? 0 : (plannedOf(todayWeek)?.get(0)?.length ?? 0);

  /** block week → slot → the date it was logged on in that week (a real log, not a skip; F08) */
  const slotLoggedOn = new Map<number, Map<string, string>>();
  /** block week → slot → why it was skipped, when that week has only skips for it */
  const slotSkipped = new Map<number, Map<string, SkipReason>>();
  for (const l of [...programLogs].sort((a, b) => a.date.localeCompare(b.date))) {
    const sl = l.programSessionId ? slotById.get(l.programSessionId) : undefined;
    if (!sl || lateWeek.has(l)) continue;
    const n = weekOfLogDay(l.date.slice(0, 10));
    if (isSkippedCardio(l.cardio)) {
      const m = slotSkipped.get(n) ?? new Map<string, SkipReason>();
      if (!m.has(sl)) m.set(sl, l.cardio!.skipped!.reason);
      slotSkipped.set(n, m);
    } else {
      const m = slotLoggedOn.get(n) ?? new Map<string, string>();
      if (!m.has(sl)) m.set(sl, l.date.slice(0, 10));
      slotLoggedOn.set(n, m);
    }
  }
  /** date → kinds of the logs that name no planned session; "unknown" satisfies any kind */
  const unresolvedKinds = new Map<string, Set<string>>();
  for (const l of programLogs) {
    if ((l.programSessionId && slotById.has(l.programSessionId)) || isSkippedCardio(l.cardio)) continue;
    const d = l.date.slice(0, 10);
    const k = l.cardio || l.kind === "cardio" ? "cardio" : l.kind === "exercises" ? "exercises" : "unknown";
    unresolvedKinds.set(d, (unresolvedKinds.get(d) ?? new Set()).add(k));
  }

  for (const dates of weeks) {
    strip.weeks.push(
      dates.map((date, i): StripDay => {
        const weekday = i + 1;
        const dayLogs = logsByDate.get(date) ?? [];
        const due = !startDay || date >= startDay;
        const sessions: StripSession[] = [];
        const plannedSlots = new Set<string>();
        const n = weekOfDay(date);
        // A make-up (lateLoggedOn) ticks only its own session, which is planned only in its own week.
        for (const s of plannedOf(n)?.get(weekday) ?? []) {
          const on = slotLoggedOn.get(n)?.get(slot(s)) ?? lateLoggedOn.get(s.id);
          const kinds = unresolvedKinds.get(date);
          const sKind = s.kind === "cardio" ? "cardio" : "exercises";
          const logged = on !== undefined || !!kinds?.has(sKind) || !!kinds?.has("unknown");
          const skipReason = logged ? undefined : (slotSkipped.get(n)?.get(slot(s)) ?? lateSkipped.get(s.id));
          if (!logged && !skipReason && !due) continue;
          plannedSlots.add(slot(s));
          const status: SessionStatus = logged
            ? "logged"
            : skipReason
              ? "skipped"
              : date === today
              ? "today"
              : date > today
                ? "upcoming"
                : date >= graceFrom
                  ? "unlogged"
                  : "missed";
          sessions.push({
            id: s.id,
            name: s.name,
            status,
            planned: true,
            kind: s.kind === "cardio" ? "cardio" : "exercises",
            ...(on && on !== date ? { loggedOn: on } : {}),
            ...(skipReason ? { skipReason } : {}),
          });
        }
        for (const l of dayLogs) {
          const late = lateWeek.get(l);
          // A late skip did nothing on this day: it shows on the session it names.
          if (late !== undefined && isSkippedCardio(l.cardio)) continue;
          const sl = l.programId === program?.id && l.programSessionId ? slotById.get(l.programSessionId) : undefined;
          // An unlinked log is absorbed only by a planned session of its kind (any, when its kind is unknown).
          const lKind = l.cardio || l.kind === "cardio" ? "cardio" : l.kind === "exercises" ? "exercises" : null;
          // A make-up never fills this day's slot, but never repeats a session already planned here either.
          const covers =
            l.programId === program?.id &&
            (late !== undefined
              ? sessions.some((x) => x.planned && x.id === l.programSessionId)
              : sl
                ? plannedSlots.has(sl)
                : sessions.some((x) => x.planned && (lKind === null || x.kind === lKind)));
          const skipped = isSkippedCardio(l.cardio);
          // A skip of a session planned another day this week shows on that day, not as an extra here.
          if (skipped && sl && slotSkipped.get(weekOfLogDay(date))?.has(sl)) continue;
          if (!covers)
            sessions.push({
              id: (sl && l.programSessionId) || null,
              name: late === undefined ? extraName(l) : `${extraName(l)} (W${late})`,
              status: skipped ? "skipped" : "logged",
              planned: false,
              kind: l.kind === "cardio" ? "cardio" : "exercises",
              ...(skipped ? { skipReason: l.cardio!.skipped!.reason } : {}),
            });
        }
        const worst = STATUS_RANK.find((st) => sessions.some((s) => s.status === st));
        const status: DayStatus = worst ?? (due ? "rest" : "before-start");
        const open = sessions.find((s) => s.planned && s.status !== "logged" && s.status !== "skipped");
        return {
          date,
          weekday,
          status,
          sessions,
          partial: isPartial(sessions),
          // A skip did nothing: it adds no volume (and alone, no "1 session").
          volume: date <= today ? dayVolume(dayLogs.filter((l) => !isSkippedCardio(l.cardio)), timed) : null,
          level: 0,
          ...(open?.id ? { openSessionId: open.id } : {}),
        };
      })
    );
  }

  const days = strip.weeks.flat();
  const levels = dayIntensityLevels(days.map((d) => d.volume));
  days.forEach((d, i) => {
    d.level = (d.status === "logged" || d.partial) && levels[i] === 0 ? 1 : levels[i];
  });

  const now = strip.weeks[strip.weeks.length - 1];
  const recent = recentDays(strip, today);
  strip.exception = recent.some((d) => d.status === "missed")
    ? "missed"
    : recent.some((d) => d.status === "unlogged")
      ? "unlogged"
      : now.some((d) => d.status === "today")
        ? "today"
        : now.some((d) => d.sessions.some((s) => s.planned)) || strip.unscheduled > 0
          ? "on-track"
          : "none";
  return strip;
}

/** ≥1 session logged and ≥1 planned session missed, not logged yet or skipped. */
export function isPartial(sessions: StripSession[]): boolean {
  return (
    sessions.some((s) => s.status === "logged") &&
    sessions.some((s) => s.planned && (s.status === "missed" || s.status === "unlogged" || s.status === "skipped"))
  );
}

/** The look-back window: `carriedFrom` up to yesterday, oldest first. */
function recentDays(strip: ClientStrip, today: string): StripDay[] {
  return strip.weeks.flat().filter((d) => d.date >= strip.carriedFrom && d.date < today);
}

const EXCEPTION_RANK: Record<ClientException, number> = { missed: 0, unlogged: 1, today: 2, "on-track": 3, none: 4 };

/** Exceptions first: missed → not logged → due today → on track → nothing this week; roster order within each. */
export function exceptionOrder(strips: ClientStrip[]): ClientStrip[] {
  return [...strips].sort((a, b) => EXCEPTION_RANK[a.exception] - EXCEPTION_RANK[b.exception]);
}

/** Fold on-track clients into one line only past this many active rows… */
export const FOLD_MIN_ROWS = 8;
/** …and only when at least this many of them are on track (a fold of one or two saves nothing). */
export const FOLD_MIN_ON_TRACK = 3;

/** Whether the grid folds its on-track rows: more than `FOLD_MIN_ROWS` active clients (idle ones
 *  excluded — they already share a line) and at least `FOLD_MIN_ON_TRACK` on track. */
export function foldsOnTrack(strips: ClientStrip[]): boolean {
  const active = strips.filter((s) => s.exception !== "none");
  const onTrack = active.filter((s) => s.exception === "on-track").length;
  return active.length > FOLD_MIN_ROWS && onTrack >= FOLD_MIN_ON_TRACK;
}

/** This week's planned sessions across clients. */
export function weekTally(strips: ClientStrip[]): {
  logged: number;
  planned: number;
  dueToday: number;
  unlogged: number;
  missed: number;
} {
  const t = { logged: 0, planned: 0, dueToday: 0, unlogged: 0, missed: 0 };
  for (const s of strips) {
    for (const d of s.weeks[s.weeks.length - 1] ?? []) {
      for (const x of d.sessions) {
        if (!x.planned) continue;
        t.planned += 1;
        if (x.status === "logged") t.logged += 1;
        else if (x.status === "today") t.dueToday += 1;
        else if (x.status === "unlogged") t.unlogged += 1;
        else if (x.status === "missed") t.missed += 1;
      }
    }
  }
  return t;
}

/**
 * Client-days (cells) by state — what the grid draws, one per day: this week's
 * cells, plus `carried` missed / not-logged days before this week's row that fall in
 * the look-back window (the previous block week; they show in the history weeks).
 */
export function weekDayTally(
  strips: ClientStrip[],
  today: string
): { missed: number; unlogged: number; today: number; planned: number; carried: { missed: number; unlogged: number } } {
  const t = { missed: 0, unlogged: 0, today: 0, planned: 0, carried: { missed: 0, unlogged: 0 } };
  for (const s of strips) {
    const thisWeek = s.weeks[s.weeks.length - 1] ?? [];
    for (const d of thisWeek) {
      if (d.sessions.some((x) => x.planned)) t.planned += 1;
      if (d.status === "missed") t.missed += 1;
      else if (d.status === "unlogged") t.unlogged += 1;
      else if (d.status === "today") t.today += 1;
    }
    for (const d of recentDays(s, today)) {
      if (d.date >= (thisWeek[0]?.date ?? "")) continue;
      if (d.status === "missed") t.carried.missed += 1;
      else if (d.status === "unlogged") t.carried.unlogged += 1;
    }
  }
  return t;
}

/** One Label in the Training week counter; no tone = the neutral Counter. */
export interface CounterPart {
  text: string;
  tone?: "bad" | "warn";
}

/**
 * The Training week counter: client-days that need the trainer, counted like
 * the cells, as separate Labels — "2 missed" (red) · "3 to log" (amber) ·
 * "2 from last week" (red if any carried day is missed, else amber) ·
 * "1 due today" (neutral); zero parts omitted, "all on track" (neutral) when
 * nothing needs the trainer. Undefined when nothing is planned or carried.
 */
export function weekCounter(strips: ClientStrip[], today: string): CounterPart[] | undefined {
  const t = weekDayTally(strips, today);
  const carried = t.carried.missed + t.carried.unlogged;
  const parts: CounterPart[] = [];
  if (t.missed) parts.push({ text: `${t.missed} missed`, tone: "bad" });
  if (t.unlogged) parts.push({ text: `${t.unlogged} to log`, tone: "warn" });
  if (carried) parts.push({ text: `${carried} from last week`, tone: t.carried.missed ? "bad" : "warn" });
  if (t.today) parts.push({ text: `${t.today} due today` });
  if (parts.length) return parts;
  return t.planned ? [{ text: "all on track" }] : undefined;
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** "Mon, Oct 26" (`long` → "Monday, Oct 26"). */
export function dayDateLabel(iso: string, long = false): string {
  const wd = (new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))).getDay() + 6) % 7;
  const name = long ? WEEKDAYS[wd] : WEEKDAYS[wd].slice(0, 3);
  return `${name}, ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
}

/** "4,250 kg", "12 sets", "40 min", "1 session". */
export function volumeLabel(v: DayVolume): string {
  const n = Math.round(v.amount).toLocaleString("en-US");
  if (v.basis === "tonnage") return fmtWeightRound(v.amount);
  if (v.basis === "minutes") return `${n} min`;
  return plural(Math.round(v.amount), v.basis === "sets" ? "set" : "session");
}

export const LEVEL_WORDS = ["", "light day", "below usual", "usual day", "big day"] as const;

export const SESSION_WORDS: Record<SessionStatus, string> = {
  logged: "logged",
  skipped: "not done",
  missed: "missed",
  unlogged: "not logged",
  today: "due today",
  upcoming: "upcoming",
};

/** A session's state words: "logged Tue, Nov 3", "not done · No time", "missed". */
export function sessionState(s: StripSession): string {
  if (s.loggedOn) return `logged ${dayDateLabel(s.loggedOn)}`;
  if (s.status === "skipped" && s.skipReason) return `not done · ${SKIP_REASON_LABEL[s.skipReason]}`;
  return SESSION_WORDS[s.status];
}

/** The session's line in a label or popover: "Upper — logged Tue, Nov 3". */
export function sessionLine(s: StripSession): string {
  return `${s.name} ${sessionState(s)}`;
}

/** Full-sentence accessible name for one day square or cell. */
export function daySentence(clientName: string, d: StripDay): string {
  const head = `${clientName}, ${dayDateLabel(d.date, true)}`;
  if (d.sessions.length === 0) return `${head}: nothing planned.`;
  const vol = d.volume ? ` — ${volumeLabel(d.volume)}, ${LEVEL_WORDS[d.level]}` : "";
  return `${head}: ${d.sessions.map(sessionLine).join("; ")}${vol}.`;
}

/** Why a client has no sessions this week, as a short label: their status when not active, else no program / nothing planned. */
export function idleReason(s: ClientStrip): string {
  if (s.client.status && s.client.status !== "active") return s.client.status;
  if (s.ended) return "block ended";
  return s.program ? "nothing planned" : "no program";
}

/** One client's days before this week's row still open inside the look-back, oldest first. */
export interface CarriedClient {
  strip: ClientStrip;
  days: StripDay[];
}

/** The previous block week's missed / not-logged days (the look-back, `carriedFrom`) not
 *  already in this week's row, one entry per client (in strip order) — the board's
 *  "From last week" line. Shown until the current block week ends. */
export function carriedOver(strips: ClientStrip[], today: string): CarriedClient[] {
  return strips.flatMap((strip) => {
    const rowStart = strip.weeks[strip.weeks.length - 1]?.[0]?.date ?? today;
    const days = recentDays(strip, today).filter((d) => (d.status === "missed" || d.status === "unlogged") && d.date < rowStart);
    return days.length ? [{ strip, days }] : [];
  });
}

/** "34 not logged · 4 missed · 14 members" — zero parts left out. */
export function carriedSummary(carried: CarriedClient[]): string {
  const days = carried.flatMap((c) => c.days);
  const unlogged = days.filter((d) => d.status === "unlogged").length;
  const missed = days.filter((d) => d.status === "missed").length;
  return [unlogged ? `${unlogged} not logged` : "", missed ? `${missed} missed` : "", plural(carried.length, "member")]
    .filter(Boolean)
    .join(" · ");
}
