import { describe, expect, test } from "bun:test";
import { phasingToRows, rowsToPhasing, rowsToWeekPlans, weekPlansToRows, type PhasingRow } from "./phasing";
import { SCHEME_PRESETS } from "@pt/shared";
import type { ProgramPhasingDto } from "./api/types";

describe("phasing", () => {
  test("phasingToRows / rowsToPhasing round-trip", () => {
    const original: ProgramPhasingDto = {
      plannedWeeks: 4,
      phase: "accumulation",
      nextPhase: "intensification",
      weeks: [
        { week: 1, directive: "base" },
        { week: 2, directive: "+volume", target: { metric: "overall_volume", deltaPercent: 5 } },
        { week: 3, directive: "+intensity", target: { metric: "intensity", deltaPercent: 2.5 } },
        { week: 4, directive: "deload" },
      ],
    };

    const rows = phasingToRows(original);
    expect(rows).toEqual([
      { directive: "base", metric: "", deltaPercent: null },
      { directive: "+volume", metric: "overall_volume", deltaPercent: 5 },
      { directive: "+intensity", metric: "intensity", deltaPercent: 2.5 },
      { directive: "deload", metric: "", deltaPercent: null },
    ]);

    const reconstructed = rowsToPhasing(rows, "accumulation", "intensification", 4);
    expect(reconstructed).toEqual(original);

    // Target omitted when metric === ""
    const targetOmittedRows: PhasingRow[] = [
      { directive: "base", metric: "", deltaPercent: 10 }, // deltaPercent ignored when metric is ""
    ];
    const targetOmittedPhasing = rowsToPhasing(targetOmittedRows, "base phase", "", 1);
    expect(targetOmittedPhasing?.weeks?.[0].target).toBeUndefined();

    // plannedWeeks = max(rows.length, weeksCount)
    const longProgramPhasing = rowsToPhasing(rows, "accumulation", "", 6);
    expect(longProgramPhasing?.plannedWeeks).toBe(6);

    const longRowsPhasing = rowsToPhasing(
      [...rows, { directive: "base", metric: "", deltaPercent: null }, { directive: "base", metric: "", deltaPercent: null }, { directive: "base", metric: "", deltaPercent: null }],
      "accumulation",
      "",
      4
    );
    expect(longRowsPhasing?.plannedWeeks).toBe(7);

    // phasingToRows(null) -> []
    expect(phasingToRows(null)).toEqual([]);
  });
});

import { progressionPreview } from "./phasing";
import type { ProgramWeekDto } from "./api/types";

test("clearing the phase name keeps the plan, under the hand-built draft's default name", () => {
  const rows: PhasingRow[] = [
    { directive: "base", metric: "", deltaPercent: null, note: "Learn the lifts" },
    { directive: "deload", metric: "", deltaPercent: null },
  ];
  for (const blank of ["", "   "]) {
    expect(rowsToPhasing(rows, blank, "", 2)).toEqual({
      plannedWeeks: 2,
      phase: "block",
      nextPhase: null,
      weeks: [{ week: 1, directive: "base", note: "Learn the lifts" }, { week: 2, directive: "deload" }],
    });
  }
});

describe("progression rules (F23)", () => {
  test("rows carry a week's progression rule and round-trip it; incomplete rules drop", () => {
    const p: ProgramPhasingDto = {
      plannedWeeks: 2,
      phase: "acc",
      nextPhase: null,
      weeks: [{ week: 1, directive: "base" }, { week: 2, directive: "+intensity", progression: { kind: "kg", amount: 2.5 } }],
    };
    const rows = phasingToRows(p);
    expect(rows[1]).toMatchObject({ progKind: "kg", progAmount: 2.5 });
    expect(rowsToPhasing(rows, "acc", "", 2)).toEqual(p);
    const partial = [rows[0], { ...rows[1], progAmount: null }];
    expect(rowsToPhasing(partial, "acc", "", 2)?.weeks?.[1].progression).toBeUndefined();
    const zero = [rows[0], { ...rows[1], progAmount: 0 }];
    expect(rowsToPhasing(zero, "acc", "", 2)?.weeks?.[1].progression).toBeUndefined();
  });

  test("progressionPreview: what each generated week changes vs the saved one, and its planned volume", () => {
    const w1: ProgramWeekDto = {
      week: 1,
      sessions: [
        { id: "s1", name: "Lower", seq: 1, order: 0, kind: "exercises", exercises: [
          { id: "e1", exerciseId: "sq", exerciseName: "Squat", order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false, targetWeightKg: 100 }] },
        ] },
      ],
    };
    const w2 = { ...structuredClone(w1), week: 2 };
    const phasing: ProgramPhasingDto = {
      plannedWeeks: 3,
      phase: "acc",
      weeks: [
        { week: 1, directive: "base" },
        { week: 2, directive: "+intensity", progression: { kind: "kg", amount: 2.5 } },
        { week: 3, directive: "+intensity", progression: { kind: "kg", amount: 2.5 } },
      ],
    };
    const { weeks, rows } = progressionPreview([w1, w2], phasing, null);
    expect(weeks).toHaveLength(3);
    expect(rows.map((r) => [r.week, r.rule, r.isNew, r.planned])).toEqual([
      [2, "+2.5 kg", false, 513],
      [3, "+2.5 kg", true, 525],
    ]);
    expect(rows[0].changes.map((c) => [c.exercise, c.from, c.to])).toEqual([["Squat", "100 kg", "102.5 kg"]]);
    expect(rows[1].changes).toEqual([]);
  });

  test("progressionPreview leaves logged weeks alone and says which weeks it writes", () => {
    const wk = (week: number): ProgramWeekDto => ({
      week,
      sessions: [
        { id: `s${week}`, name: "Lower", seq: 1, order: 0, kind: "exercises", exercises: [
          { id: `e${week}`, exerciseId: "sq", exerciseName: "Squat", order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false, targetWeightKg: 100 }] },
        ] },
      ],
    });
    const rule = { directive: "+intensity" as const, progression: { kind: "kg" as const, amount: 2.5 } };
    const phasing: ProgramPhasingDto = { plannedWeeks: 4, phase: "acc", weeks: [{ week: 1, directive: "base" }, { week: 2, ...rule }, { week: 3, ...rule }, { week: 4, ...rule }] };
    const saved = [1, 2, 3, 4].map(wk);
    const p = progressionPreview(saved, phasing, null, (w) => w <= 2);
    expect(p.weeks[1]).toEqual(saved[1]);
    expect(p.rows.map((r) => [r.week, r.rule, r.changes.length])).toEqual([[2, "kept: has logs", 0], [3, "+2.5 kg", 1], [4, "+2.5 kg", 1]]);
    expect(p.logged).toEqual([2]);
    expect(p.written).toEqual([3, 4]);
    expect(progressionPreview(saved, phasing, null).written).toEqual([2, 3, 4]);
  });

  test("progressionPreview on A/B weeks labels the first B week as kept", () => {
    const w1: ProgramWeekDto = {
      week: 1,
      rotation: "A",
      sessions: [
        { id: "s1", name: "Lower", seq: 1, order: 0, kind: "exercises", exercises: [
          { id: "e1", exerciseId: "sq", exerciseName: "Squat", order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false, targetWeightKg: 100 }] },
        ] },
      ],
    };
    const w2: ProgramWeekDto = { ...structuredClone(w1), week: 2, rotation: "B" };
    w2.sessions[0].exercises[0] = { ...w2.sessions[0].exercises[0], exerciseId: "bp", exerciseName: "Bench" };
    const phasing: ProgramPhasingDto = {
      plannedWeeks: 4,
      phase: "acc",
      weeks: [
        { week: 1, directive: "base" },
        { week: 2, directive: "+intensity", progression: { kind: "kg", amount: 2.5 } },
        { week: 3, directive: "+intensity", progression: { kind: "kg", amount: 2.5 } },
        { week: 4, directive: "base" },
      ],
    };
    const { weeks, rows } = progressionPreview([w1, w2], phasing, null);
    expect(rows.map((r) => [r.week, r.rule])).toEqual([
      [2, "first B week, kept"],
      [3, "+2.5 kg"],
      [4, "copy of the last B week"],
    ]);
    expect(rows[0].changes).toEqual([]);
    expect(weeks[3].sessions[0].exercises[0].exerciseName).toBe("Bench");
  });

  test("weekPlansToRows / rowsToWeekPlans round-trip every preset, notes and rules included", () => {
    for (const p of SCHEME_PRESETS) expect(rowsToWeekPlans(weekPlansToRows(p.weeks))).toEqual(p.weeks);
  });

  test("rowsToWeekPlans drops blank notes, zero rules and targets without a number; rounds sets", () => {
    const rows: PhasingRow[] = [
      { directive: "base", metric: "", deltaPercent: null, note: "  " },
      { directive: "+volume", metric: "overall_volume", deltaPercent: null, progKind: "sets", progAmount: 1.4, note: " RPE 8 " },
      { directive: "+intensity", metric: "", deltaPercent: null, progKind: "kg", progAmount: 0 },
    ];
    expect(rowsToWeekPlans(rows)).toEqual([
      { week: 1, directive: "base" },
      { week: 2, directive: "+volume", progression: { kind: "sets", amount: 1 }, note: "RPE 8" },
      { week: 3, directive: "+intensity" },
    ]);
  });
});
