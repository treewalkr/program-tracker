import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { AiProgramDraft } from "@pt/shared";
import { mockBlockDraft, mockFillDraft } from "./ai/mock";
import { blockEvalCell, evalBlocks, scoreDraft, scorePasses } from "./lib/eval-blocks";
import { lockedDraftWeeks, loadFixtures } from "./lib/eval-fixture";
import { completeFill } from "./lib/fill";

const suite = loadFixtures(join(import.meta.dir, "__fixtures__", "eval-synthetic"));
const fixture = (id: string) => suite.fixtures.find((f) => f.id === id)!;

describe("scoreDraft", () => {
  const ab = fixture("b6-ab");
  const same = fixture("b6-same");
  const fill = fixture("fill-ab");
  const abDraft = () => mockBlockDraft({ plannedWeeks: 6, alternate: true });
  const fillDraft = () => {
    const locked = lockedDraftWeeks(fill);
    const ai = mockFillDraft(locked, { plannedWeeks: 6, alternate: true, lockedWeeks: fill.block.lockedWeeks!, phasing: fill.fill!.plan });
    return completeFill(ai, { name: fill.fill!.programName, phasing: fill.fill!.plan }, locked);
  };

  test("a good draft passes every check", () => {
    for (const [d, f] of [[abDraft(), ab], [mockBlockDraft({ plannedWeeks: 6 }), same], [fillDraft(), fill]] as const) {
      const s = scoreDraft(d, f, suite.catalog);
      expect(s).toMatchObject({ weeksOk: true, rotationOk: true, jumps: 0, ruleBroken: 0 });
      expect(scorePasses(s)).toBe(true);
    }
    expect(scoreDraft(fillDraft(), fill).lockedOk).toBe(true);
    expect(scoreDraft(abDraft(), ab).abDiffer).toBeGreaterThan(0);
    expect(scoreDraft(mockBlockDraft({ plannedWeeks: 6 }), same).abDiffer).toBeNull();
  });

  test("a wrong A/B letter fails rotation", () => {
    const d = abDraft();
    d.weeks[1].rotation = "A";
    const s = scoreDraft(d, ab);
    expect(s.rotationOk).toBe(false);
    expect(scorePasses(s)).toBe(false);
  });

  test("letters on a same-every-week block fail rotation", () => {
    expect(scoreDraft(abDraft(), same).rotationOk).toBe(false);
  });

  test("a missing week fails weeks", () => {
    const d = abDraft();
    d.weeks = d.weeks.filter((w) => w.week !== 6);
    const s = scoreDraft(d, ab);
    expect([s.weeksOk, s.detail.weeks]).toEqual([false, "5/6"]);
    expect(scorePasses(s)).toBe(false);
  });

  test("B repeating A counts no difference and fails", () => {
    const d = abDraft();
    d.weeks = d.weeks.map((w) => ({ ...w, sessions: structuredClone(d.weeks[0].sessions) }));
    const s = scoreDraft(d, ab);
    expect(s.abDiffer).toBe(0);
    expect(scorePasses(s)).toBe(false);
  });

  test("a +20 kg jump between same-letter weeks is counted", () => {
    const d = abDraft();
    const squat = d.weeks[2].sessions[0].exercises.find((e) => e.exerciseName === "Back Squat")!;
    squat.prescribedSets = squat.prescribedSets.map((p) => ({ ...p, targetWeightKg: (p.targetWeightKg ?? 0) + 20 }));
    const s = scoreDraft(d, ab);
    expect(s.jumps).toBe(1);
    expect(s.detail.jumps[0]).toMatch(/^W1→W3 Back Squat 102\.5→125 kg$/);
  });

  // Plumbing only: a real run scores completeFill's output, which restores the trainer's weeks, so this can't happen there.
  test("a changed trainer's week fails lockedOk (plumbing: a hand-built draft)", () => {
    const d = fillDraft();
    d.weeks[0].sessions[0].exercises[0].prescribedSets[0].reps = 12;
    const s = scoreDraft(d, fill);
    expect(s.lockedOk).toBe(false);
    expect(scorePasses(s)).toBe(false);
  });

  test("ids resolve to catalog names", () => {
    const d = abDraft();
    const e = d.weeks[0].sessions[0].exercises[0];
    delete e.exerciseName;
    e.exerciseId = suite.catalog[0].id;
    expect(scoreDraft(d, ab, suite.catalog).detail.a).toContain(suite.catalog[0].name.toLowerCase());
  });
});

const sets = (n: number) => Array.from({ length: n }, (_, i) => ({ setNumber: i + 1, type: "working" as const, reps: 5, amrap: false }));
const ex = (exerciseName: string, role: string, block?: "prep") => ({ exerciseName, role, prescribedSets: sets(2), ...(block ? { block } : {}) });

describe("evalBlocks", () => {
  test("counts prep apart, checks one Primary in main, lists the spot-check", () => {
    const draft = {
      name: "B",
      rationale: "",
      clientSummary: "",
      weeks: [
        {
          week: 1,
          sessions: [
            { name: "Lower", kind: "exercises", exercises: [ex("Hip CARs", "mobility", "prep"), ex("Squat jump", "primary", "prep"), ex("Back Squat", "primary")] },
            { name: "Upper", kind: "exercises", exercises: [ex("Bench", "strength")] },
            { name: "Run", kind: "cardio", exercises: [] },
          ],
        },
      ],
    } as unknown as AiProgramDraft;
    const b = evalBlocks(draft);
    expect(b).toMatchObject({ withPrep: 1, sessions: 2, prepItems: 2, prepSets: 4, primaryOff: ["W1 Upper (0)"], primaryInPrep: ["W1 Lower"], ruleBroken: [] });
    expect(b.spotCheck).toEqual(["W1 Lower: Hip CARs, Squat jump → Back Squat"]);
    expect(blockEvalCell(b)).toBe("1/2 sessions · 2 items · 1 Primary off · 1 Primary in prep");
  });
});
