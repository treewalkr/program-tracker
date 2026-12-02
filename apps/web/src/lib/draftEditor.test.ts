import { describe, expect, test } from "bun:test";
import { DRAFT_UNDO_STALE, type DraftEditOp } from "@pt/shared";
import type { DraftEditResultDto, GenerationDto } from "./api/types";
import { DraftEditor } from "./draftEditor.svelte";

const sets = (n: number): DraftEditOp => ({
  op: "sets",
  ref: { day: 1, slot: 1 },
  sets: Array.from({ length: n }, (_, i) => ({ setNumber: i + 1, type: "working" as const, reps: 8, amrap: false })),
});

/** A fake API whose saves resolve only when the test says so, and an editor on it. */
function harness(opts: { target?: () => { id: string } | null; lockReason?: () => string | null } = {}) {
  const sent: DraftEditOp[][] = [];
  const waiting: ((res: DraftEditResultDto | Error) => void)[] = [];
  let n = 1;
  const api = {
    editDraft: (_id: string, ops: DraftEditOp[]) => {
      sent.push(ops);
      return new Promise<DraftEditResultDto>((resolve, reject) => {
        waiting.push((res) => (res instanceof Error ? reject(res) : resolve(res)));
      });
    },
  };
  const result = (): DraftEditResultDto => ({
    generation: { id: `g${++n}` } as GenerationDto,
    message: { id: `m${n}`, role: "trainer", kind: "edit", content: "", createdAt: "" } as DraftEditResultDto["message"],
    undo: [{ op: "revert", weeks: [], expect: "x" } as unknown as DraftEditOp],
    folded: false,
    version: n,
    changes: [`edit ${n}`],
  });
  let target: { id: string } = { id: "g1" };
  const saved: string[] = [];
  const editor = new DraftEditor({
    api,
    target: opts.target ?? (() => target),
    lockReason: opts.lockReason,
    onsaved: (res) => {
      target = res.generation;
      saved.push(res.generation.id);
    },
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  /** Answer the oldest save still waiting. */
  async function answer(res: DraftEditResultDto | Error = result()) {
    await settle();
    waiting.shift()!(res);
    await settle();
  }
  return { editor, sent, saved, answer, settle };
}

describe("DraftEditor", () => {
  test("an edit made while one saves waits its turn instead of being dropped", async () => {
    const h = harness();
    const a = h.editor.run([sets(4)]);
    const b = h.editor.run([sets(5)]);
    expect(h.editor.busy).toBe(true);
    await h.answer();
    // The second goes out only once the first has landed.
    expect(h.sent).toHaveLength(2);
    await h.answer();
    expect(await a).toBe(true);
    expect(await b).toBe(true);
    expect(h.saved).toEqual(["g2", "g3"]);
    expect(h.editor.busy).toBe(false);
  });

  test("a queued edit works out its ops when its turn comes", async () => {
    const h = harness();
    let count = 4;
    void h.editor.run([sets(3)]);
    const later = h.editor.run(() => [sets(count)]);
    count = 6;
    await h.answer();
    await h.answer();
    expect(await later).toBe(true);
    expect((h.sent[1][0] as Extract<DraftEditOp, { op: "sets" }>).sets).toHaveLength(6);
  });

  test("with editing off an edit is refused and says why", async () => {
    const h = harness({ target: () => null, lockReason: () => "Editing pauses while the chat answers" });
    expect(h.editor.lockReason).toBe("Editing pauses while the chat answers");
    expect(await h.editor.run([sets(4)])).toBe(false);
    expect(h.editor.error).toBe("Editing pauses while the chat answers");
    expect(h.sent).toHaveLength(0);
  });

  test("a stale Undo turns Undo off", async () => {
    const h = harness();
    void h.editor.run([sets(4)]);
    await h.answer();
    expect(h.editor.canUndo).not.toBeNull();
    const undo = h.editor.undo();
    await h.answer(new Error(DRAFT_UNDO_STALE));
    expect(await undo).toBe(false);
    expect(h.editor.error).toBe(DRAFT_UNDO_STALE);
    expect(h.editor.canUndo).toBeNull();
    expect(h.editor.toast?.undo ?? null).toBeNull();
  });
});
