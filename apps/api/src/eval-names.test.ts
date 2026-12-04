import { describe, expect, test } from "bun:test";
import { nameUnresolvedExercises } from "./lib/eval-scrub";

const RAW = "817380ff-84de-470a-8264-703f1c39cc3f";

describe("eval:freeze names exercises loadContext left as ids", () => {
  test("a previous-program exercise shown as its id gets a name, in sessions and routines", () => {
    const prev = {
      name: "Old block",
      sessions: [{ name: "Day 1", exercises: [{ name: RAW, sets: ["10 reps"] }, { name: "Goblet Squat", sets: [] }] }],
      routines: [{ week: 2, rotation: "B", sessions: [{ name: "Day B", exercises: [{ name: RAW, sets: [] }] }] }],
    };
    const { value, named } = nameUnresolvedExercises(prev, (id) => (id === RAW ? "Cable Face Pull" : undefined));
    expect(value.sessions[0].exercises.map((e) => e.name)).toEqual(["Cable Face Pull", "Goblet Squat"]);
    expect(value.routines[0].sessions[0].exercises[0].name).toBe("Cable Face Pull");
    expect(value.sessions[0].exercises[0].sets).toEqual(["10 reps"]);
    expect(named).toEqual([RAW]);
    expect(prev.sessions[0].exercises[0].name).toBe(RAW);
  });

  test("an id nobody knows stays, and no previous program is fine", () => {
    const prev = { name: "Old", sessions: [{ name: "D", exercises: [{ name: RAW }] }] };
    expect(nameUnresolvedExercises(prev, () => undefined)).toEqual({ value: prev, named: [] });
    expect(nameUnresolvedExercises(null, () => "x")).toEqual({ value: null, named: [] });
  });
});
