import { describe, expect, test } from "bun:test";
import { applyDraftEdit, DEFAULT_DELOAD, type AiProgramDraft, type DraftEditOp } from "@pt/shared";
import { autoPlaceOps, copyWeekOps, deloadWeekOps, draftCopyTargets, restoreOps } from "./draftWeeks";

const set = (n: number, kg = 100, rpe = 8) => ({ setNumber: n, type: "working" as const, reps: 5, amrap: false, targetWeightKg: kg, targetRpe: rpe });
const sets = (n: number, kg = 100) => Array.from({ length: n }, (_, i) => set(i + 1, kg));
const lift = (name: string, n = 4, kg = 100, extra: Record<string, unknown> = {}) => ({ exerciseName: name, role: "accessory", prescribedSets: sets(n, kg), ...extra });
const week = (n: number, kg = 100, extra: Record<string, unknown> = {}) => ({
  week: n,
  ...extra,
  sessions: [
    { name: "Lower", kind: "exercises" as const, exercises: [lift("Hip opener", 2, 0, { block: "prep" }), lift("Squat", 4, kg)] },
    { name: "Upper", kind: "exercises" as const, exercises: [lift("Bench", 4, kg)] },
    { name: "Zone 2", kind: "cardio" as const, exercises: [], cardio: { modality: "Bike", durationMin: 30 } },
  ],
});
const draft = (...weeks: ReturnType<typeof week>[]) => ({ name: "Block", rationale: "", clientSummary: "", weeks }) as unknown as AiProgramDraft;
const keep = { keepOrder: true };
const revertWeeks = (ops: DraftEditOp[] | null) => (ops?.[0] as Extract<DraftEditOp, { op: "revert" }>).weeks;

describe("draft week tools", () => {
  test("copy: week 1 onto later weeks as one revert, applied by the shared replay; locked weeks never", () => {
    const d = draft(week(1, 100), week(2, 110), week(3, 120, { locked: true }));
    expect(draftCopyTargets(d, 1).map((t) => t.weeks)).toEqual([[2], [2]]);
    const ops = copyWeekOps(d, 1, [2, 3], keep);
    expect(revertWeeks(ops).map((w) => w.week)).toEqual([2]);
    const res = applyDraftEdit(d, ops!, undefined, keep);
    expect(res.draft.weeks[1].sessions[0].exercises[1].prescribedSets[0].targetWeightKg).toBe(100);
    expect(res.draft.weeks[2].sessions[0].exercises[1].prescribedSets[0].targetWeightKg).toBe(120);
    // Copying onto a week that is already the same sends nothing.
    expect(copyWeekOps(res.draft, 1, [2], keep)).toBeNull();
  });

  test("deload: the shared rule cuts sets, load and effort on main work; prep and cardio stay", () => {
    const d = draft(week(1, 100), week(2, 100));
    const ops = deloadWeekOps(d, 2, DEFAULT_DELOAD, keep);
    const res = applyDraftEdit(d, ops!, undefined, keep);
    const [lower, , cardio] = res.draft.weeks[1].sessions;
    const squat = lower.exercises[1].prescribedSets;
    expect(squat.length).toBeLessThan(4);
    expect(squat[0].targetWeightKg).toBeLessThan(100);
    expect(squat[0].targetRpe).toBeLessThanOrEqual(DEFAULT_DELOAD.rpeCap ?? 10);
    expect(lower.exercises[0].prescribedSets).toHaveLength(2);
    expect(cardio.cardio).toEqual({ modality: "Bike", durationMin: 30 });
    expect(res.draft.weeks[0].sessions[0].exercises[1].prescribedSets).toHaveLength(4);
  });

  test("auto-place: sessions land on the member's days in every open week; nothing else changes", () => {
    const d = draft(week(1), week(2));
    const ops = autoPlaceOps(d, { trainingDays: [1, 4], cardioDays: [6], longRunDay: null }, () => null, keep);
    const res = applyDraftEdit(d, ops!, undefined, keep);
    for (const w of res.draft.weeks) {
      const days = w.sessions.map((s) => s.weekday);
      expect(days.slice(0, 2).sort()).toEqual([1, 4]);
      expect(days[2]).toBe(6);
      expect(w.sessions[0].exercises).toEqual(d.weeks[0].sessions[0].exercises);
    }
  });

  test("restore: an earlier version's weeks come back as the next version; a different length can't", () => {
    const v1 = draft(week(1, 100), week(2, 105));
    const v2 = draft(week(1, 110), week(2, 115));
    const { ops, why } = restoreOps(v2, { draft: v1 }, keep);
    expect(why).toBeNull();
    const res = applyDraftEdit(v2, ops!, undefined, keep);
    expect(res.draft.weeks.map((w) => w.sessions[0].exercises[1].prescribedSets[0].targetWeightKg)).toEqual([100, 105]);
    expect(restoreOps(v2, { draft: draft(week(1)) }, keep).why).toMatch(/different number of weeks/);
    expect(restoreOps(v1, { draft: v1 }, keep).ops).toBeNull();
  });
});
