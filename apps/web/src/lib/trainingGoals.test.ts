import { describe, expect, test } from "bun:test";
import type { TrainingGoalDto } from "$lib/api/types";
import { GOAL_ARCHIVED, GOAL_GONE, goalNameRefusal, goalOptions, keptGoal, nextBlockGoal } from "./trainingGoals";

const goal = (id: string, name: string, over: Partial<TrainingGoalDto> = {}): TrainingGoalDto => ({ id, name, presetKey: null, archivedAt: null, usedIn: 0, ...over });
const goals = [
  goal("p", "Power", { presetKey: "power" }),
  goal("b", "Balance", { presetKey: "balance", archivedAt: "2026-12-01T00:00:00Z" }),
  goal("r", "Return to running"),
  goal("o", "Old one", { archivedAt: "2026-12-01T00:00:00Z" }),
];

describe("goalOptions", () => {
  test("No goal, then the presets, then the trainer's own; archived goals are left out", () => {
    expect(goalOptions(goals, null)).toEqual([
      { value: "", label: "No goal" },
      { value: "p", label: "Power", group: "Presets" },
      { value: "r", label: "Return to running", group: "Your goals" },
    ]);
  });

  test("an archived goal still shows, tagged, while it is the one picked", () => {
    expect(goalOptions(goals, "o").find((o) => o.value === "o")).toEqual({ value: "o", label: "Old one", group: "Your goals", tag: "Archived" });
    expect(goalOptions(goals, "o").some((o) => o.value === "b")).toBe(false);
  });

  test("a goal the list doesn't have reads by the name the program keeps", () => {
    expect(goalOptions([], "x", "Hypertrophy")).toEqual([{ value: "", label: "No goal" }, { value: "x", label: "Hypertrophy" }]);
  });
});

describe("goalNameRefusal", () => {
  test("a new name is fine; a taken, archived, empty or too long one says why", () => {
    expect(goalNameRefusal(goals, " Marathon  prep ")).toBeNull();
    expect(goalNameRefusal(goals, "x".repeat(40))).toBeNull();
    expect(goalNameRefusal(goals, "power")).toBe("“Power” is already a goal.");
    expect(goalNameRefusal(goals, "OLD  one")).toBe("“Old one” is archived. Restore it under Manage goals.");
    expect(goalNameRefusal(goals, "  ")).toBe("Type a name for the goal.");
    expect(goalNameRefusal(goals, "x".repeat(41))).toBe("A goal name is at most 40 characters.");
  });
});

describe("nextBlockGoal", () => {
  test("the current block's goal, unless it is archived, gone or never set", () => {
    expect(nextBlockGoal(goals, { goalId: "p" })).toBe("p");
    for (const current of [{ goalId: "o" }, { goalId: "gone" }, { goalId: null }, {}, null]) expect(nextBlockGoal(goals, current)).toBeNull();
    expect(nextBlockGoal(null, { goalId: "p" })).toBeNull();
  });
});

describe("keptGoal", () => {
  test("a goal deleted or archived since is cleared, and said so", () => {
    expect(keptGoal("gone", goals)).toEqual({ goalId: null, notice: GOAL_GONE });
    expect(keptGoal("o", goals)).toEqual({ goalId: null, notice: GOAL_ARCHIVED });
  });

  test("a live goal stays; an old draft without the field has no goal; goals that didn't load clear nothing", () => {
    expect(keptGoal("r", goals)).toEqual({ goalId: "r", notice: null });
    expect(keptGoal(undefined, goals)).toEqual({ goalId: null, notice: null });
    expect(keptGoal(null, goals)).toEqual({ goalId: null, notice: null });
    expect(keptGoal("gone", null)).toEqual({ goalId: "gone", notice: null });
  });
});
