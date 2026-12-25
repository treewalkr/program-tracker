import { describe, expect, test } from "bun:test";
import { blockPulse, clientLogSignals, computeSignals, dayVolume, isSkippedLog, latestLogBySession, logSkip, painFlagSignals, SessionLog, skipsWholeSession, weekSummary, type SignalLog, type SignalProgram } from "./index";

const skip = (exerciseId: string, reason?: "time" | "pain") => ({ programExerciseId: `pe-${exerciseId}`, exerciseId, kind: "skipped" as const, ...(reason ? { reason } : {}) });
const pain = (exerciseId: string) => ({ programExerciseId: `pe-${exerciseId}`, exerciseId, kind: "pain" as const });
const squat = { exerciseId: "sq", type: "working" as const, weightKg: 100, reps: 5 };

describe("a session noted as not done", () => {
  test("a skipped cardio, or a strength log with no sets and its exercises skipped; the reasons once each", () => {
    expect(logSkip({ kind: "cardio", cardio: { skipped: { reason: "time" } }, sets: [] })).toEqual({ reasons: ["time"] });
    expect(logSkip({ kind: "exercises", sets: [], flags: [skip("sq", "pain"), skip("row", "time"), skip("curl", "pain")] })).toEqual({ reasons: ["pain", "time"] });
    expect(logSkip({ kind: "exercises", sets: [], flags: [skip("sq")] })).toEqual({ reasons: [] });
  });

  test("anything done is no skip: a set beside the skips, a finished cardio, pain alone, or sets nobody read", () => {
    expect(isSkippedLog({ kind: "exercises", sets: [squat], flags: [skip("row")] })).toBe(false);
    expect(isSkippedLog({ kind: "cardio", cardio: {}, sets: [] })).toBe(false);
    expect(isSkippedLog({ kind: "exercises", sets: [], flags: [pain("sq")] })).toBe(false);
    expect(isSkippedLog({ kind: "exercises", sets: [], flags: null })).toBe(false);
    expect(isSkippedLog({ kind: "exercises", flags: [skip("sq")] })).toBe(false);
  });

  test("writing one: every main exercise carries a skip; movement prep needs none", () => {
    const session = { kind: "exercises", exercises: [{ id: "warm", block: "prep" }, { id: "pe-sq" }, { id: "pe-row" }] };
    expect(skipsWholeSession(session, [skip("sq"), skip("row")])).toBe(true);
    expect(skipsWholeSession(session, [skip("sq")])).toBe(false);
    expect(skipsWholeSession(session, [skip("sq"), pain("row")])).toBe(false);
    expect(skipsWholeSession(session, [skip("sq"), { ...skip("row"), programExerciseId: null }])).toBe(false);
    expect(skipsWholeSession({ ...session, exercises: [] }, [skip("sq")])).toBe(false);
    expect(skipsWholeSession(null, [skip("sq")])).toBe(false);
  });

  test("the shared log schema takes no sets only with a skip", () => {
    const id = "6f1c2c1e-6b1a-4c55-9a51-0d6f1f5c9a10";
    const log = { id, clientId: id, programId: id, programSessionId: id, date: "2026-10-01", sets: [] };
    expect(SessionLog.safeParse({ ...log, flags: [{ programExerciseId: id, exerciseId: id, kind: "skipped" }] }).success).toBe(true);
    expect(SessionLog.safeParse({ ...log, flags: [{ programExerciseId: id, exerciseId: id, kind: "pain" }] }).success).toBe(false);
  });
});

describe("what a strength session noted as not done counts as", () => {
  const session = (week: number, seq: number) => ({ id: `w${week}s${seq}`, name: `Session ${seq}`, seq, order: 0, kind: "exercises" as const, exercises: [] });
  const program: SignalProgram = {
    id: "pg", clientId: "cl", name: "Block", status: "active", createdAt: "2026-10-01", startsOn: "2026-10-01",
    weeks: [1, 2, 3, 4, 5, 6].map((week) => ({ week, sessions: [session(week, 1), session(week, 2)] })),
    phasing: { phase: "base", plannedWeeks: 6 },
  };
  const done = (date: string, programSessionId: string): SignalLog => ({ programId: "pg", date, kind: "exercises", programSessionId, sets: [squat], loggedBy: "client" });
  const skipped = (date: string, programSessionId: string): SignalLog => ({ ...done(date, programSessionId), sets: [], flags: [skip("sq", "pain")] });

  test("no session, no week with training, no volume", () => {
    const logs = [done("2026-10-01", "w1s1"), skipped("2026-10-02", "w1s2"), skipped("2026-10-08", "w2s1")];
    expect(weekSummary({ program, logs, week: 1, catalog: [] })).toMatchObject({ sessionsLogged: 1, sessionsPlanned: 2, adherencePct: 50 });
    expect(weekSummary({ program, logs, week: 2, catalog: [] })).toBeNull();
    expect(blockPulse(program, logs).map((w) => w.plannedOnly)).toEqual([false, true, true, true, true, true]);
    expect(dayVolume([skipped("2026-10-02", "w1s2")])).toBeNull();
  });

  test("adherence leaves it out; pain it was skipped for still reaches the coach", () => {
    const logs = [done("2026-10-01", "w1s1"), skipped("2026-10-02", "w1s2"), skipped("2026-10-08", "w2s1"), skipped("2026-10-09", "w2s2")];
    const now = new Date(2026, 9, 15, 12).getTime();
    expect(computeSignals(program, logs, () => "Squat", null, now).find((s) => s.kind === "adherence")?.evidence).toContain("1 of ~4");
    expect(painFlagSignals({ programId: "pg", clientId: "cl" }, logs, () => "Squat", now)[0]).toMatchObject({ kind: "pain-flag", title: "Pain flagged — Squat ×3" });
  });

  test("the member's log reaches the coach as not done, never as logged", () => {
    const now = new Date(2026, 9, 3, 12).getTime();
    const owner = { programId: "pg", clientId: "cl" };
    const named = (l: SignalLog, sessionName: string) => ({ ...l, sessionName });
    expect(clientLogSignals(owner, [named(skipped("2026-10-02", "w1s2"), "Upper")], now)[0]).toMatchObject({ title: "Upper not done", evidence: "Upper · Oct 2 · not done" });
    expect(clientLogSignals(owner, [named(skipped("2026-10-02", "w1s2"), "Upper"), named(done("2026-10-01", "w1s1"), "Lower")], now)[0]).toMatchObject({
      title: "Logged Lower",
      evidence: "Upper · Oct 2 · not done; Lower · Oct 1",
    });
  });

  test("the portal's log says skipped", () => {
    const at = (id: string, l: SignalLog) => ({ ...l, id, loggedBy: "client" as const, programSessionId: l.programSessionId ?? null });
    const m = latestLogBySession([at("a", done("2026-10-01", "w1s1")), at("b", skipped("2026-10-02", "w1s2"))]);
    expect([m.get("w1s1")?.skipped, m.get("w1s2")?.skipped]).toEqual([undefined, true]);
  });
});
