import { describe, expect, test } from "bun:test";
import { sessionMark, type DateLog } from "./logDate";

const log = (programSessionId: string, date: string): DateLog => ({ programId: "pg", date, programSessionId });

describe("sessionMark", () => {
  const skip = (programSessionId: string, date: string): DateLog => ({ ...log(programSessionId, date), cardio: { skipped: { reason: "time" } } });

  test("a cardio noted not done isn't done, so the picker shows no tick", () => {
    expect(sessionMark([skip("a1", "2026-11-02")], "pg", "a1")).toEqual({ date: "2026-11-02", done: false });
  });

  test("done wins over a later not-done note; the newest day shows", () => {
    expect(sessionMark([skip("a1", "2026-11-05"), log("a1", "2026-11-02"), log("a1", "2026-11-04")], "pg", "a1")).toEqual({ date: "2026-11-04", done: true });
  });

  test("no log, or another program's: no mark", () => {
    expect(sessionMark([log("b1", "2026-11-04"), { ...log("a1", "2026-11-02"), programId: "old" }], "pg", "a1")).toBeNull();
  });
});
