import { describe, expect, test } from "bun:test";
import { applyDraftEdit, sameDraft, type AiProgramDraft, type DraftEditOp } from "@pt/shared";
import type { ProgramExerciseDto } from "$lib/api/types";
import { RowEditQueue, sameValue } from "./draftRow";

const sets = (reps: number, rpe: number) => [1, 2, 3].map((n) => ({ setNumber: n, type: "working" as const, reps, amrap: false, targetRpe: rpe }));
const start = (): AiProgramDraft =>
  ({
    name: "Block",
    rationale: "",
    clientSummary: "",
    weeks: [{ week: 1, sessions: [{ name: "Lower", kind: "exercises", exercises: [{ exerciseName: "Romanian Deadlift", role: "strength", prescribedSets: sets(8, 7) }] }] }],
  }) as unknown as AiProgramDraft;

/** The row as the canvas reads it from the stored draft. */
const rowOf = (d: AiProgramDraft): ProgramExerciseDto =>
  ({ id: "slot-1", exerciseId: "", exerciseName: "Romanian Deadlift", order: 0, prescribedSets: structuredClone(d.weeks[0].sessions[0].exercises[0].prescribedSets) }) as unknown as ProgramExerciseDto;
const setsOp = (from: ProgramExerciseDto, to: ProgramExerciseDto): DraftEditOp[] =>
  sameValue(from.prescribedSets, to.prescribedSets) ? [] : [{ op: "sets", ref: { day: 1, slot: 1 }, sets: to.prescribedSets } as DraftEditOp];

describe("a draft row's queued cell edits", () => {
  test("the compare ignores key order and undefined keys", () => {
    expect(sameValue({ a: 1, b: [{ x: 1, y: undefined }] }, { b: [{ x: 1 }], a: 1 })).toBe(true);
    expect(sameValue({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameValue(undefined, null)).toBe(true);
  });

  test("two edits queued behind a save are two versions and two Undo steps", async () => {
    let draft = start();
    const original = structuredClone(draft);
    const undo: DraftEditOp[] = [];
    // The editor's run: one save at a time, each op list worked out when its turn comes.
    let chain = Promise.resolve();
    const run = (ops: () => DraftEditOp[]) =>
      new Promise<boolean>((done) => {
        chain = chain.then(async () => {
          await new Promise((r) => setTimeout(r, 5));
          const list = ops();
          if (!list.length) return done(true);
          const res = applyDraftEdit(draft, list);
          draft = res.draft;
          undo.push(res.inverse);
          done(true);
        });
      });

    const queue = new RowEditQueue();
    const copy = rowOf(draft);
    // Reps to 10, then RPE to 8, both before the first lands.
    const a = queue.commit(run, { ...copy, prescribedSets: sets(10, 7) }, () => rowOf(draft), setsOp);
    const b = queue.commit(run, { ...copy, prescribedSets: sets(10, 8) }, () => rowOf(draft), setsOp);
    expect((await a).saved && (await b).saved).toBe(true);

    expect(undo).toHaveLength(2);
    expect(draft.weeks[0].sessions[0].exercises[0].prescribedSets.map((s) => [s.reps, s.targetRpe])[0]).toEqual([10, 8]);
    draft = applyDraftEdit(draft, [undo.pop()!]).draft;
    expect(draft.weeks[0].sessions[0].exercises[0].prescribedSets.map((s) => [s.reps, s.targetRpe])[0]).toEqual([10, 7]);
    draft = applyDraftEdit(draft, [undo.pop()!]).draft;
    expect(sameDraft(draft, original)).toBe(true);
  });

  test("an edit queued before another exercise took the slot is dropped", async () => {
    const queue = new RowEditQueue();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let asked: DraftEditOp[] | null = null;
    const run = async (ops: () => DraftEditOp[]) => {
      await gate;
      asked = ops();
      return true;
    };
    const row = rowOf(start());
    const p = queue.commit(run, { ...row, prescribedSets: sets(12, 7) }, () => row, setsOp);
    queue.reset();
    release();
    expect((await p).tried).toEqual([]);
    expect(asked).toEqual([]);
    expect(queue.sent).toBeNull();
  });
});
