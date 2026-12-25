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

  test("control and invisible characters never survive: line breaks become a space, the rest go", () => {
    expect(normalizeGoalName("Fat\u0085loss")).toBe("Fat loss");
    expect(normalizeGoalName("Fat\u2028loss\u2029\u000b")).toBe("Fat loss");
    expect(normalizeGoalName("\u001b[31mPower\u0000\u0007\u007f\u009b")).toBe("[31mPower");
    // zero-width space, bidi override, byte-order mark, tag letters
    expect(normalizeGoalName("Po\u200bwer\u202e\ufeff\u{e0041}")).toBe("Power");
    for (const nothing of ["\u001b", "\u200b \u0085", "\u200d\u200c"]) expect(normalizeGoalName(nothing)).toBe("");
    for (let c = 0; c < 0xa0; c++) expect(normalizeGoalName(`a${String.fromCharCode(c)}b`)).not.toMatch(/\p{Cc}/u);
  });

  test("Thai, accents and joined emoji are kept as typed", () => {
    for (const name of ["ลดไขมัน ให้ได้ 5 กก.", "Récupération", "Run 👩‍🚀"]) expect(normalizeGoalName(name)).toBe(name);
  });
});
