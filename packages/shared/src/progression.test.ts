import { describe, expect, test } from "bun:test";
import { applyProgression, progressBlock, progressionLabel, raiseLoads, WeekPlan, WeekProgression, type Phasing, type ProgramWeek } from "./index";

const set = (n: number, over: object = {}) => ({ setNumber: n, type: "working" as const, reps: 5, amrap: false, ...over });

function week1(): ProgramWeek {
  return {
    week: 1,
    sessions: [
      {
        id: "s1",
        name: "Lower",
        seq: 1,
        weekday: 1,
        order: 0,
        kind: "exercises",
        exercises: [
          { id: "e-sq", exerciseId: "sq", order: 0, prescribedSets: [set(1, { targetWeightKg: 100 }), set(2, { targetWeightKg: 100 }), set(3, { reps: 8, type: "backoff", targetWeightKg: 80 })] },
          { id: "e-dl", exerciseId: "dl", order: 1, prescribedSets: [set(1, { percent1rm: 75 }), set(2, { percent1rm: 75 })] },
          { id: "e-pl", exerciseId: "plank", order: 2, prescribedSets: [set(1, { reps: 0, durationSeconds: 30 })] },
        ],
      },
      { id: "c1", name: "Run", seq: 1, weekday: 3, order: 0, kind: "cardio", exercises: [], cardio: { modality: "Run", durationMin: 30 } },
    ],
  };
}

const plan = (weeks: WeekPlan[], plannedWeeks = weeks.length): Phasing => ({ plannedWeeks, phase: "accumulation", weeks });
const loads = (w: ProgramWeek, ex: string) =>
  w.sessions[0].exercises.find((e) => e.exerciseId === ex)!.prescribedSets.map((s) => s.targetWeightKg ?? s.percent1rm ?? null);

describe("WeekProgression", () => {
  test("+kg, +% and +sets; sets must be whole and nothing is 0", () => {
    expect(WeekProgression.parse({ kind: "kg", amount: 2.5 })).toEqual({ kind: "kg", amount: 2.5 });
    expect(() => WeekProgression.parse({ kind: "sets", amount: 1.5 })).toThrow();
    expect(() => WeekProgression.parse({ kind: "kg", amount: 0 })).toThrow();
    expect(WeekPlan.parse({ week: 2, directive: "+intensity", progression: { kind: "percent", amount: 2.5 } }).progression?.kind).toBe("percent");
  });

  test("labels read like a coach writes them", () => {
    expect(progressionLabel({ kind: "kg", amount: 2.5 })).toBe("+2.5 kg");
    expect(progressionLabel({ kind: "percent", amount: -5 })).toBe("−5% 1RM");
    expect(progressionLabel({ kind: "sets", amount: 1 })).toBe("+1 set");
    expect(progressionLabel({ kind: "sets", amount: 2 })).toBe("+2 sets");
  });
});

describe("applyProgression", () => {
  test("+kg adds to every kg target week on week; %1RM-only and timed sets stay", () => {
    const out = applyProgression([week1()], plan([
      { week: 1, directive: "base" },
      { week: 2, directive: "+intensity", progression: { kind: "kg", amount: 2.5 } },
      { week: 3, directive: "+intensity", progression: { kind: "kg", amount: 2.5 } },
    ]));
    expect(out.map((w) => w.week)).toEqual([1, 2, 3]);
    expect(loads(out[1], "sq")).toEqual([102.5, 102.5, 82.5]);
    expect(loads(out[2], "sq")).toEqual([105, 105, 85]);
    expect(loads(out[2], "dl")).toEqual([75, 75]);
    expect(out[2].sessions[0].exercises[2].prescribedSets[0].durationSeconds).toBe(30);
    expect(out[2].sessions[1].cardio?.durationMin).toBe(30);
  });

  test("derived weeks deep-copy cardio intervals (no shared nested objects)", () => {
    const w1 = week1();
    w1.sessions[1].cardio!.intervals = [{ id: "i1", type: "work", repeat: 4, durationSec: 180, recovery: { type: "passive_recovery", durationSec: 60 } }];
    const out = applyProgression([w1], plan([{ week: 1, directive: "base" }, { week: 2, directive: "base" }]));
    const iv1 = out[0].sessions[1].cardio!.intervals!;
    const iv2 = out[1].sessions[1].cardio!.intervals!;
    expect(iv2).toEqual(iv1);
    expect(iv2).not.toBe(iv1);
    expect(iv2[0].recovery).not.toBe(iv1[0].recovery);
  });

  test("+% adds points to %1RM targets and scales kg targets (to 0.5 kg)", () => {
    const out = applyProgression([week1()], plan([{ week: 1, directive: "base" }, { week: 2, directive: "+intensity", progression: { kind: "percent", amount: 2.5 } }]));
    expect(loads(out[1], "dl")).toEqual([77.5, 77.5]);
    expect(loads(out[1], "sq")).toEqual([102.5, 102.5, 82]);
  });

  test("+sets copies the last working set before the back-offs, renumbered (timed holds too)", () => {
    const out = applyProgression([week1()], plan([{ week: 1, directive: "base" }, { week: 2, directive: "+volume", progression: { kind: "sets", amount: 1 } }]));
    const sq = out[1].sessions[0].exercises[0].prescribedSets;
    expect(sq.map((s) => [s.setNumber, s.type, s.reps])).toEqual([[1, "working", 5], [2, "working", 5], [3, "working", 5], [4, "backoff", 8]]);
    expect(out[1].sessions[0].exercises[2].prescribedSets).toHaveLength(2);
  });

  test("-sets never drops below one working set", () => {
    const out = applyProgression([week1()], plan([{ week: 1, directive: "base" }, { week: 2, directive: "deload", progression: { kind: "sets", amount: -5 } }]));
    expect(out[1].sessions[0].exercises[0].prescribedSets.map((s) => s.type)).toEqual(["working", "backoff"]);
  });

  test("a week without a rule copies the week before; W1 is never touched", () => {
    const w1 = week1();
    const out = applyProgression([w1], plan([{ week: 1, directive: "base", progression: { kind: "kg", amount: 10 } }, { week: 2, directive: "base" }]));
    expect(out[0]).toBe(w1);
    expect(loads(out[1], "sq")).toEqual([100, 100, 80]);
  });

  test("a deload week without a rule keeps its own sets; the week after builds on the last loading week", () => {
    const w1 = week1();
    const deload: ProgramWeek = { ...structuredClone(w1), week: 3 };
    deload.sessions[0].exercises[0].prescribedSets = [set(1, { targetWeightKg: 60 })];
    const w2 = { ...structuredClone(w1), week: 2 };
    const out = applyProgression([w1, w2, deload], plan([
      { week: 1, directive: "base" },
      { week: 2, directive: "+intensity", progression: { kind: "kg", amount: 5 } },
      { week: 3, directive: "deload" },
      { week: 4, directive: "+intensity", progression: { kind: "kg", amount: 5 } },
    ]));
    expect(loads(out[2], "sq")).toEqual([60]);
    expect(loads(out[3], "sq")).toEqual([110, 110, 90]);
  });

  test("keeps the ids of sessions and exercises already in that week (logs stay linked), else fresh ones", () => {
    const w1 = week1();
    const w2 = { ...structuredClone(w1), week: 2 };
    w2.sessions[0].id = "s1-w2";
    w2.sessions[0].exercises[0].id = "e-sq-w2";
    const out = applyProgression([w1, w2], plan([{ week: 1, directive: "base" }, { week: 2, directive: "base" }, { week: 3, directive: "base" }]));
    expect(out[1].sessions[0].id).toBe("s1-w2");
    expect(out[1].sessions[0].exercises[0].id).toBe("e-sq-w2");
    const idsOf = (w: ProgramWeek) => w.sessions.flatMap((s) => [s.id, ...s.exercises.map((e) => e.id)]);
    const seen = new Set([...idsOf(w1), ...idsOf(w2)]);
    expect(new Set(idsOf(out[2])).size).toBe(5);
    expect(idsOf(out[2]).some((id) => seen.has(id))).toBe(false);
  });

  test("a week in another order keeps each exercise's id, the second time an exercise appears too", () => {
    const w1 = week1();
    const top = w1.sessions[0].exercises[0];
    w1.sessions[0].exercises.push({ ...structuredClone(top), id: "e-sq-2", order: 3 });
    const w2 = { ...structuredClone(w1), week: 2 };
    w2.sessions[0].exercises = ["e-dl", "e-sq", "e-pl", "e-sq-2"].map((id, order) => ({ ...w2.sessions[0].exercises.find((e) => e.id === id)!, id: `${id}-w2`, order }));
    const out = applyProgression([w1, w2], plan([{ week: 1, directive: "base" }, { week: 2, directive: "base" }]));
    expect(out[1].sessions[0].exercises.map((e) => e.id)).toEqual(["e-sq-w2", "e-dl-w2", "e-pl-w2", "e-sq-2-w2"]);
  });

  test("a session only a later week has stays there, and doesn't spread to the weeks after it", () => {
    const w1 = week1();
    const w2 = { ...structuredClone(w1), week: 2 };
    const extra = (id: string, seq: number) => ({ ...structuredClone(w1.sessions[0]), id, name: "Test day", seq, order: 1 });
    w2.sessions.push(extra("x2", 2));
    const out = applyProgression([w1, w2], plan([{ week: 1, directive: "base" }, { week: 2, directive: "base" }, { week: 3, directive: "base" }]));
    expect(out[1].sessions.map((s) => s.id)).toEqual(["s1", "c1", "x2"]);
    expect(out[1].sessions[2]).toEqual(w2.sessions[2]);
    expect(out[2].sessions.map((s) => s.name)).toEqual(["Lower", "Run"]);
  });

  test("a kept session leaves a day week 1 has since filled, so the week still saves", () => {
    const w1 = week1();
    const day = (seq: number) => ({ ...structuredClone(w1.sessions[0]), id: `d${seq}`, seq, weekday: 1, order: seq - 1 });
    const full = { ...w1, sessions: [1, 2, 3, 4].map(day) };
    const w2 = { week: 2, sessions: [day(1), { ...day(5), order: 1 }] };
    const out = applyProgression([full, w2], plan([{ week: 1, directive: "base" }, { week: 2, directive: "base" }]));
    expect(out[1].sessions.map((s) => [s.seq, s.weekday ?? null])).toEqual([[1, 1], [2, 1], [3, 1], [4, 1], [5, null]]);
  });

  test("a logged week is left exactly as it is; the week after builds on its loads", () => {
    const w1 = week1();
    const w2 = { ...structuredClone(w1), week: 2 };
    w2.sessions[0].exercises[0].prescribedSets = [set(1, { targetWeightKg: 110 })];
    w2.sessions.push({ ...structuredClone(w1.sessions[0]), id: "x2", name: "Test day", seq: 2 });
    const kg = { kind: "kg" as const, amount: 2.5 };
    const { weeks: out } = progressBlock(
      [w1, w2],
      plan([{ week: 1, directive: "base" }, { week: 2, directive: "+intensity", progression: kg }, { week: 3, directive: "+intensity", progression: kg }]),
      [1, 2]
    );
    expect(out[1]).toBe(w2);
    expect(loads(out[2], "sq")).toEqual([112.5]);
    expect(out[2].sessions.map((s) => s.name)).toEqual(["Lower", "Run"]);
  });

  test("never goes below 0 kg or 1 %", () => {
    const out = applyProgression([week1()], plan([{ week: 1, directive: "base" }, { week: 2, directive: "deload", progression: { kind: "kg", amount: -50 } }]));
    expect(loads(out[1], "sq")).toEqual([50, 50, 30]);
    const out2 = applyProgression([week1()], plan([{ week: 1, directive: "base" }, { week: 2, directive: "base", progression: { kind: "kg", amount: -50 } }, { week: 3, directive: "base", progression: { kind: "kg", amount: -50 } }]));
    expect(loads(out2[2], "sq")).toEqual([0, 0, 0]);
    const out3 = applyProgression([week1()], plan([{ week: 1, directive: "base" }, { week: 2, directive: "base", progression: { kind: "percent", amount: -50 } }, { week: 3, directive: "base", progression: { kind: "percent", amount: -50 } }]));
    expect(loads(out3[2], "dl")).toEqual([1, 1]);
  });
});

describe("applyProgression with A/B weeks", () => {
  function weekB(): ProgramWeek {
    return {
      week: 2,
      rotation: "B",
      sessions: [
        {
          id: "s1b",
          name: "Upper",
          seq: 1,
          weekday: 1,
          order: 0,
          kind: "exercises",
          exercises: [{ id: "e-bp", exerciseId: "bp", order: 0, prescribedSets: [set(1, { targetWeightKg: 60 })] }],
        },
      ],
    };
  }
  const exOf = (w: ProgramWeek) => w.sessions[0].exercises.map((e) => e.exerciseId);
  const kg = { kind: "kg", amount: 2.5 } as const;

  test("each letter progresses on its own track; the first B week is kept", () => {
    const a = { ...week1(), rotation: "A" as const };
    const b = weekB();
    const { weeks: out, firstOfLetter } = progressBlock([a, b], plan([
      { week: 1, directive: "base" },
      { week: 2, directive: "base" },
      { week: 3, directive: "+intensity", progression: kg },
      { week: 4, directive: "+intensity", progression: kg },
      { week: 5, directive: "+intensity", progression: kg },
      { week: 6, directive: "deload" },
    ]));
    expect(firstOfLetter).toEqual([2]);
    expect(out.map((w) => w.rotation)).toEqual(["A", "B", "A", "B", "A", "B"]);
    expect(out[1]).toEqual(b);
    expect(exOf(out[2])).toEqual(["sq", "dl", "plank"]);
    expect(exOf(out[3])).toEqual(["bp"]);
    expect(loads(out[2], "sq")).toEqual([102.5, 102.5, 82.5]);
    expect(loads(out[4], "sq")).toEqual([105, 105, 85]);
    expect(out[3].sessions[0].exercises[0].prescribedSets[0].targetWeightKg).toBe(62.5);
    // Deload week with nothing written yet: a copy of the last B week.
    expect(exOf(out[5])).toEqual(["bp"]);
    expect(out[5].sessions[0].exercises[0].prescribedSets[0].targetWeightKg).toBe(62.5);
  });

  test("a written deload B week keeps its sets; the next B week builds on the last non-deload B week", () => {
    const a = { ...week1(), rotation: "A" as const };
    const b = weekB();
    const b4: ProgramWeek = { ...weekB(), week: 4, sessions: [{ ...weekB().sessions[0], id: "s4", exercises: [{ id: "e4", exerciseId: "bp", order: 0, prescribedSets: [set(1, { targetWeightKg: 40 })] }] }] };
    const out = applyProgression([a, b, { ...a, week: 3 }, b4], plan([
      { week: 1, directive: "base" },
      { week: 2, directive: "base" },
      { week: 3, directive: "base" },
      { week: 4, directive: "deload" },
      { week: 5, directive: "base" },
      { week: 6, directive: "+intensity", progression: kg },
    ]));
    expect(out[3]).toEqual(b4);
    expect(out[5].sessions[0].exercises[0].prescribedSets[0].targetWeightKg).toBe(62.5);
    expect(out[5].rotation).toBe("B");
  });

  test("programs without letters still build every week from week 1", () => {
    const { weeks: out, firstOfLetter } = progressBlock([week1()], plan([{ week: 1, directive: "base" }, { week: 2, directive: "base" }]));
    expect(firstOfLetter).toEqual([]);
    expect(exOf(out[1])).toEqual(["sq", "dl", "plank"]);
    expect("rotation" in out[1]).toBe(false);
  });
});

describe("raiseLoads (copy the last block, loads up)", () => {
  const set = (over: Record<string, unknown>) => ({ setNumber: 1, type: "working" as const, reps: 5, amrap: false, ...over });
  const week = (): ProgramWeek =>
    ({
      week: 1,
      sessions: [
        {
          id: "s1",
          name: "Lower",
          seq: 1,
          weekday: 1,
          order: 0,
          kind: "exercises",
          cardio: null,
          exercises: [
            { id: "p", exerciseId: "hip-airplane", order: 0, block: "prep", prescribedSets: [set({ targetWeightKg: 10 })] },
            {
              id: "e1",
              exerciseId: "squat",
              order: 1,
              prescribedSets: [set({ targetWeightKg: 100, targetRpe: 8 }), set({ setNumber: 2, type: "backoff", targetWeightKg: 80, reps: 8, targetRpe: 7 })],
            },
            { id: "e2", exerciseId: "bench", order: 2, prescribedSets: [set({ percent1rm: 75, targetRpe: 8 })] },
            { id: "e3", exerciseId: "row", order: 3, prescribedSets: [set({ targetWeightKg: 45, reps: 10 }), set({ setNumber: 2, targetWeightKg: 25, reps: 12 })] },
            { id: "e4", exerciseId: "chin-up", order: 4, prescribedSets: [set({ targetWeightKg: 0, reps: 8 }), set({ setNumber: 2, reps: 0, durationSeconds: 30 })] },
          ],
        },
        { id: "c1", name: "Ride", seq: 1, weekday: 3, order: 0, kind: "cardio", exercises: [], cardio: { modality: "Bike", durationMin: 30 } },
      ],
    }) as unknown as ProgramWeek;

  test("working weights go up 2.5% on the 0.5 kg grid, so light loads move too", () => {
    const [w] = raiseLoads([week()]);
    const ex = w.sessions[0].exercises;
    expect(ex[1].prescribedSets.map((s) => s.targetWeightKg)).toEqual([102.5, 82]);
    expect(ex[3].prescribedSets.map((s) => s.targetWeightKg)).toEqual([46, 25.5]); // 46.1, 25.6
    expect(ex[2].prescribedSets[0].percent1rm).toBe(77.5); // +2.5 points, as a week progression
  });

  test("reps and RPE targets, bodyweight, timed sets, movement prep and cardio stay", () => {
    const before = week();
    const [w] = raiseLoads([before]);
    const ex = w.sessions[0].exercises;
    expect(ex[1].prescribedSets.map((s) => [s.reps, s.targetRpe, s.type])).toEqual([
      [5, 8, "working"],
      [8, 7, "backoff"],
    ]);
    expect(ex[0]).toEqual(before.sessions[0].exercises[0]);
    expect(ex[4]).toEqual(before.sessions[0].exercises[4]);
    expect(w.sessions[1]).toEqual(before.sessions[1]);
  });

  test("the source weeks are left alone", () => {
    const before = week();
    raiseLoads([before]);
    expect(before.sessions[0].exercises[1].prescribedSets[0].targetWeightKg).toBe(100);
  });
});
