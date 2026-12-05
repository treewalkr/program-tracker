import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { loadFixtures } from "./lib/eval-fixture";
import { dateWarnings, freeTextLines, reviewReport } from "./lib/eval-review";
import { nameClashes } from "./lib/eval-scrub";

const suite = loadFixtures(join(import.meta.dir, "__fixtures__", "eval-synthetic"));

describe("eval:freeze review printout", () => {
  test("every free-text field shows, whatever key it sits under; ids and enum values don't", () => {
    const f = structuredClone(suite.fixtures.find((x) => x.id === "b6-same")!);
    Object.assign(f.context.client, { experience: "returning after a long break", nickname: "Invented Nick" });
    f.context.examples = [{ programId: "00000000-0000-4000-8000-000000000999", name: "Example Strength", goal: "strength", sessions: [{ name: "Day 1", exercises: [{ name: "Goblet Squat", sets: ["8 reps @ RPE 7"] }] }] }];
    Object.assign(f.context.previousProgram!, { routines: [{ week: 2, rotation: "B", sessions: [{ name: "Routine B day", kind: "cardio", exercises: [] }] }] });
    const lines = reviewReport([f], suite.catalog).join("\n");
    for (const want of [
      "context.client.goals: Get stronger",
      "context.client.limitations: Left knee",
      "context.client.experience: returning after a long break",
      "context.client.nickname: Invented Nick",
      "context.examples[0].name: Example Strength",
      "context.examples[0].sessions[0].exercises[0].sets[0]: 8 reps @ RPE 7",
      "context.previousProgram.routines[0].sessions[0].name: Routine B day",
      "context.coachingRules[0].text: Never more than 3 working sets",
      "context.sessionTypes[0].name: Strength",
      "context.learnedPreferences: Prefers barbell",
      "client numbers: sessionsPerWeek 2",
      "trainer-made (trainer-1): Sled Push Intervals",
      "note on Back Squat: Brace before each rep.",
      "training log:",
    ])
      expect(lines).toContain(want);
    expect(lines).not.toContain("00000000-0000-4000-8000-000000000999");
    expect(lines).not.toMatch(/: primary$/m);
  });

  test("repeated text shows once with a count; catalog exercise names are skipped", () => {
    const lines = freeTextLines({ a: "same note", b: ["same note", "Back Squat", "exercises"] }, { skip: new Set(["Back Squat"]) });
    expect(lines).toEqual(["a: same note  (×2)"]);
  });

  test("a lone lowercase word, a handle or a dotted date still prints; ids and enum values don't", () => {
    const lines = freeTextLines({ a: "somchai", b: "jdoe_77", c: "12.03.2025", d: "accessory", e: "00000000-0000-4000-8000-000000000007", f: "label:00000000-0000-4000-8000-000000000008", g: "B" });
    expect(lines).toEqual(["a: somchai", "b: jdoe_77", "c: 12.03.2025"]);
    const f = structuredClone(suite.fixtures.find((x) => x.id === "b6-same")!);
    f.context.client.limitations = "12.03.2025";
    expect(reviewReport([f], suite.catalog)).toContain("WARN b6-same: date not shifted — day/month/year: 12.03.2025");
  });

  test("loose name matches the scrub left in place show as WARN lines", () => {
    const lines = reviewReport([], suite.catalog, { looseNames: ["«ice the knee after»"] });
    expect(lines).toContain("WARN a name part matched loosely and was NOT replaced (lowercase, run-together or 2-letter) — check it: «ice the knee after»");
  });

  test("dates the scrub can't shift are flagged", () => {
    expect(dateWarnings("seen 12/03/2025, again 3.4.68; ปี 2568; 3 Nov and Nov 3; 5 ม.ค. 2568")).toEqual([
      "day/month/year: 12/03/2025",
      "day/month/year: 3.4.68",
      "Buddhist-era year: 2568",
      "Buddhist-era year: 2568",
      "month name: 3 Nov",
      "month name: Nov 3",
      "Thai month: 5 ม.ค. 2568",
    ]);
    expect(dateWarnings("2026-01-05 Session 1: 60×8@7, energy 7/10")).toEqual([]);
  });

  test("WARN lines: training-word name parts, ids standing in for names, unshifted dates", () => {
    const f = structuredClone(suite.fixtures.find((x) => x.id === "b6-same")!);
    f.context.previousProgram!.sessions[0].exercises[0].name = "00000000-0000-4000-8000-000000000568";
    f.context.client.limitations = "knee tweak on 12/03/2025";
    const lines = reviewReport([f], suite.catalog, { nameClashes: nameClashes([{ real: "Max Power" }]) });
    expect(lines.filter((l) => l.startsWith("WARN"))).toEqual([
      'WARN a real name part is also a training word and was NOT replaced: "Max" — check the text for it',
      "WARN b6-same: date not shifted — day/month/year: 12/03/2025",
      "WARN b6-same: an id stands where an exercise name should be (00000000-0000-4000-8000-000000000568) — the exercise is missing from the catalog",
    ]);
  });
});
