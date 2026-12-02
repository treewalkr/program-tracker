import { describe, expect, test } from "bun:test";
import { Client, OneRepMaxes, oneRepMaxKg, plannedVolume, raiseLoad, raiseLoads, resolveLoadKg, roundToPlate, type ProgramWeek } from "./index";

describe("OneRepMaxes", () => {
  test("maps exercise ids to a kg and the date it was set", () => {
    const m = OneRepMaxes.parse({ squat: { kg: 140, date: "2026-10-01" } });
    expect(m.squat).toEqual({ kg: 140, date: "2026-10-01" });
    expect(() => OneRepMaxes.parse({ squat: { kg: 0, date: "2026-10-01" } })).toThrow();
    expect(() => OneRepMaxes.parse({ squat: { kg: 140, date: "1 Oct" } })).toThrow();
  });

  test("the client carries them, nullable", () => {
    const c = { id: crypto.randomUUID(), trainerId: crypto.randomUUID(), name: "A", email: "a@x.io", createdAt: "2026-01-01" };
    expect(Client.parse({ ...c, oneRepMaxes: { s: { kg: 100, date: "2026-10-01" } } }).oneRepMaxes?.s.kg).toBe(100);
    expect(Client.parse({ ...c, oneRepMaxes: null }).oneRepMaxes).toBeNull();
  });
});

describe("resolveLoadKg", () => {
  test("rounds %1RM to the nearest 2.5 kg plate step", () => {
    expect(resolveLoadKg({ percent1rm: 75 }, 140)).toBe(105);
    expect(resolveLoadKg({ percent1rm: 82 }, 140)).toBe(115); // 114.8
    expect(roundToPlate(113.7)).toBe(112.5);
  });

  test("%1RM wins when the 1RM is known, else the kg target is the fallback", () => {
    expect(resolveLoadKg({ percent1rm: 80, targetWeightKg: 100 }, 150)).toBe(120);
    expect(resolveLoadKg({ percent1rm: 80, targetWeightKg: 100 }, null)).toBe(100);
    expect(resolveLoadKg({ percent1rm: 80 }, undefined)).toBeNull();
    expect(resolveLoadKg({ targetWeightKg: 60 }, 150)).toBe(60);
    expect(resolveLoadKg({ targetWeightKg: null }, 150)).toBeNull();
  });

  test("oneRepMaxKg looks the exercise up", () => {
    const m = { sq: { kg: 140, date: "2026-10-01" } };
    expect(oneRepMaxKg(m, "sq")).toBe(140);
    expect(oneRepMaxKg(m, "bench")).toBeNull();
    expect(oneRepMaxKg(null, "sq")).toBeNull();
  });
});

describe("plannedVolume", () => {
  const session = (sets: object[], exerciseId = "sq") => ({
    kind: "exercises" as const,
    exercises: [{ exerciseId, prescribedSets: sets as never }],
  });

  test("Σ resolved kg × reps; ranges count their bottom, timed sets never count", () => {
    const s = session([
      { reps: 5, amrap: false, targetWeightKg: 100 },
      { reps: 10, repsMin: 8, amrap: false, percent1rm: 50 },
      { reps: 0, amrap: false, durationSeconds: 30, targetWeightKg: 20 },
    ]);
    expect(plannedVolume([s], { sq: { kg: 140, date: "2026-10-01" } })).toBe(5 * 100 + 8 * 70);
  });

  test("null when nothing has a resolvable load (not 0)", () => {
    expect(plannedVolume([session([{ reps: 5, amrap: false, percent1rm: 75 }])], null)).toBeNull();
    expect(plannedVolume([session([{ reps: 10, amrap: false }])], null)).toBeNull();
    expect(plannedVolume([], null)).toBeNull();
  });

  test("an AMRAP counts its minimum reps", () => {
    expect(plannedVolume([session([{ reps: 5, amrap: true, targetWeightKg: 100 }])], null)).toBe(500);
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
            { id: "e3", exerciseId: "curl", order: 3, prescribedSets: [set({ targetWeightKg: 12, reps: 10 }), set({ setNumber: 2, targetWeightKg: 0, reps: 10 })] },
          ],
        },
        { id: "c1", name: "Ride", seq: 1, weekday: 3, order: 0, kind: "cardio", exercises: [], cardio: { modality: "Bike", durationMin: 30 } },
      ],
    }) as unknown as ProgramWeek;

  test("working weights go up 2.5%, on the plate step", () => {
    const [w] = raiseLoads([week()]);
    const squat = w.sessions[0].exercises[1].prescribedSets;
    expect(squat.map((s) => s.targetWeightKg)).toEqual([102.5, 82.5]); // 102.5, 82
    expect(w.sessions[0].exercises[3].prescribedSets[0].targetWeightKg).toBe(12.5); // 12.3, 0.5 kg steps under 20
  });

  test("reps, RPE targets, %1RM, bodyweight, movement prep and cardio stay", () => {
    const before = week();
    const [w] = raiseLoads([before]);
    expect(w.sessions[0].exercises[1].prescribedSets.map((s) => [s.reps, s.targetRpe, s.type])).toEqual([
      [5, 8, "working"],
      [8, 7, "backoff"],
    ]);
    expect(w.sessions[0].exercises[0]).toEqual(before.sessions[0].exercises[0]);
    expect(w.sessions[0].exercises[2]).toEqual(before.sessions[0].exercises[2]);
    expect(w.sessions[0].exercises[3].prescribedSets[1].targetWeightKg).toBe(0);
    expect(w.sessions[1]).toEqual(before.sessions[1]);
  });

  test("the source weeks are left alone", () => {
    const before = week();
    raiseLoads([before]);
    expect(before.sessions[0].exercises[1].prescribedSets[0].targetWeightKg).toBe(100);
  });

  test("a load never drops on rounding, and stays within 600 kg", () => {
    expect(raiseLoad(23)).toBe(23); // 23.6 rounds to 22.5 on the plate step: kept at 23, never lower
    expect(raiseLoad(41)).toBe(42.5); // 42.0
    expect(raiseLoad(599)).toBe(600);
  });
});
