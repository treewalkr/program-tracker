import { describe, expect, test } from "bun:test";
import { applyDraftEdit, DEFAULT_DELOAD, type AiProgramDraft, type DraftEditOp } from "@pt/shared";
import { arrangeGroupOps, autoPlaceOps, copyWeekOps, deloadWeekOps, draftCopyTargets, groupMoves, restoreOps } from "./draftWeeks";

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

describe("superset head", () => {
  const sw = () => ({
    week: 1,
    sessions: [
      {
        name: "Upper",
        kind: "exercises" as const,
        exercises: [
          lift("Band pull-apart", 2, 0, { block: "prep" }),
          lift("Bench"),
          lift("Row", 3, 60, { group: "B" }),
          lift("Curl", 3, 20, { group: "B" }),
          lift("Dip"),
        ],
      },
    ],
  });
  const names = (d: AiProgramDraft) => d.weeks[0].sessions[0].exercises.map((e) => `${e.exerciseName}${e.group ? `:${e.group}` : ""}`);

  test("moves the whole group past the row above or below as one revert; never into movement prep", () => {
    const d = draft(sw() as never);
    expect(groupMoves(d.weeks[0].sessions[0].exercises, 2)).toEqual({ up: true, down: true });
    const up = applyDraftEdit(d, arrangeGroupOps(d, 1, 1, 2, "up", keep)!, undefined, keep).draft;
    expect(names(up).slice(1, 4)).toEqual(["Row:A", "Curl:A", "Bench"]);
    expect(groupMoves(up.weeks[0].sessions[0].exercises, 1).up).toBe(false);
    expect(arrangeGroupOps(up, 1, 1, 1, "up", keep)).toBeNull();
    const down = applyDraftEdit(d, arrangeGroupOps(d, 1, 1, 2, "down", keep)!, undefined, keep).draft;
    expect(names(down).slice(2)).toEqual(["Dip", "Row:A", "Curl:A"]);
  });

  test("ungroup keeps the rows in place, no group left; sent as leave ops", () => {
    const d = draft(sw() as never);
    const ops = arrangeGroupOps(d, 1, 1, 2, "ungroup", keep)!;
    expect(ops.map((x) => x.op)).toEqual(["leave"]);
    const out = applyDraftEdit(d, ops, undefined, keep).draft;
    expect(names(out)).toEqual(["Band pull-apart", "Bench", "Row", "Curl", "Dip"]);
  });

  test("past a single row the move is that row's move (Undo is a restore); past a group, one revert", () => {
    const d = draft(sw() as never);
    const up = arrangeGroupOps(d, 1, 1, 2, "up", keep)!;
    expect(up).toEqual([{ op: "move", refs: [{ day: 1, slot: 2 }], dir: "down" }]);
    const two = { week: 1, sessions: [{ name: "Upper", kind: "exercises" as const, exercises: [lift("Row", 3, 60, { group: "A" }), lift("Curl", 3, 20, { group: "A" }), lift("Dip", 3, 0, { group: "B" }), lift("Fly", 3, 0, { group: "B" }), lift("Plank", 3, 0, { group: "B" })] }] };
    const d2 = draft(two as never);
    const ops = arrangeGroupOps(d2, 1, 1, 0, "down", keep)!;
    expect(ops.map((x) => x.op)).toEqual(["revert"]);
    expect(names(applyDraftEdit(d2, ops, undefined, keep).draft)).toEqual(["Dip:B", "Fly:B", "Plank:B", "Row:A", "Curl:A"]);
  });
});
