import { describe, expect, test } from "bun:test";
import type { ProgramWeek } from "@pt/shared";
import { addProgramWeek, logChecks, removeProgramWeek, removeWeekRefusal } from "./programEditing";

const wk = (week: number, name: string, rotation?: "A" | "B") =>
  ({ week, ...(rotation ? { rotation } : {}), sessions: [{ id: `s${week}`, name, seq: 1, order: 0, kind: "exercises", weekday: 1, exercises: [] }] }) as unknown as ProgramWeek;
const plan = (dirs: string[]) => ({ plannedWeeks: dirs.length, phase: "accumulation", weeks: dirs.map((directive, i) => ({ week: i + 1, directive })) }) as never;

test("a week whose session was noted as not done stays protected, but its tab counts nothing logged", () => {
  const skipped = { id: "l1", kind: "exercises", sets: [], flags: [{ kind: "skipped" }] };
  const done = { id: "l2", kind: "exercises", sets: [{}], flags: null };
  const weeks = [wk(1, "A"), wk(2, "B")];
  const checks = logChecks(() => ({ bySession: new Map([["s1", [skipped]], ["s2", [done, skipped]]]), otherByWeek: new Map(), total: 3 }) as never, () => weeks);
  expect(weeks.map((w, i) => checks.weekLogCount(w, i))).toEqual([0, 1]);
  expect(weeks.map((w) => checks.hasLogs(w.week))).toEqual([true, true]);
});

describe("program weeks: add and remove", () => {
  test("add copies the last week that isn't a deload, and its block-plan line", () => {
    const doc = { weeks: [wk(1, "A"), wk(2, "B"), wk(3, "Deload")], phasing: plan(["base", "+volume", "deload"]) };
    const r = addProgramWeek(doc, (w) => w === 3)!;
    expect(r.from).toBe(2);
    expect(r.weeks.map((w) => [w.week, w.sessions[0].name])).toEqual([[1, "A"], [2, "B"], [3, "Deload"], [4, "B"]]);
    expect(r.weeks[3].sessions[0].id).not.toBe("s2");
    expect(r.phasing?.plannedWeeks).toBe(4);
    expect(r.phasing?.weeks?.map((w) => [w.week, w.directive])).toEqual([[1, "base"], [2, "+volume"], [3, "deload"], [4, "+volume"]]);
  });

  test("with A/B weeks, add copies the last week of its own letter", () => {
    const r = addProgramWeek({ weeks: [wk(1, "A1", "A"), wk(2, "B1", "B"), wk(3, "A2", "A"), wk(4, "B2", "B")], phasing: null }, () => false)!;
    expect([r.weeks[4].rotation, r.weeks[4].sessions[0].name, r.from]).toEqual(["A", "A2", 3]);
  });

  test("remove moves the later weeks and their plan lines up; refusals name why", () => {
    const doc = { weeks: [wk(1, "A"), wk(2, "B"), wk(3, "C"), wk(4, "D")], phasing: plan(["base", "+volume", "+intensity", "deload"]) };
    const r = removeProgramWeek(doc, 2);
    expect(r.weeks.map((w) => [w.week, w.sessions[0].name])).toEqual([[1, "A"], [2, "C"], [3, "D"]]);
    expect(r.phasing?.weeks?.map((w) => [w.week, w.directive])).toEqual([[1, "base"], [2, "+intensity"], [3, "deload"]]);
    expect(r.phasing?.plannedWeeks).toBe(3);
    expect(removeWeekRefusal(doc.weeks, 3, (w) => w === 1)).toBeNull();
    expect(removeWeekRefusal(doc.weeks, 1, (w) => w === 1)).toBe("Week 1 has logs, so it stays.");
    expect(removeWeekRefusal([wk(1, "A")], 1, () => false)).toBe("A program needs at least one week.");
  });

  test("with A/B weeks, only the last week can go: a middle one would swap the letters after it", () => {
    const ab = [wk(1, "A1", "A"), wk(2, "B1", "B"), wk(3, "A2", "A"), wk(4, "B2", "B")];
    expect(removeWeekRefusal(ab, 2, () => false)).toBe("This block alternates A/B weeks, so only the last week (4) can be removed.");
    expect(removeWeekRefusal(ab, 1, () => false)).toBe("This block alternates A/B weeks, so only the last week (4) can be removed.");
    expect(removeWeekRefusal(ab, 4, () => false)).toBeNull();
    expect(removeProgramWeek({ weeks: ab, phasing: null }, 4).weeks.map((w) => [w.week, w.rotation])).toEqual([[1, "A"], [2, "B"], [3, "A"]]);
  });
});
