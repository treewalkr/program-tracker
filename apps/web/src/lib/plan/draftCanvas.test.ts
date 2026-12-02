import { describe, expect, test } from "bun:test";
import type { AiDraftDto } from "$lib/api/types";
import { changedWeeks, dayShort, draftExercise, groupChanges, nextSessionName, planStrip, rowKeys, startingSets, weekStatus } from "./draftCanvas";

const set = (n: number, reps = 5) => ({ setNumber: n, reps, setType: "working" as const });
const ex = (name: string, extra: Record<string, unknown> = {}) => ({ exerciseName: name, prescribedSets: [set(1), set(2)], ...extra });
const session = (exercises: ReturnType<typeof ex>[], extra: Record<string, unknown> = {}) => ({ name: "Lower", exercises, ...extra });

function draft(weeks: { week: number; sessions: ReturnType<typeof session>[] }[], phasing: unknown = null): AiDraftDto {
  return { name: "Block", weeks, phasing } as unknown as AiDraftDto;
}

describe("draft canvas", () => {
  test("plan strip: scheme, sessions and their days; never a count of week directions", () => {
    const phasing = {
      phase: "accumulation",
      nextPhase: "intensification",
      weeks: [{ week: 1, directive: "base" }, { week: 2, directive: "+volume" }, { week: 3, directive: "deload" }],
    };
    const d = draft([{ week: 1, sessions: [session([ex("Squat")], { weekday: 3 }), session([ex("Bench")], { weekday: 1 })] }], phasing);
    expect(planStrip(d)).toEqual({ scheme: "Accumulation → intensification", parts: ["2 sessions", "Mon Wed"] });
    const bare = draft([{ week: 1, sessions: [session([ex("Squat")])] }]);
    expect(planStrip(bare)).toEqual({ scheme: null, parts: ["1 session", "any days"] });
  });

  test("week status: locked, bare without main work, else ready", () => {
    expect(weekStatus({ locked: true, sessions: [] })).toBe("locked");
    expect(weekStatus({ sessions: [{ exercises: [ex("Squat")] }] })).toBe("ready");
    expect(weekStatus({ sessions: [{ exercises: [ex("Hip opener", { block: "prep" })] }] })).toBe("bare");
    expect(weekStatus({ sessions: [{ kind: "cardio", exercises: [] }] })).toBe("ready");
  });

  test("changed weeks: the weeks whose content differs from the version before", () => {
    const before = draft([
      { week: 1, sessions: [session([ex("Squat")])] },
      { week: 2, sessions: [session([ex("Squat")])] },
    ]);
    const after = draft([
      { week: 1, sessions: [session([ex("Squat")])] },
      { week: 2, sessions: [session([ex("Front Squat")])] },
    ]);
    expect([...changedWeeks(before, after)]).toEqual([2]);
    expect(changedWeeks(null, after).size).toBe(0);
  });

  test("row keys: a letter per exercise, A1/A2 inside a superset", () => {
    expect(rowKeys([{}, { group: "g" }, { group: "g" }, {}])).toEqual(["A", "B1", "B2", "C"]);
  });

  test("an added exercise starts at 3 sets in main work and 2 easy sets in prep", () => {
    expect(startingSets("main")).toHaveLength(3);
    expect(startingSets("prep").map((s) => s.reps)).toEqual([10, 10]);
    expect(draftExercise({ id: "", name: "New Lift" }, "main")).not.toHaveProperty("exerciseId");
    expect(draftExercise({ id: "x1", name: "Squat" }, "main").exerciseId).toBe("x1");
  });

  test("day labels and the next session's tag", () => {
    expect(dayShort(1)).toBe("Mon");
    expect(dayShort(null)).toBe("Any day");
    expect(nextSessionName([{ kind: "exercises" }, { kind: "cardio" }], "exercises")).toBe("Session 2");
    expect(nextSessionName([{ kind: "exercises" }, { kind: "cardio" }], "cardio")).toBe("Cardio 2");
  });
});

describe("group changes", () => {
  test("a superset made or broken counts as a change; the same groups re-lettered don't", () => {
    const flat = { sessions: [{ exercises: [ex("Squat"), ex("Row"), ex("Curl")] }] };
    const paired = { sessions: [{ exercises: [ex("Squat", { group: "A" }), ex("Row", { group: "A" }), ex("Curl")] }] };
    const relettered = { sessions: [{ exercises: [ex("Squat", { group: "B" }), ex("Row", { group: "B" }), ex("Curl")] }] };
    expect(groupChanges(flat, paired, ["Session 1"])).toEqual(["superset in Session 1: Row + Squat"]);
    expect(groupChanges(paired, flat, ["Session 1"])).toEqual(["ungrouped in Session 1: Row + Squat"]);
    expect(groupChanges(paired, relettered)).toEqual([]);
  });
});
