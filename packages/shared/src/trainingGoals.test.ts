import { describe, expect, test } from "bun:test";
import { TRAINING_GOAL_NAME_MAX, TRAINING_GOAL_PRESETS, goalPresetByKey, isGoalPresetKey, normalizeGoalName } from "./trainingGoals";

describe("training goal presets", () => {
  test("nine presets with unique keys and names that fit the limit", () => {
    expect(TRAINING_GOAL_PRESETS.map((p) => p.key)).toEqual([
      "hypertrophy",
      "max_strength",
      "muscular_endurance",
      "power",
      "fat_loss",
      "aerobic_base",
      "balance",
      "functional_movement",
      "sport_performance",
    ]);
    // names are unique per trainer in any letter case, so the presets must be too
    expect(new Set(TRAINING_GOAL_PRESETS.map((p) => p.name.toLowerCase())).size).toBe(9);
    for (const p of TRAINING_GOAL_PRESETS) {
      expect(normalizeGoalName(p.name)).toBe(p.name);
      expect(p.name.length).toBeLessThanOrEqual(TRAINING_GOAL_NAME_MAX);
    }
  });

  test("lookup by key; unknown, empty and missing keys are no preset", () => {
    expect(goalPresetByKey("fat_loss")).toEqual({ key: "fat_loss", name: "Fat loss" });
    expect(isGoalPresetKey("power")).toBe(true);
    for (const key of ["Power", "", null, undefined]) {
      expect(isGoalPresetKey(key)).toBe(false);
      expect(goalPresetByKey(key)).toBeNull();
    }
  });

  test("names are trimmed and their inner whitespace collapsed", () => {
    expect(normalizeGoalName("  Return   to\nrunning ")).toBe("Return to running");
  });
});
