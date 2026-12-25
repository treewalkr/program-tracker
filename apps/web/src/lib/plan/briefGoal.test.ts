import { describe, expect, test } from "bun:test";
import { retryGoal } from "$lib/trainingGoals";
import { briefGoalId } from "./brief";

const goals = [
  { id: "p", name: "Power", presetKey: "power", archivedAt: null, usedIn: 0 },
  { id: "o", name: "Old one", presetKey: null, archivedAt: "2026-12-01T00:00:00Z", usedIn: 1 },
];

describe("briefGoalId", () => {
  test("the picker shows the program's goal as it is now, until the trainer picks one (no goal included)", () => {
    expect([briefGoalId({}, { goalId: "a" }), briefGoalId({}, { goalId: "b" }), briefGoalId({}, null)]).toEqual(["a", "b", null]);
    expect([briefGoalId({ goalId: "p" }, { goalId: "b" }), briefGoalId({ goalId: null }, { goalId: "b" })]).toEqual(["p", null]);
  });
});

describe("retryGoal", () => {
  test("Try again sends the draft's goal, but follows the program's when it was archived or deleted since", () => {
    expect(retryGoal(goals, "p")).toBe("p");
    for (const gone of ["o", "deleted"]) expect(retryGoal(goals, gone)).toBeUndefined();
    // no goal on purpose stays none; a brief that follows stays so; an unread list changes nothing
    expect(retryGoal(goals, null)).toBeNull();
    expect(retryGoal(goals, undefined)).toBeUndefined();
    expect(retryGoal(null, "o")).toBe("o");
  });
});
