import { describe, expect, test } from "bun:test";
import { blockWeekOfLog } from "@pt/shared";
import type { ClientDto, OverviewLogDto, ProgramDto, SessionLogDto } from "$lib/api/types";
import {
  buildClientStrip,
  carriedOver,
  carriedSummary,
  dayDateLabel,
  daySentence,
  volumeLabel,
  exceptionOrder,
  FOLD_MIN_ROWS,
  foldsOnTrack,
  GRACE_DAYS,
  carriedFromDate,
  idleReason,
  localIso,
  plural,
  stripWeeks,
  weekDatesOf,
  weekRangeLabel,
  weekCounter,
  weekDayTally,
  weekTally,
  type ClientStrip,
} from "./overview";

const client = { id: "c1", name: "Ada", status: "active", sessionsPerWeek: 3, cardioTarget: null } as unknown as ClientDto;
const session = (id: string, weekday: number | null, seq: number, kind: "exercises" | "cardio" = "exercises") => ({
  id, name: `Session ${seq}`, seq, weekday, order: 0, kind, exercises: [], cardio: null,
});
// Eight written weeks of the same sessions: the cases below run inside the block (after its
// last written week nothing is planned).
const program = (sessions: ReturnType<typeof session>[]) =>
  ({ id: "p1", name: "Base", weeks: [1, 2, 3, 4, 5, 6, 7, 8].map((week) => ({ week, sessions })), activatedAt: "2026-10-26T08:00:00.000Z", createdAt: "2026-10-01T00:00:00.000Z", phasing: null }) as unknown as ProgramDto;
const set = (weightKg: number | null, reps: number) => ({ exerciseId: "squat", setNumber: 1, type: "working", weightKg, reps });
const log = (date: string, programSessionId: string | null, sets = [set(100, 5)], programId = "p1", kind = "exercises") =>
  ({ id: `${date}-${programSessionId}`, clientId: "c1", programId, programSessionId, date, kind, sets }) as unknown as SessionLogDto;

// Mon 2 – Sun 8 Nov 2026; "today" is Wed 4.
const week = weekDatesOf(new Date(2026, 10, 4, 1, 30));
const weeks = stripWeeks(new Date(2026, 10, 4, 1, 30));
const current = (s: ClientStrip) => s.weeks[s.weeks.length - 1];
const day = (s: ClientStrip, iso: string) => s.weeks.flat().find((d) => d.date === iso)!;

test("week dates are local calendar days even right after midnight", () => {
  expect(week).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"]);
  expect(localIso(new Date(2026, 10, 4, 0, 5))).toBe("2026-11-04");
});

test("range label carries the month and handles a month boundary", () => {
  expect(weekRangeLabel(week)).toBe("Nov 2–8");
  expect(weekRangeLabel(weekDatesOf(new Date(2026, 10, 1)))).toBe("Oct 26 – Nov 1");
});

test("plural", () => {
  expect(plural(1, "client")).toBe("1 client");
  expect(plural(3, "signal")).toBe("3 signals");
});

test("the strip covers six calendar weeks, oldest first, ending with this week", () => {
  expect(weeks).toHaveLength(6);
  expect(weeks[0][0]).toBe("2026-09-28");
  expect(weeks[5]).toEqual(week);
});

test("a session logged on another day of the week still counts as done", () => {
  const s = buildClientStrip(client, program([session("a", 1, 1), session("b", 3, 2), session("c", 5, 3)]), [log("2026-11-03", "a")], weeks, "2026-11-04");
  expect([0, 2, 4].map((i) => current(s)[i].status)).toEqual(["logged", "today", "upcoming"]);
  expect(current(s)[0].sessions[0]).toMatchObject({ name: "Session 1", status: "logged", loggedOn: "2026-11-03" });
});

test("an unlinked log only counts for a planned session of its own kind", () => {
  const p = program([session("a", 2, 1), session("c", 2, 2, "cardio")]);
  const run = { ...log("2026-11-03", null), kind: "cardio", sets: [], cardio: { modality: "Run", durationMin: 30 } } as unknown as SessionLogDto;
  const cardioOnly = buildClientStrip(client, p, [run], weeks, "2026-11-05");
  expect(current(cardioOnly)[1].sessions.map((x) => [x.kind, x.status])).toEqual([["exercises", "unlogged"], ["cardio", "logged"]]);
  const liftOnly = buildClientStrip(client, p, [log("2026-11-03", null)], weeks, "2026-11-05");
  expect(current(liftOnly)[1].sessions.map((x) => [x.kind, x.status])).toEqual([["exercises", "logged"], ["cardio", "unlogged"]]);
  const unknown = { ...log("2026-11-03", null), kind: undefined } as unknown as SessionLogDto;
  const both = buildClientStrip(client, p, [unknown], weeks, "2026-11-05");
  expect(current(both)[1].sessions.map((x) => x.status)).toEqual(["logged", "logged"]);
});

test("an unlinked log of the other kind still shows on a day it doesn't cover", () => {
  const p = program([session("a", 2, 1)]);
  const run = { ...log("2026-11-03", null), kind: "cardio", sets: [], cardio: { modality: "Run", durationMin: 30 } } as unknown as SessionLogDto;
  const day = current(buildClientStrip(client, p, [run], weeks, "2026-11-05"))[1];
  expect(day.sessions.map((x) => [x.kind, x.status, x.planned])).toEqual([["exercises", "unlogged", true], ["cardio", "logged", false]]);
  expect(day.partial).toBe(true);
});

test("a past day not logged is missed after the grace period; a log without a session id matches by date", () => {
  const s = buildClientStrip(client, program([session("a", 1, 1), session("b", 2, 2)]), [log("2026-11-03", null)], weeks, "2026-11-05");
  expect(current(s)[0].status).toBe("missed");
  expect(current(s)[1].status).toBe("logged");
});

test("any-day sessions get no cell but are counted", () => {
  const s = buildClientStrip(client, program([session("a", null, 1), session("b", null, 2)]), [], weeks, "2026-11-04");
  expect(current(s).every((d) => d.status === "rest")).toBe(true);
  expect(s.unscheduled).toBe(2);
  expect(s.program).toBe("Base");
  expect(s.exception).toBe("on-track");
});

// A 3-week program (or `count` weeks): same three slots each week, ids differ per week.
const multiWeek = (activatedAt: string, count = 3) =>
  ({
    id: "p1",
    name: "Base",
    weeks: Array.from({ length: count }, (_, i) => i + 1).map((w) => ({
      week: w,
      sessions: [session(`w${w}a`, 1, 1), session(`w${w}b`, 3, 2), session(`w${w}c`, 5, 3)],
    })),
    activatedAt,
    createdAt: "2026-10-01T00:00:00.000Z",
    phasing: null,
  }) as unknown as ProgramDto;

test("a log picked against another program week's session counts by its calendar date (F08)", () => {
  const s = buildClientStrip(client, multiWeek("2026-11-02T08:00:00.000Z"), [log("2026-11-02", "w3a"), log("2026-11-04", "w3b")], weeks, "2026-11-05");
  expect([0, 2, 4].map((i) => current(s)[i].status)).toEqual(["logged", "logged", "upcoming"]);
});

test("days before the block started are never missed (F07)", () => {
  const s = buildClientStrip(client, multiWeek("2026-11-04T08:00:00.000Z"), [], weeks, "2026-11-08");
  expect(current(s)[0].status).toBe("before-start");
  expect(current(s)[0].sessions).toEqual([]);
  expect(current(s)[2].status).toBe("missed");
});

test("a Week 1 session done before Week 1 starts counts for Week 1, as in the pulse", () => {
  // Activated on Fri 30 Oct with Week 1 set to start on Mon 2 Nov; Monday's session done on Sun 1 Nov.
  const p = { ...multiWeek("2026-10-30T03:00:00.000Z"), startsOn: "2026-11-02" } as ProgramDto;
  const early = log("2026-11-01", "w1a");
  const s = buildClientStrip(client, p, [early], weeks, "2026-11-05");
  expect(blockWeekOfLog(p, [early], early)).toBe(1);
  expect(day(s, "2026-11-02").sessions).toEqual([{ id: "w1a", name: "Session 1", status: "logged", planned: true, kind: "exercises", loggedOn: "2026-11-01" }]);
  // the day itself shows what was done, and the week before Week 1 still plans nothing
  expect(day(s, "2026-11-01").sessions).toEqual([{ id: "w1a", name: "Session 1", status: "logged", planned: false, kind: "exercises" }]);
  expect(day(s, "2026-10-30").sessions).toEqual([]);
});

test("a cardio noted not done before Week 1 starts shows on its planned day only", () => {
  const p = { ...program([session("run", 1, 1, "cardio")]), activatedAt: "2026-10-30T03:00:00.000Z", startsOn: "2026-11-02" } as ProgramDto;
  const skip = { ...log("2026-11-01", "run", [], "p1", "cardio"), cardio: { modality: "Run", skipped: { reason: "time" } } } as OverviewLogDto;
  const s = buildClientStrip(client, p, [skip], weeks, "2026-11-05");
  expect(day(s, "2026-11-02").sessions).toMatchObject([{ id: "run", status: "skipped", skipReasons: ["time"] }]);
  expect(day(s, "2026-11-01").sessions).toEqual([]);
});

test("days before the client was created are never missed, but backfilled logs still show", () => {
  const newClient = { ...client, createdAt: "2026-11-04T03:00:00.000Z" } as ClientDto;
  const p = multiWeek("2026-10-26T08:00:00.000Z");
  expect(current(buildClientStrip(newClient, p, [], weeks, "2026-11-05"))[0].status).toBe("before-start");
  expect(current(buildClientStrip(newClient, p, [log("2026-11-02", null)], weeks, "2026-11-05"))[0].status).toBe("logged");
});

test("a cell opens the first session on the day not logged yet", () => {
  const p = program([session("a", 1, 1), session("b", 1, 2), session("c", 3, 3)]);
  const s = buildClientStrip(client, p, [log("2026-11-02", "a")], weeks, "2026-11-04");
  expect(current(s)[0].openSessionId).toBe("b");
  expect(current(s)[0].status).toBe("unlogged");
  expect(current(s)[2].openSessionId).toBe("c");
});

test("history weeks mark missed sessions after the block started", () => {
  // Activated Mon 26 Oct (block week 1 = that calendar week); Monday of it was skipped.
  const s = buildClientStrip(client, multiWeek("2026-10-26T08:00:00.000Z"), [log("2026-10-28", "w1b")], weeks, "2026-11-04");
  expect(day(s, "2026-10-26").status).toBe("missed");
  expect(day(s, "2026-10-26").sessions[0].id).toBe("w1a");
  expect(day(s, "2026-10-28").status).toBe("logged");
});

test("weeks before the current program are logged-only: old-program logs show, nothing is missed", () => {
  const s = buildClientStrip(client, multiWeek("2026-10-26T08:00:00.000Z"), [log("2026-10-12", "old-1", [set(80, 5)], "p0")], weeks, "2026-11-04");
  expect(day(s, "2026-10-12").status).toBe("logged");
  expect(day(s, "2026-10-12").sessions).toEqual([{ id: null, name: "Logged session", status: "logged", planned: false, kind: "exercises" }]);
  expect(day(s, "2026-10-14").status).toBe("before-start");
  expect(s.weeks.flat().some((d) => d.date < "2026-10-26" && d.status === "missed")).toBe(false);
});

test("logged days are shaded 1–4 against the client's usual day", () => {
  const logs = [
    log("2026-10-05", null, [set(100, 5)]),
    log("2026-10-12", null, [set(100, 5)]),
    log("2026-10-19", null, [set(100, 5)]),
    log("2026-10-26", null, [set(100, 5)]),
    log("2026-11-02", null, [set(100, 20)]),
    log("2026-10-07", null, [set(20, 5)]),
  ];
  const s = buildClientStrip(client, null, logs, weeks, "2026-11-04");
  expect(day(s, "2026-10-05")).toMatchObject({ level: 3, volume: { basis: "tonnage", amount: 500 } });
  expect(day(s, "2026-11-02").level).toBe(4);
  expect(day(s, "2026-10-07").level).toBe(1);
  expect(day(s, "2026-10-06")).toMatchObject({ status: "rest", level: 0, volume: null });
});

test("a timed hold swapped for another exercise adds no tonnage: its reps are seconds", () => {
  const hold = { ...session("a", 1, 1), exercises: [{ id: "pe-hold", exerciseId: "plank", prescribedSets: [{ durationSeconds: 60 }] }] };
  const done = log("2026-11-02", "a", [set(100, 5), { ...set(40, 60), exerciseId: "suitcase", programExerciseId: "pe-hold" } as never]);
  const s = buildClientStrip(client, program([hold]), [done], weeks, "2026-11-04");
  expect(day(s, "2026-11-02").volume).toEqual({ basis: "tonnage", amount: 500 });
});

test("a planned day done on another day still reads as logged (level ≥ 1)", () => {
  const s = buildClientStrip(client, program([session("a", 1, 1)]), [log("2026-11-03", "a")], weeks, "2026-11-04");
  expect(current(s)[0]).toMatchObject({ status: "logged", volume: null });
  expect(current(s)[0].level).toBeGreaterThanOrEqual(1);
});

test("an unplanned log on a rest day is listed as an extra session", () => {
  const p = program([session("a", 1, 1)]);
  const s = buildClientStrip(client, p, [log("2026-11-03", "a")], weeks, "2026-11-04");
  expect(current(s)[1].sessions).toEqual([{ id: "a", name: "Session 1", status: "logged", planned: false, kind: "exercises" }]);
});

test("sessions carry their kind — from the program session, or the log for an extra", () => {
  const p = program([session("a", 1, 1), session("z", 1, 2, "cardio")]);
  const s = buildClientStrip(client, p, [log("2026-11-03", null, [], "p1", "cardio")], weeks, "2026-11-04");
  expect(current(s)[0].sessions.map((x) => x.kind)).toEqual(["exercises", "cardio"]);
  expect(current(s)[1].sessions[0]).toMatchObject({ name: "Logged cardio", kind: "cardio", planned: false });
});

describe("grace period", () => {
  // Every weekday planned; today is Thu 5.
  const daily = program([1, 2, 3, 4, 5, 6, 7].map((wd) => session(`d${wd}`, wd, wd)));
  test("today and the two days before are not missed yet; the third day back is", () => {
    expect(GRACE_DAYS).toBe(2);
    const s = buildClientStrip(client, daily, [], weeks, "2026-11-05");
    expect(current(s).slice(0, 5).map((d) => d.status)).toEqual(["missed", "unlogged", "unlogged", "today", "upcoming"]);
    expect(current(s)[1].sessions[0].status).toBe("unlogged");
    expect(s.exception).toBe("missed");
  });
  test("crosses the week boundary into history squares", () => {
    const multi = multiWeek("2026-10-19T08:00:00.000Z");
    // Today Mon 9: Sat 7 / Sun 8 would be within grace, Fri 6 is 3 days back.
    const later = stripWeeks(new Date(2026, 10, 9, 9));
    const p = { ...multi, weeks: multi.weeks.map((w) => ({ ...w, sessions: [5, 6, 7].map((wd) => session(`w${w.week}-${wd}`, wd, wd)) })) } as ProgramDto;
    const s = buildClientStrip(client, p, [], later, "2026-11-09");
    expect(day(s, "2026-11-06").status).toBe("missed");
    expect(day(s, "2026-11-07").status).toBe("unlogged");
    expect(day(s, "2026-11-08").status).toBe("unlogged");
    // Nothing this week is behind, but last Fri carries over (see "Monday carry-over").
    expect(s.exception).toBe("missed");
  });
  test("a log clears it", () => {
    const s = buildClientStrip(client, daily, [log("2026-11-03", "d2")], weeks, "2026-11-05");
    expect(current(s)[1].status).toBe("logged");
    expect(current(s)[2].status).toBe("unlogged");
    // Last block week's Wed 28 Oct logged: it would carry over as missed (the previous block week counts).
    expect(buildClientStrip(client, program([session("b", 3, 1)]), [log("2026-10-28", "b")], weeks, "2026-11-05").exception).toBe("unlogged");
    expect(buildClientStrip(client, program([session("b", 3, 1)]), [log("2026-10-28", "b"), log("2026-11-04", "b")], weeks, "2026-11-05").exception).toBe("on-track");
  });
});

/** A program that started this week (Mon 2 Nov): last week has nothing to carry over. */
const thisWeekOnly = (sessions: ReturnType<typeof session>[]) => ({ ...program(sessions), activatedAt: "2026-11-02T08:00:00.000Z" }) as ProgramDto;

test("exception per client: missed → unlogged → today → on track → none", () => {
  const p = thisWeekOnly([session("a", 1, 1), session("b", 3, 2), session("c", 5, 3)]);
  expect(buildClientStrip(client, p, [], weeks, "2026-11-05").exception).toBe("missed");
  expect(buildClientStrip(client, p, [], weeks, "2026-11-04").exception).toBe("unlogged");
  expect(buildClientStrip(client, p, [log("2026-11-02", "a")], weeks, "2026-11-04").exception).toBe("today");
  expect(buildClientStrip(client, p, [log("2026-11-02", "a"), log("2026-11-04", "b")], weeks, "2026-11-04").exception).toBe("on-track");
  expect(buildClientStrip(client, null, [], weeks, "2026-11-04").exception).toBe("none");
});

test("exception order sorts missed first and keeps roster order within a group", () => {
  const strip = (id: string, exception: ClientStrip["exception"]) => ({ client: { id }, exception }) as unknown as ClientStrip;
  const sorted = exceptionOrder([strip("a", "none"), strip("b", "on-track"), strip("c", "missed"), strip("d", "today"), strip("e", "missed"), strip("f", "unlogged")]);
  expect(sorted.map((s) => s.client.id)).toEqual(["c", "e", "f", "d", "b", "a"]);
});

test("week tally counts this week's planned sessions only", () => {
  const p = program([session("a", 1, 1), session("b", 3, 2), session("c", 5, 3)]);
  const s = buildClientStrip(client, p, [log("2026-11-03", null)], weeks, "2026-11-04");
  expect(weekTally([s])).toEqual({ logged: 0, planned: 3, dueToday: 1, unlogged: 1, missed: 0 });
});

test("the counter counts client-days (cells), not sessions, one toned Label per part", () => {
  // Mon holds two sessions — one cell. Today Thu 5: Mon missed, Wed to log, Thu due.
  const p = thisWeekOnly([session("a", 1, 1), session("a2", 1, 2, "cardio"), session("b", 3, 3), session("c", 4, 4), session("d", 6, 5)]);
  const s = buildClientStrip(client, p, [], weeks, "2026-11-05");
  expect(weekTally([s]).missed).toBe(2);
  expect(weekDayTally([s], "2026-11-05")).toEqual({ missed: 1, unlogged: 1, today: 1, planned: 4, carried: { missed: 0, unlogged: 0 } });
  expect(weekCounter([s, s], "2026-11-05")).toEqual([{ text: "2 missed", tone: "bad" }, { text: "2 to log", tone: "warn" }, { text: "2 due today" }]);
  expect(weekCounter([buildClientStrip(client, p, [], weeks, "2026-11-03")], "2026-11-03")).toEqual([{ text: "1 to log", tone: "warn" }]);
  expect(weekCounter([buildClientStrip(client, p, [], weeks, "2026-11-02")], "2026-11-02")).toEqual([{ text: "1 due today" }]);
  // Last block week's Mon 26 Oct logged too, so nothing carries over.
  const done = buildClientStrip(client, program([session("a", 1, 1)]), [log("2026-10-26", "a"), log("2026-11-02", "a")], weeks, "2026-11-05");
  expect(weekCounter([done], "2026-11-05")).toEqual([{ text: "all on track" }]);
  expect(weekCounter([buildClientStrip(client, null, [], weeks, "2026-11-05")], "2026-11-05")).toBeUndefined();
});

describe("Monday carry-over (a Monday-start block: the look-back is last Mon–Sun)", () => {
  // Block from Mon 19 Oct, four written weeks (the current week is its last); Fri/Sat/Sun
  // planned every week, plus Mon of the current week.
  const p = (() => {
    const m = multiWeek("2026-10-19T08:00:00.000Z", 4);
    return { ...m, weeks: m.weeks.map((w) => ({ ...w, sessions: [1, 5, 6, 7].map((wd) => session(`w${w.week}-${wd}`, wd, wd)) })) } as ProgramDto;
  })();
  // Today Mon 9 Nov: last Fri 6 is past grace (missed), Sat 7 / Sun 8 within it (to log).
  const monday = stripWeeks(new Date(2026, 10, 9, 9));
  const lastWeekDone = ["2026-11-06", "2026-11-07", "2026-11-08"];
  /** Last Mon 2 is exactly seven days back, so inside the window: logged here to isolate Fri–Sun. */
  const lastMon = log("2026-11-02", "w3-1");

  test("the window is the previous block week: last Monday itself is inside", () => {
    expect(carriedFromDate(p, [], "2026-11-09")).toBe("2026-11-02");
    const s = buildClientStrip(client, p, lastWeekDone.map((d, i) => log(d, `w3-${5 + i}`)), monday, "2026-11-09");
    expect(day(s, "2026-11-02").status).toBe("missed");
    expect(s.exception).toBe("missed");
  });

  test("last Fri missed and Sat/Sun unlogged carry into Monday's exception and counter", () => {
    const s = buildClientStrip(client, p, [lastMon], monday, "2026-11-09");
    expect(["2026-11-06", "2026-11-07", "2026-11-08"].map((d) => day(s, d).status)).toEqual(["missed", "unlogged", "unlogged"]);
    expect(current(s)[0].status).toBe("today");
    expect(s.exception).toBe("missed");
    expect(weekDayTally([s], "2026-11-09")).toMatchObject({ missed: 0, unlogged: 0, today: 1, carried: { missed: 1, unlogged: 2 } });
    expect(weekCounter([s], "2026-11-09")).toEqual([{ text: "3 from last week", tone: "bad" }, { text: "1 due today" }]);
  });

  test("only unlogged days carried: amber, and the exception is unlogged", () => {
    const s = buildClientStrip(client, p, [lastMon, log("2026-11-06", "w3-5")], monday, "2026-11-09");
    expect(s.exception).toBe("unlogged");
    expect(weekCounter([s], "2026-11-09")).toEqual([{ text: "2 from last week", tone: "warn" }, { text: "1 due today" }]);
  });

  test("carried days group per client with a one-line summary", () => {
    const late = buildClientStrip(client, p, [lastMon], monday, "2026-11-09");
    const unlogged = buildClientStrip({ ...client, id: "c2", name: "Bo" } as ClientDto, p, [lastMon, log("2026-11-06", "w3-5")], monday, "2026-11-09");
    const clean = buildClientStrip({ ...client, id: "c3" } as ClientDto, p, [lastMon, ...lastWeekDone.map((d, i) => log(d, `w3-${5 + i}`))], monday, "2026-11-09");
    const carried = carriedOver([late, clean, unlogged], "2026-11-09");
    expect(carried.map((c) => [c.strip.client.id, c.days.map((d) => d.date)])).toEqual([
      ["c1", ["2026-11-06", "2026-11-07", "2026-11-08"]],
      ["c2", ["2026-11-07", "2026-11-08"]],
    ]);
    expect(carriedSummary(carried)).toBe("4 not logged · 1 missed · 2 members");
    expect(carriedSummary(carried.slice(1))).toBe("2 not logged · 1 member");
  });

  test("carried days say missed / not logged in their label", () => {
    const s = buildClientStrip(client, p, [lastMon], monday, "2026-11-09");
    expect(daySentence("Ada", day(s, "2026-11-06"))).toBe("Ada, Friday, Nov 6: Session 5 missed.");
    expect(daySentence("Ada", day(s, "2026-11-07"))).toBe("Ada, Saturday, Nov 7: Session 6 not logged.");
  });

  test("carry-over sorts a client above one only due today", () => {
    const carried = { ...buildClientStrip({ ...client, id: "late" } as ClientDto, p, [lastMon], monday, "2026-11-09") };
    const clean = buildClientStrip({ ...client, id: "clean" } as ClientDto, p, [lastMon, ...lastWeekDone.map((d, i) => log(d, `w3-${5 + i}`))], monday, "2026-11-09");
    expect(clean.exception).toBe("today");
    expect(exceptionOrder([clean, carried]).map((s) => s.client.id)).toEqual(["late", "clean"]);
  });

  test("Thursday: last week's Wed is still inside the window (the whole previous block week)", () => {
    // Today Thu 12 Nov: window is Mon 2 … Wed 11 (was Thu 5 … under the old rolling 7 days).
    const thursday = stripWeeks(new Date(2026, 10, 12, 9));
    const q = (() => {
      const m = multiWeek("2026-10-19T08:00:00.000Z", 4);
      return { ...m, weeks: m.weeks.map((w) => ({ ...w, sessions: [session(`w${w.week}-3`, 3, 3)] })) } as ProgramDto;
    })();
    // Last Wed 4 missed; this Wed 11 logged.
    const s = buildClientStrip(client, q, [log("2026-11-11", "w4-3")], thursday, "2026-11-12");
    expect(day(s, "2026-11-04").status).toBe("missed");
    expect(s.exception).toBe("missed");
    expect(weekCounter([s], "2026-11-12")).toEqual([{ text: "1 from last week", tone: "bad" }]);
    expect(carriedOver([s], "2026-11-12").map((c) => c.days.map((d) => d.date))).toEqual([["2026-11-04"]]);
    // Planned on Thu instead: last Thu 5 is exactly seven days back — inside.
    const r = (() => {
      const m = multiWeek("2026-10-19T08:00:00.000Z", 4);
      return { ...m, weeks: m.weeks.map((w) => ({ ...w, sessions: [session(`w${w.week}-4`, 4, 4)] })) } as ProgramDto;
    })();
    const t = buildClientStrip(client, r, [], thursday, "2026-11-12");
    expect(day(t, "2026-11-05").status).toBe("missed");
    expect(t.exception).toBe("missed");
    expect(weekCounter([t], "2026-11-12")).toEqual([{ text: "1 from last week", tone: "bad" }, { text: "1 due today" }]);
  });

  test("week tally (the head line) still counts this week's sessions only", () => {
    const s = buildClientStrip(client, p, [lastMon], monday, "2026-11-09");
    expect(weekTally([s])).toEqual({ logged: 0, planned: 4, dueToday: 1, unlogged: 0, missed: 0 });
  });
});

test("idle clients say why: status when not active, then no program, else nothing planned", () => {
  const idle = (status: string, program: string | null) => ({ client: { status }, program }) as unknown as ClientStrip;
  expect(idleReason(idle("paused", null))).toBe("paused");
  expect(idleReason(idle("active", null))).toBe("no program");
  expect(idleReason(idle("active", "Base"))).toBe("nothing planned");
});

test("labels read as full sentences", () => {
  expect(dayDateLabel("2026-11-02")).toBe("Mon, Nov 2");
  expect(volumeLabel({ basis: "tonnage", amount: 4250 })).toBe("4,250 kg");
  expect(volumeLabel({ basis: "sets", amount: 1 })).toBe("1 set");
  const s = buildClientStrip(client, program([session("a", 1, 1), session("b", 3, 2)]), [log("2026-11-02", "a"), log("2026-11-03", "b")], weeks, "2026-11-04");
  expect(daySentence("Ada", current(s)[0])).toBe("Ada, Monday, Nov 2: Session 1 logged — 500 kg, usual day.");
  expect(daySentence("Ada", current(s)[2])).toBe("Ada, Wednesday, Nov 4: Session 2 logged Tue, Nov 3.");
});

describe("partly done days", () => {
  // Thu 5 Nov: Mon holds two sessions.
  const p = thisWeekOnly([session("a", 1, 1), session("a2", 1, 2, "cardio"), session("b", 3, 3)]);

  test("one logged and one missed: partial, but the day still counts as missed", () => {
    const s = buildClientStrip(client, p, [log("2026-11-02", "a")], weeks, "2026-11-05");
    const mon = current(s)[0];
    expect(mon.status).toBe("missed");
    expect(mon.partial).toBe(true);
    expect(mon.level).toBeGreaterThan(0);
    expect(s.exception).toBe("missed");
    expect(weekDayTally([s], "2026-11-05").missed).toBe(1);
    expect(daySentence("Ada", mon)).toBe("Ada, Monday, Nov 2: Session 1 logged; Session 2 missed — 500 kg, usual day.");
  });

  test("one logged and one inside the grace period: partial, not logged", () => {
    const s = buildClientStrip(client, p, [log("2026-11-02", "a")], weeks, "2026-11-04");
    expect(current(s)[0]).toMatchObject({ status: "unlogged", partial: true });
  });

  test("all logged, nothing logged, or only due today/upcoming left: not partial", () => {
    const all = buildClientStrip(client, p, [log("2026-11-02", "a"), log("2026-11-02", "a2")], weeks, "2026-11-05");
    expect(current(all)[0]).toMatchObject({ status: "logged", partial: false });
    const none = buildClientStrip(client, p, [], weeks, "2026-11-05");
    expect(current(none)[0]).toMatchObject({ status: "missed", partial: false });
    const today = buildClientStrip(client, p, [log("2026-11-02", "a")], weeks, "2026-11-02");
    expect(current(today)[0]).toMatchObject({ status: "today", partial: false });
  });
});

describe("folding on-track clients", () => {
  const strip = (exception: ClientStrip["exception"]) => ({ exception }) as unknown as ClientStrip;
  const rows = (onTrack: number, other: number, idle = 0) => [
    ...Array.from({ length: other }, () => strip("missed")),
    ...Array.from({ length: onTrack }, () => strip("on-track")),
    ...Array.from({ length: idle }, () => strip("none")),
  ];

  test("folds past eight active rows with at least three on track", () => {
    expect(FOLD_MIN_ROWS).toBe(8);
    expect(foldsOnTrack(rows(3, 6))).toBe(true);
    expect(foldsOnTrack(rows(9, 0))).toBe(true);
  });

  test("eight active rows or fewer never fold, idle clients don't count", () => {
    expect(foldsOnTrack(rows(8, 0))).toBe(false);
    expect(foldsOnTrack(rows(4, 4, 10))).toBe(false);
  });

  test("fewer than three on track never fold", () => {
    expect(foldsOnTrack(rows(2, 20))).toBe(false);
    expect(foldsOnTrack(rows(0, 12))).toBe(false);
  });
});

test("a session-load target counts RPE × minutes this week, labelled AU", () => {
  const nok = { ...client, cardioTarget: { unit: "session_load", value: 600 } } as unknown as ClientDto;
  const ride = { ...log("2026-11-03", null, [], "p1", "cardio"), cardio: { modality: "Cycling", durationSec: 3600, rpe: 4 } } as unknown as SessionLogDto;
  const s = buildClientStrip(nok, program([session("a", 1, 1)]), [ride], weeks, "2026-11-04");
  expect(s.cardio).toEqual({ done: 240, target: 600, unitLabel: "AU", since: "2026-11-02", sessions: 1, minutes: 60 });
});

test("the cardio chip counts the block week (#9)", () => {
  // Week 1 starts Thu 3 Dec; cardio on Thu 3, Sat 5 and Tue 8 Dec — all three in block Week 1.
  const pim = { ...client, cardioTarget: { unit: "sessions", value: 3 } } as unknown as ClientDto;
  const p = { ...program([session("a", 1, 1)]), status: "active", startsOn: "2026-12-03", activatedAt: "2026-12-01T08:00:00.000Z" } as ProgramDto;
  const run = (date: string) => ({ ...log(date, null, [], "p1", "cardio"), cardio: { modality: "Run", durationSec: 1800 } }) as unknown as SessionLogDto;
  const s = buildClientStrip(pim, p, ["2026-12-03", "2026-12-05", "2026-12-08"].map(run), stripWeeks(new Date(2026, 11, 8, 9)), "2026-12-08");
  // Mon–Sun would count only Tue 8.
  expect(s.cardio).toEqual({ done: 3, target: 3, unitLabel: "sessions", since: "2026-12-03", sessions: 3, minutes: 90 });
  // Without a program it is the calendar week.
  expect(buildClientStrip(pim, null, ["2026-12-03", "2026-12-05", "2026-12-08"].map(run), stripWeeks(new Date(2026, 11, 8, 9)), "2026-12-08").cardio?.since).toBe("2026-12-07");
});

describe("a strength session with every exercise skipped (a neutral 'not done' too)", () => {
  const flag = (reason?: string) => ({ programExerciseId: "pe", exerciseId: "squat", kind: "skipped", ...(reason ? { reason } : {}) });
  const skip = (date: string, sid: string, ...reasons: string[]) =>
    ({ ...log(date, sid, []), flags: reasons.length ? reasons.map((r) => flag(r)) : [flag()] }) as unknown as SessionLogDto;
  const p = program([session("a", 1, 1), session("b", 3, 2)]);

  test("it is skipped, not logged, missed or open, and adds nothing to the day", () => {
    const s = buildClientStrip(client, p, [skip("2026-11-02", "a", "time", "pain")], weeks, "2026-11-05");
    const mon = day(s, "2026-11-02");
    expect(mon.sessions[0]).toMatchObject({ status: "skipped", skipReasons: ["time", "pain"] });
    expect([mon.status, mon.openSessionId, mon.volume, mon.level]).toEqual(["skipped", undefined, null, 0]);
    expect(weekTally([s])).toMatchObject({ logged: 0, planned: 2 });
    expect(daySentence("Ada", mon)).toBe("Ada, Monday, Nov 2: Session 1 not done · No time · Pain or injury.");
  });

  test("with no reason given it is still skipped; filed on another day it marks the planned one", () => {
    const s = buildClientStrip(client, p, [skip("2026-11-03", "a")], weeks, "2026-11-05");
    expect(day(s, "2026-11-02").sessions[0]).toMatchObject({ status: "skipped", skipReasons: [] });
    expect(day(s, "2026-11-03").sessions).toEqual([]);
    expect(daySentence("Ada", day(s, "2026-11-02"))).toBe("Ada, Monday, Nov 2: Session 1 not done.");
  });
});

describe("skipped cardio (a neutral 'not done', never logged)", () => {
  const skip = (date: string, sid: string, reason = "time") =>
    ({ ...log(date, sid, []), kind: "cardio", cardio: { skipped: { reason } } }) as unknown as SessionLogDto;
  const p = program([session("run", 1, 1, "cardio"), session("bike", 3, 2, "cardio")]);

  test("a skip on the planned day is skipped, not logged, and not counted as logged", () => {
    const s = buildClientStrip(client, p, [skip("2026-11-02", "run")], weeks, "2026-11-04");
    const mon = day(s, "2026-11-02");
    expect(mon.sessions[0]).toMatchObject({ status: "skipped", skipReasons: ["time"] });
    expect(mon.status).toBe("skipped");
    expect(mon.openSessionId).toBeUndefined();
    expect(weekTally([s])).toMatchObject({ logged: 0, planned: 2 });
    expect(weekDayTally([s], "2026-11-04")).toMatchObject({ missed: 0, unlogged: 0 });
    expect(mon.volume).toBeNull();
  });

  test("a skip filed on another day marks the planned session skipped there", () => {
    const s = buildClientStrip(client, p, [skip("2026-11-03", "bike", "pain")], weeks, "2026-11-04");
    expect(day(s, "2026-11-04").sessions[0]).toMatchObject({ status: "skipped", skipReasons: ["pain"] });
    expect(day(s, "2026-11-04").status).toBe("skipped");
    // The skip is not an extra "logged" session on Tue either.
    expect(day(s, "2026-11-03").sessions).toEqual([]);
  });

  test("a real log in the week wins over a skip of the same slot", () => {
    const done = { ...log("2026-11-03", "run", []), kind: "cardio", cardio: { durationSec: 1800 } } as unknown as SessionLogDto;
    const s = buildClientStrip(client, p, [skip("2026-11-02", "run"), done], weeks, "2026-11-04");
    expect(day(s, "2026-11-02").sessions[0].status).toBe("logged");
  });

  test("the label says not done and why", () => {
    const s = buildClientStrip(client, p, [skip("2026-11-02", "run", "pain")], weeks, "2026-11-04");
    expect(daySentence("Ada", day(s, "2026-11-02"))).toBe("Ada, Monday, Nov 2: Session 1 not done · Pain or injury.");
  });
});

describe("after the block's last written week (#2)", () => {
  // Two written weeks from Mon 19 Oct: the block's last day is Sun 1 Nov.
  const ended = multiWeek("2026-10-19T08:00:00.000Z", 2);
  const thursday = stripWeeks(new Date(2026, 10, 12, 9));

  test("after the block's last week nothing is planned or missed", () => {
    const s = buildClientStrip(client, ended, [], thursday, "2026-11-12");
    // The last week itself still reads missed …
    expect(day(s, "2026-10-28").status).toBe("missed");
    // … the weeks after it are rest, not the last week repeated and missed.
    for (const d of ["2026-11-02", "2026-11-04", "2026-11-06", "2026-11-09", "2026-11-11"]) {
      expect(day(s, d).status).toBe("rest");
      expect(day(s, d).sessions).toEqual([]);
    }
    expect(weekDayTally([s], "2026-11-12")).toMatchObject({ missed: 0, unlogged: 0, planned: 0, carried: { missed: 0, unlogged: 0 } });
    // A log after the end still shows, as an extra.
    const late = buildClientStrip(client, ended, [log("2026-11-04", "w2a")], thursday, "2026-11-12");
    expect(day(late, "2026-11-04").sessions).toMatchObject([{ status: "logged", planned: false }]);
  });

  test("an ended block's member is idle with 'block ended'", () => {
    const s = buildClientStrip(client, ended, [], thursday, "2026-11-12");
    expect(s.ended).toBe("2026-11-01");
    expect(s.exception).toBe("none");
    expect(idleReason(s)).toBe("block ended");
    // Still running on its last day: no end yet.
    expect(buildClientStrip(client, ended, [], weeks, "2026-11-01").ended).toBeUndefined();
    // A member who isn't active says so first.
    expect(idleReason({ ...s, client: { ...client, status: "paused" } as ClientDto })).toBe("paused");
  });
});

describe("a late log counts for its own session (#11)", () => {
  // Three weeks from Mon 23 Nov: Session 3 is on Fridays. Fri 27 Nov (W1) was missed and
  // logged on Mon 30 Nov (W2). Today is Sat 5 Dec.
  const p = multiWeek("2026-11-23T08:00:00.000Z");
  const strip = stripWeeks(new Date(2026, 11, 5, 9));

  test("a late log for last week's session ticks that session, not this week's same slot", () => {
    const s = buildClientStrip(client, p, [log("2026-11-30", "w1c")], strip, "2026-12-05");
    expect(day(s, "2026-11-27").sessions[0]).toMatchObject({ id: "w1c", status: "logged", loggedOn: "2026-11-30" });
    expect(day(s, "2026-12-04").sessions[0]).toMatchObject({ id: "w2c", status: "unlogged" });
    expect(day(s, "2026-12-04").openSessionId).toBe("w2c");
  });

  test("a late log shows on its own date as an extra named with its week", () => {
    const s = buildClientStrip(client, p, [log("2026-11-30", "w1c")], strip, "2026-12-05");
    expect(day(s, "2026-11-30").sessions.map((x) => [x.id, x.name, x.status, x.planned])).toEqual([
      ["w2a", "Session 1", "missed", true],
      ["w1c", "Session 3 (W1)", "logged", false],
    ]);
  });

  test("a late skip marks last week's session not done", () => {
    const runs = {
      ...p,
      weeks: [1, 2, 3].map((w) => ({ week: w, sessions: [session(`w${w}r`, 5, 1, "cardio")] })),
    } as unknown as ProgramDto;
    const skip = { ...log("2026-11-30", "w1r", []), kind: "cardio", cardio: { skipped: { reason: "pain" } } } as unknown as SessionLogDto;
    const s = buildClientStrip(client, runs, [skip], strip, "2026-12-05");
    expect(day(s, "2026-11-27").sessions[0]).toMatchObject({ id: "w1r", status: "skipped", skipReasons: ["pain"] });
    expect(day(s, "2026-11-30").sessions).toEqual([]);
    expect(day(s, "2026-12-04").sessions[0]).toMatchObject({ id: "w2r", status: "unlogged" });
  });

  test("this week's own log of the slot still ticks it beside a late one", () => {
    const s = buildClientStrip(client, p, [log("2026-11-30", "w1c"), log("2026-12-04", "w2c")], strip, "2026-12-05");
    expect(day(s, "2026-11-27").sessions[0].status).toBe("logged");
    expect(day(s, "2026-12-04").sessions[0]).toMatchObject({ id: "w2c", status: "logged" });
  });
});

describe("each day plans its own block week (#11)", () => {
  test("a make-up ticks its session only in its own week, never the weeks before the block", () => {
    // Block from Mon 23 Nov; Week 1's Friday Session 3 made up on Mon 30 Nov. Today Sat 5 Dec.
    const s = buildClientStrip(client, multiWeek("2026-11-23T08:00:00.000Z"), [log("2026-11-30", "w1c")], stripWeeks(new Date(2026, 11, 5, 9)), "2026-12-05");
    for (const d of ["2026-10-30", "2026-11-06", "2026-11-13", "2026-11-20"]) expect(day(s, d).sessions).toEqual([]);
    expect(day(s, "2026-11-27").sessions[0]).toMatchObject({ id: "w1c", status: "logged", loggedOn: "2026-11-30" });
  });

  describe("a block that starts on a Thursday", () => {
    // Thu 3 Dec: W1 3–9 Dec, W2 10–16 Dec. Sessions Mon, Wed, Fri. Today Tue 15 Dec.
    const thu = multiWeek("2026-12-03T08:00:00.000Z");
    const strip = stripWeeks(new Date(2026, 11, 15, 9));
    const ids = (s: ClientStrip, d: string) => day(s, d).sessions.map((x) => [x.id, x.status]);

    test("days before and after the start weekday plan their own block week", () => {
      const s = buildClientStrip(client, thu, [], strip, "2026-12-15");
      expect(ids(s, "2026-11-30")).toEqual([]); // before Week 1
      expect(ids(s, "2026-12-04")).toEqual([["w1c", "missed"]]);
      expect(ids(s, "2026-12-07")).toEqual([["w1a", "missed"]]);
      expect(ids(s, "2026-12-09")).toEqual([["w1b", "missed"]]);
      expect(ids(s, "2026-12-11")).toEqual([["w2c", "missed"]]);
      expect(ids(s, "2026-12-14")).toEqual([["w2a", "unlogged"]]);
      expect(ids(s, "2026-12-16")).toEqual([["w2b", "upcoming"]]);
      expect(s.weeks.flat().filter((d) => d.date < "2026-12-03").every((d) => d.sessions.length === 0)).toBe(true);
    });

    test("Week 1's Friday made up on the next Friday: one tick on 4 Dec, one extra on 11 Dec", () => {
      const s = buildClientStrip(client, thu, [log("2026-12-11", "w1c")], strip, "2026-12-15");
      expect(day(s, "2026-12-04").sessions).toMatchObject([{ id: "w1c", status: "logged", loggedOn: "2026-12-11" }]);
      expect(day(s, "2026-12-11").sessions.map((x) => [x.id, x.name, x.status, x.planned])).toEqual([
        ["w2c", "Session 3", "missed", true],
        ["w1c", "Session 3 (W1)", "logged", false],
      ]);
      const ticked = s.weeks.flat().filter((d) => d.sessions.some((x) => x.id === "w1c" && x.planned && x.status === "logged"));
      expect(ticked.map((d) => d.date)).toEqual(["2026-12-04"]);
    });

    test("this week's own log of a slot on a weekday before the start ticks this block week's session", () => {
      // Mon 14 Dec is in W2: W2's Monday session logged that day.
      const s = buildClientStrip(client, thu, [log("2026-12-14", "w2a")], strip, "2026-12-15");
      expect(ids(s, "2026-12-14")).toEqual([["w2a", "logged"]]);
      expect(ids(s, "2026-12-07")).toEqual([["w1a", "missed"]]);
    });
  });
});

describe("'From last week' is the member's previous block week", () => {
  // Marcus's case: a block from Tue 17 Nov (W1 17–23, W2 24–30, W3 1–7 Dec, W4 8–14 Dec).
  // Sessions Mon, Tue (Upper), Thu, Sat every week.
  const tueBlock = (count: number) =>
    ({
      id: "p1",
      name: "Base",
      weeks: Array.from({ length: count }, (_, i) => i + 1).map((w) => ({
        week: w,
        sessions: [session(`w${w}-mon`, 1, 1), session(`w${w}-tue`, 2, 2), session(`w${w}-thu`, 4, 3), session(`w${w}-sat`, 6, 4)],
      })),
      activatedAt: "2026-11-17T08:00:00.000Z",
      createdAt: "2026-10-01T00:00:00.000Z",
      phasing: null,
    }) as unknown as ProgramDto;
  const at = (iso: string) => stripWeeks(new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 9));
  const carriedDates = (s: ClientStrip, today: string) => carriedOver([s], today).flatMap((c) => c.days.map((d) => d.date));

  test("Wed 9 Dec: all of W3 (Tue 1 – Mon 7) counts, Tue 1 included; Mon 7 stays in this week's row", () => {
    const today = "2026-12-09";
    const s = buildClientStrip(client, tueBlock(8), [], at(today), today);
    expect(s.carriedFrom).toBe("2026-12-01");
    expect(carriedDates(s, today)).toEqual(["2026-12-01", "2026-12-03", "2026-12-05"]);
    expect(day(s, "2026-12-07").status).toBe("unlogged");
    // Mon 7 and Tue 8 are counted once, in the row; the three carried days on their own.
    expect(weekDayTally([s], today)).toMatchObject({ unlogged: 2, carried: { missed: 3, unlogged: 0 } });
    expect(weekCounter([s], today)).toEqual([{ text: "2 to log", tone: "warn" }, { text: "3 from last week", tone: "bad" }]);
    expect(s.exception).toBe("missed");
  });

  test("Mon 14 Dec, W4's last day: Tue 1 is still carried, with W4's days before this row", () => {
    const today = "2026-12-14";
    const s = buildClientStrip(client, tueBlock(8), [], at(today), today);
    expect(s.carriedFrom).toBe("2026-12-01");
    expect(carriedDates(s, today)).toEqual(["2026-12-01", "2026-12-03", "2026-12-05", "2026-12-07", "2026-12-08", "2026-12-10", "2026-12-12"]);
  });

  test("Tue 15 Dec, W5 begins: W3 drops out, W4 is the carried week", () => {
    const today = "2026-12-15";
    const s = buildClientStrip(client, tueBlock(8), [], at(today), today);
    expect(s.carriedFrom).toBe("2026-12-08");
    expect(carriedDates(s, today)).toEqual(["2026-12-08", "2026-12-10", "2026-12-12"]);
  });

  test("a logged day is not carried", () => {
    const today = "2026-12-09";
    const s = buildClientStrip(client, tueBlock(8), [log("2026-12-01", "w3-tue"), log("2026-12-03", "w3-thu"), log("2026-12-05", "w3-sat")], at(today), today);
    expect(carriedDates(s, today)).toEqual([]);
    expect(s.exception).toBe("unlogged");
  });

  test("no program, or before Week 1: the previous Mon–Sun calendar week", () => {
    expect(carriedFromDate(null, [], "2026-12-09")).toBe("2026-11-30");
    expect(carriedFromDate(null, [], "2026-12-13")).toBe("2026-11-30");
    expect(carriedFromDate(null, [], "2026-12-14")).toBe("2026-12-07");
    const later = { ...tueBlock(4), startsOn: "2026-12-15" } as ProgramDto;
    expect(carriedFromDate(later, [], "2026-12-09")).toBe("2026-11-30");
    expect(buildClientStrip(client, null, [], at("2026-12-09"), "2026-12-09").carriedFrom).toBe("2026-11-30");
  });

  describe("a block that has ended (3 weeks: last day Mon 7 Dec)", () => {
    test("the week after the end carries only the last week's leftovers, each day once", () => {
      const today = "2026-12-09";
      const s = buildClientStrip(client, tueBlock(3), [], at(today), today);
      expect(s.ended).toBe("2026-12-07");
      expect(carriedDates(s, today)).toEqual(["2026-12-01", "2026-12-03", "2026-12-05"]);
      // Mon 7 (W3's last day) is in this week's row, never in the carried list too; after it nothing is planned.
      expect(day(s, "2026-12-07").status).toBe("unlogged");
      expect(day(s, "2026-12-08").status).toBe("rest");
      expect(weekDayTally([s], today)).toMatchObject({ unlogged: 1, carried: { missed: 3, unlogged: 0 } });
    });

    test("the cardio chip has no target after the end: what was done, or nothing", () => {
      const today = "2026-12-09";
      const pim = { ...client, cardioTarget: { unit: "sessions", value: 2 } } as unknown as ClientDto;
      const active = { ...tueBlock(3), status: "active" } as ProgramDto;
      const run = { ...log("2026-12-08", null, [], "p1", "cardio"), cardio: { modality: "Run", durationSec: 1800 } } as unknown as SessionLogDto;
      expect(buildClientStrip(pim, active, [], at(today), today).cardio).toBeNull();
      const after = buildClientStrip(pim, active, [run], at(today), today).cardio;
      expect(after).toMatchObject({ done: 1, sessions: 1, minutes: 30, since: "2026-12-08", ended: true });
      // Still running on its last day: the target is there.
      const running = buildClientStrip(pim, active, [], at("2026-12-07"), "2026-12-07").cardio;
      expect(running).toMatchObject({ done: 0, target: 2 });
      expect(running?.ended).toBeUndefined();
    });

    test("a week after that, nothing is carried", () => {
      const today = "2026-12-16";
      const s = buildClientStrip(client, tueBlock(3), [], at(today), today);
      expect(s.carriedFrom).toBe("2026-12-08");
      expect(carriedDates(s, today)).toEqual([]);
      expect(weekCounter([s], today)).toBeUndefined();
      expect(s.exception).toBe("none");
    });
  });
});
