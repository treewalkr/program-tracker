import { describe, expect, test } from "bun:test";
import {
  dateForSession,
  isoWeekday,
  linkedPick,
  openingPick,
  scheduledDate,
  sessionForDate,
  weekForDate,
  weekMismatch,
  type DateLog,
  type DateProgram,
  type DateSession,
} from "./logDate";

// Anchor: activated Mon 2026-11-02. Week 1 = Nov 2–8, week 2 = Nov 9–15.
// Each week: A Mon, B Wed, C Fri, D "Any day".
const s = (id: string, weekday: number | null, seq: number): DateSession => ({ id, weekday, order: 0, kind: "exercises", seq });
const program: DateProgram = {
  id: "pg",
  activatedAt: "2026-11-02T03:00:00.000Z",
  createdAt: "2026-10-30T09:00:00.000Z",
  weeks: [1, 2].map((week) => ({
    week,
    sessions: [s(`d${week}`, null, 4), s(`c${week}`, 5, 3), s(`a${week}`, 1, 1), s(`b${week}`, 3, 2)],
  })),
};
const log = (programSessionId: string, date: string): DateLog => ({ programId: "pg", date, programSessionId });

describe("week windows", () => {
  test("weekdays and scheduled days inside the window", () => {
    expect(isoWeekday("2026-11-02")).toBe(1);
    expect(isoWeekday("2026-11-08")).toBe(7);
    expect(scheduledDate(program, [], 2, { weekday: 5 })).toBe("2026-11-13");
    expect(scheduledDate(program, [], 1, { weekday: null })).toBeNull();
  });

  test("a window that starts mid-week still holds each weekday once", () => {
    const thu = { ...program, activatedAt: "2026-11-05T08:00:00.000Z" };
    expect(scheduledDate(thu, [], 1, { weekday: 1 })).toBe("2026-11-09");
    expect(scheduledDate(thu, [], 1, { weekday: 5 })).toBe("2026-11-06");
  });
});

describe("sessionForDate", () => {
  test("an exact weekday match", () => {
    expect(sessionForDate(program, [], "2026-11-04")).toEqual({ week: 1, sessionId: "b1", why: "scheduled" });
    expect(sessionForDate(program, [], "2026-11-09")).toEqual({ week: 2, sessionId: "a2", why: "scheduled" });
  });

  test("a weekday already logged falls back to an open earlier session", () => {
    const logs = [log("b1", "2026-11-04")];
    expect(sessionForDate(program, logs, "2026-11-04")).toEqual({ week: 1, sessionId: "a1", why: "earlier" });
  });

  test("everything placed is logged: the open any-day session, then the logged weekday one", () => {
    const logs = [log("a1", "2026-11-02"), log("b1", "2026-11-04"), log("c1", "2026-11-06")];
    expect(sessionForDate(program, logs, "2026-11-04")).toEqual({ week: 1, sessionId: "d1", why: "any-day" });
    expect(sessionForDate(program, [...logs, log("d1", "2026-11-07")], "2026-11-04")).toEqual({ week: 1, sessionId: "b1", why: "logged" });
    expect(sessionForDate(program, [...logs, log("d1", "2026-11-07")], "2026-11-05")).toEqual({ week: 1, sessionId: "a1", why: "first" });
  });

  test("an off day picks the most recent open session earlier in the week", () => {
    expect(sessionForDate(program, [], "2026-11-05")).toEqual({ week: 1, sessionId: "b1", why: "earlier" });
    expect(sessionForDate(program, [log("b1", "2026-11-04")], "2026-11-05")).toEqual({ week: 1, sessionId: "a1", why: "earlier" });
  });

  test("a date before the anchor is week 1", () => {
    expect(weekForDate(program, [], "2026-10-28")).toBe(1);
    expect(sessionForDate(program, [], "2026-10-28")).toEqual({ week: 1, sessionId: "b1", why: "scheduled" });
  });

  test("a date past the last week clamps to it", () => {
    expect(weekForDate(program, [], "2026-11-25")).toBe(2);
    expect(sessionForDate(program, [], "2026-11-27")).toEqual({ week: 2, sessionId: "c2", why: "scheduled" });
  });

  test("a log before activation moves the anchor, and the windows with it", () => {
    const logs = [log("a1", "2026-10-26")];
    expect(weekForDate(program, logs, "2026-11-02")).toBe(2);
  });
});

describe("sessionForDate with a cardio noted as not done", () => {
  test("it isn't called logged, and isn't offered as open either", () => {
    const only = { ...program, weeks: [{ week: 1, sessions: [s("a1", 1, 1)] }] };
    const skip: DateLog = { ...log("a1", "2026-11-02"), cardio: { skipped: { reason: "time" } } };
    expect(sessionForDate(only, [skip], "2026-11-02")).toEqual({ week: 1, sessionId: "a1", why: "not-done" });
    expect(sessionForDate(only, [skip, log("a1", "2026-11-03")], "2026-11-02")?.why).toBe("logged");
  });
});

describe("sessionForDate with a held session (picked by hand, or entries in the sheet)", () => {
  test("a new date never moves it: Monday's session done on Wednesday, a make-up in the next week", () => {
    expect(sessionForDate(program, [], "2026-11-04", true)).toBeNull();
    expect(sessionForDate(program, [log("a1", "2026-11-02"), log("b1", "2026-11-04")], "2026-11-09", true)).toBeNull();
  });

  test("an untouched, auto-picked session follows the date", () => {
    expect(sessionForDate(program, [], "2026-11-04", false)).toEqual({ week: 1, sessionId: "b1", why: "scheduled" });
  });
});

describe("dateForSession", () => {
  test("the scheduled day in its week", () => {
    expect(dateForSession(program, [], 1, "b1", "2026-11-20")).toEqual({ date: "2026-11-04", scheduled: "2026-11-04", capped: false });
  });

  test("never in the future", () => {
    expect(dateForSession(program, [], 2, "c2", "2026-11-10")).toEqual({ date: "2026-11-10", scheduled: "2026-11-13", capped: true });
  });

  test("an any-day session keeps the current date", () => {
    expect(dateForSession(program, [], 1, "d1", "2026-11-10")).toBeNull();
    expect(dateForSession(program, [], 1, "nope", "2026-11-10")).toBeNull();
  });
});

describe("openingPick", () => {
  test("the most recent scheduled, unlogged session up to today", () => {
    const logs = [log("a2", "2026-11-09")];
    expect(openingPick(program, logs, "2026-11-12")).toEqual({ week: 2, sessionId: "b2", why: "scheduled", date: "2026-11-11" });
    expect(openingPick(program, [], "2026-11-09")).toEqual({ week: 2, sessionId: "a2", why: "scheduled", date: "2026-11-09" });
  });

  test("looks back across the week boundary", () => {
    const logs = [log("a1", "2026-11-02"), log("b1", "2026-11-04")];
    expect(openingPick(program, logs, "2026-11-08")).toMatchObject({ sessionId: "c1", date: "2026-11-06" });
  });

  test("Log session opens on this week, not a session missed 13 days ago; the Overview's link still opens it", () => {
    // Sun 15 Nov: a1 (Mon 2 Nov) is open but older than the last week, so the plain default ignores it
    const rest = ["b1", "c1", "a2", "b2", "c2"].map((id) => log(id, "2026-11-13"));
    expect(openingPick(program, rest, "2026-11-15").date >= "2026-11-09").toBe(true);
    expect(linkedPick(program, "a1", "2026-11-02", "2026-11-15")).toMatchObject({ week: 1, sessionId: "a1", date: "2026-11-02" });
  });

  test("nothing open in the last week: whatever today maps to", () => {
    const all = ["a1", "b1", "c1", "a2", "b2", "c2"].map((id) => log(id, "2026-11-02"));
    expect(openingPick(program, all, "2026-11-14")).toEqual({ week: 2, sessionId: "d2", why: "any-day", date: "2026-11-14" });
  });
});

describe("linkedPick", () => {
  test("opens the linked session on the linked date, in the session's week", () => {
    expect(linkedPick(program, "b1", "2026-11-04", "2026-11-09")).toEqual({ week: 1, sessionId: "b1", why: "linked", date: "2026-11-04" });
  });

  test("ignores an unknown session, a bad date and a future date", () => {
    expect(linkedPick(program, "zz", "2026-11-04", "2026-11-09")).toBeNull();
    expect(linkedPick(program, "b1", "nope", "2026-11-09")).toBeNull();
    expect(linkedPick(program, "b2", "2026-11-11", "2026-11-09")).toBeNull();
    expect(linkedPick(program, null, null, "2026-11-09")).toBeNull();
  });
});

describe("weekMismatch (#11)", () => {
  // Week 1 = Nov 2–8, week 2 = Nov 9–15; the block's last day is Sun 15 Nov.
  test("inside the session's week, or before Week 1 (a backfill): nothing to say", () => {
    expect(weekMismatch(program, [], 1, "c1", "2026-11-06", "2026-11-20")).toBeNull();
    expect(weekMismatch(program, [], 2, "d2", "2026-11-09", "2026-11-20")).toBeNull();
    expect(weekMismatch(program, [], 1, "a1", "2026-10-30", "2026-11-20")).toBeNull();
  });

  test("late: a Week 1 session dated in Week 2 counts for Week 1", () => {
    expect(weekMismatch(program, [], 1, "c1", "2026-11-10", "2026-11-12")).toEqual({
      kind: "late",
      dateWeek: 2,
      start: "2026-11-02",
      end: "2026-11-08",
      endsOn: "2026-11-15",
      dateIn: "2026-11-06",
      countsFor: 1,
      repeat: false,
    });
  });

  test("a repeat of a session already logged counts on its date, like the pulse", () => {
    expect(weekMismatch(program, [log("c1", "2026-11-06")], 1, "c1", "2026-11-10", "2026-11-12")).toMatchObject({ kind: "late", countsFor: 2, repeat: true });
  });

  test("an any-day session dated in another week moves to its week's last day", () => {
    expect(weekMismatch(program, [], 1, "d1", "2026-11-11", "2026-11-12")).toMatchObject({ kind: "late", dateIn: "2026-11-08" });
  });

  test("early: a Week 2 session dated in Week 1; its week's day is capped at today", () => {
    expect(weekMismatch(program, [], 2, "c2", "2026-11-04", "2026-11-10")).toMatchObject({
      kind: "early",
      dateWeek: 1,
      start: "2026-11-09",
      end: "2026-11-15",
      dateIn: "2026-11-10",
    });
    // Week 2 hasn't started: no date in it to move to.
    expect(weekMismatch(program, [], 2, "c2", "2026-11-04", "2026-11-05")?.dateIn).toBeNull();
  });

  test("after the block's last day: a make-up within a week counts for its week, later ones on their date", () => {
    expect(weekMismatch(program, [], 2, "a2", "2026-11-17", "2026-11-17")).toMatchObject({ kind: "after-end", dateWeek: 3, endsOn: "2026-11-15", countsFor: 2 });
    expect(weekMismatch(program, [], 2, "a2", "2026-11-22", "2026-11-22")).toMatchObject({ kind: "after-end", countsFor: 2 });
    expect(weekMismatch(program, [], 2, "a2", "2026-11-23", "2026-11-23")).toMatchObject({ kind: "after-end", dateWeek: 4, countsFor: 4 });
  });

  test("follows the same anchor as the other week windows (a backfilled log moves it)", () => {
    const backfilled = [log("a1", "2026-10-26")];
    // Week 1 now starts Mon 26 Oct, so 4 Nov is Week 2.
    expect(weekMismatch(program, backfilled, 1, "b1", "2026-11-04", "2026-11-20")).toMatchObject({ kind: "late", dateWeek: 2, start: "2026-10-26" });
  });
});
