import { describe, expect, test } from "bun:test";
import { filterExamples, memberPlacement, toReuseInput } from "./examples";
import type { ProgramExampleDto } from "./api/types";
import type { ProgramWeek } from "@pt/shared";

const weeks: ProgramWeek[] = [
  {
    week: 1,
    sessions: [
      {
        id: "sess-1",
        name: "Day A",
        seq: 1,
        weekday: 1,
        order: 0,
        kind: "exercises",
        exercises: [
          {
            id: "pex-1",
            exerciseId: "ex-squat",
            order: 0,
            prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false, targetRpe: 8 }],
          },
        ],
      },
    ],
  },
];

const example: ProgramExampleDto = {
  id: "ex-1",
  programId: "pg-source",
  goal: "lean bulk",
  level: "intermediate",
  daysPerWeek: 4,
  note: null,
  createdAt: "2026-10-20T09:00:00Z",
  program: {
    id: "pg-source",
    clientId: "cl-source",
    name: "Gold Standard Block",
    description: "Built for the source client's numbers.",
    status: "active",
    version: 3,
    aiAssisted: false,
    createdFromProgramId: null,
    weeks,
    createdAt: "2026-08-01T09:00:00Z",
    activatedAt: null,
    phasing: { plannedWeeks: 4, phase: "hypertrophy", nextPhase: "deload", weeks: [{ week: 1, directive: "base" }] },
  },
};

describe("toReuseInput", () => {
  test("copies name, phasing and provenance, clones weeks, clears description", () => {
    const input = toReuseInput(example, "cl-maya");
    // no goal in the request: the server takes the example's
    expect("goalId" in input).toBe(false);

    expect(input.clientId).toBe("cl-maya");
    expect(input.name).toBe("Gold Standard Block");
    expect(input.description).toBe(null);
    expect(input.phasing).toEqual(example.program.phasing);
    expect(input.createdFromProgramId).toBe("pg-source");

    // cloned weeks: fresh ids, same structure and catalog refs
    const src = example.program.weeks[0];
    const dst = input.weeks[0];
    expect(dst.sessions[0].id).not.toBe(src.sessions[0].id);
    expect(dst.sessions[0].exercises[0].id).not.toBe(src.sessions[0].exercises[0].id);
    expect(dst.sessions[0].exercises[0].exerciseId).toBe("ex-squat");
    expect(dst.sessions[0].weekday).toBe(src.sessions[0].weekday);
    expect(dst.sessions[0].seq).toBe(src.sessions[0].seq);
    expect(input.weeks[0].week).toBe(1);
    expect(dst.sessions[0].exercises[0].prescribedSets).toEqual(
      src.sessions[0].exercises[0].prescribedSets
    );

    // source untouched
    expect(example.program.weeks[0].sessions[0].id).toBe("sess-1");
  });

  test("missing phasing reuses as null", () => {
    const bare: ProgramExampleDto = {
      ...example,
      program: { ...example.program, phasing: null },
    };
    expect(toReuseInput(bare, "cl-x").phasing).toBe(null);
  });
});

describe("toReuseInput on this member's days", () => {
  test("the sessions move from the example member's weekdays to this member's", () => {
    const input = toReuseInput(example, "cl-maya", { days: [3] });
    expect(example.program.weeks[0].sessions[0].weekday).toBe(1);
    expect(input.weeks[0].sessions[0].weekday).toBe(3);
  });
});

describe("memberPlacement: copying an example for a member", () => {
  const member = (trainingDays: number[] | null) => ({ trainingDays, cardioDays: null, longRunDay: null });

  test("a member with no training days keeps the example's own days, never every session unscheduled", () => {
    expect(memberPlacement(member([]))).toBeUndefined();
    expect(memberPlacement(member(null))).toBeUndefined();
    expect(toReuseInput(example, "cl-ploy", memberPlacement(member([]))).weeks[0].sessions[0].weekday).toBe(1);
  });

  test("a member's days place the sessions, with the catalogue's patterns for upper/lower spacing", () => {
    const patternOf = (id: string) => (id === "ex-squat" ? "knee_dominant" : null);
    const place = memberPlacement(member([3, 5]), patternOf);
    expect(place?.days).toEqual({ trainingDays: [3, 5], cardioDays: null, longRunDay: null });
    expect(place?.patternOf?.("ex-squat")).toBe("knee_dominant");
    expect(toReuseInput(example, "cl-maya", place).weeks[0].sessions[0].weekday).toBe(3);
  });
});

describe("filterExamples", () => {
  test("text matches name, goal or note; level and days narrow it", () => {
    const b = { ...example, id: "ex-2", goal: "strength", level: "beginner" as const, daysPerWeek: 3, note: "Peaks for a meet", program: { ...example.program, name: "Meet Prep" } };
    const list = [example, b];
    expect(filterExamples(list, { query: "gold" }).map((e) => e.id)).toEqual(["ex-1"]);
    expect(filterExamples(list, { query: "MEET" }).map((e) => e.id)).toEqual(["ex-2"]);
    expect(filterExamples(list, { level: "beginner" }).map((e) => e.id)).toEqual(["ex-2"]);
    expect(filterExamples(list, { days: 4 }).map((e) => e.id)).toEqual(["ex-1"]);
    expect(filterExamples(list, { query: "", level: "", days: "" })).toHaveLength(2);
  });
});
