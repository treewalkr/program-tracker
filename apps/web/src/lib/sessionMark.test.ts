import { describe, expect, test } from "bun:test";
import { sessionForDate, sessionMark, type DateLog } from "./logDate";

const log = (programSessionId: string, date: string): DateLog => ({ programId: "pg", date, programSessionId });

describe("sessionMark", () => {
  const skip = (programSessionId: string, date: string): DateLog => ({ ...log(programSessionId, date), cardio: { skipped: { reason: "time" } } });

  test("a cardio noted not done isn't done, so the picker shows no tick", () => {
    expect(sessionMark([skip("a1", "2026-11-02")], "pg", "a1")).toEqual({ date: "2026-11-02", done: false });
  });

  test("a strength session with every exercise skipped isn't done either, and isn't offered as open", () => {
    const whole: DateLog = { ...log("a1", "2026-11-02"), kind: "exercises", sets: [], flags: [{ kind: "skipped" }] };
    expect(sessionMark([whole], "pg", "a1")).toEqual({ date: "2026-11-02", done: false });
    const lift = (id: string, weekday: number, seq: number) => ({ id, weekday, order: 0, kind: "exercises" as const, seq });
    const program = { id: "pg", startsOn: "2026-11-02", createdAt: "2026-11-01", weeks: [{ week: 1, sessions: [lift("a1", 1, 1), lift("b1", 3, 2)] }] };
    expect(sessionForDate(program, [whole], "2026-11-02")).toMatchObject({ sessionId: "a1", why: "not-done" });
    expect(sessionForDate(program, [whole], "2026-11-04")).toMatchObject({ sessionId: "b1", why: "scheduled" });
  });

  test("done wins over a later not-done note; the newest day shows", () => {
    expect(sessionMark([skip("a1", "2026-11-05"), log("a1", "2026-11-02"), log("a1", "2026-11-04")], "pg", "a1")).toEqual({ date: "2026-11-04", done: true });
  });

  test("no log, or another program's: no mark", () => {
    expect(sessionMark([log("b1", "2026-11-04"), { ...log("a1", "2026-11-02"), programId: "old" }], "pg", "a1")).toBeNull();
  });
});
