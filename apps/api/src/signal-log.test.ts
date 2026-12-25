import { expect, test } from "bun:test";
import type { SessionLogRow } from "@pt/db";
import { blockPulse, type SignalProgram } from "@pt/shared";
import { toSignalLog } from "./lib/signals-service";

// Pulse, the week summary and the AI context read a late log by its session (#11): the
// API's log rows must carry the session id into the shared rules.
test("toSignalLog keeps the log's session, so a late log counts for its session's week", () => {
  const row = (date: string, programSessionId: string | null) =>
    ({ id: `l-${date}`, programId: "p1", date, programSessionId, kind: "exercises", loggedBy: "trainer" }) as unknown as SessionLogRow;
  const set = { exerciseId: "sq", type: "working", weightKg: "100", reps: 5, rpe: null } as never;
  const late = toSignalLog(row("2026-11-30", "w1s1"), [set]);
  expect(late.programSessionId).toBe("w1s1");
  expect(toSignalLog(row("2026-11-30", null), []).programSessionId).toBeNull();

  const program: SignalProgram = {
    id: "p1",
    clientId: "c1",
    name: "Base",
    status: "active",
    weeks: [1, 2].map((week) => ({ week, sessions: [{ id: `w${week}s1` }] })) as never,
    startsOn: "2026-11-23",
    createdAt: "2026-11-01T00:00:00.000Z",
    phasing: { plannedWeeks: 2, phase: "accumulation", weeks: [] },
  };
  const rows = blockPulse(program, [late], new Date(2026, 11, 2, 12).getTime());
  expect(rows.map((w) => [w.week, w.overallVolume])).toEqual([[1, 500], [2, 0]]);
});

test("toSignalLog keeps each set's slot, so a swapped hold's seconds never count as volume", () => {
  const row = { id: "l1", programId: "p1", date: "2026-11-23", programSessionId: "s1", kind: "exercises", loggedBy: "trainer" } as unknown as SessionLogRow;
  const set = { exerciseId: "suitcase", programExerciseId: "pe-hold", type: "working", weightKg: "40", reps: 60, rpe: null } as never;
  const program = {
    id: "p1", clientId: "c1", name: "Base", status: "active", startsOn: "2026-11-23", createdAt: "2026-11-01T00:00:00.000Z",
    weeks: [{ week: 1, sessions: [{ id: "s1", exercises: [{ id: "pe-hold", exerciseId: "farmer", prescribedSets: [{ durationSeconds: 60 }] }] }] }],
    phasing: { plannedWeeks: 1, phase: "accumulation", weeks: [] },
  } as unknown as SignalProgram;
  expect(blockPulse(program, [toSignalLog(row, [set])])[0]).toMatchObject({ sets: 1, reps: 0, overallVolume: 0, bestE1rm: 0 });
});
