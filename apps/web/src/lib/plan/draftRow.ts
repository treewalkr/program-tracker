import type { DraftEditOp } from "@pt/shared";
import type { ProgramExerciseDto } from "$lib/api/types";

/**
 * A draft row's cell edits on the canvas (DraftRowEditor): the compare that ignores key order, and
 * the queue that takes the row's copy when an edit is made, so two quick edits are two versions and
 * two Undo steps. Pure but for the queue's own counters.
 */

/** Key order and undefined keys don't count: a cell's copy ("repsMin: undefined") and the stored row compare equal. */
const stable = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(stable)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v as object)
            .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
            .sort()
            .map((k) => [k, stable((v as Record<string, unknown>)[k])]),
        )
      : v;

export const sameValue = (a: unknown, b: unknown) => JSON.stringify(stable(a ?? null)) === JSON.stringify(stable(b ?? null));

/** What a queued edit asks for when its turn comes: the ops from the row as stored then to the copy. */
type RunOps = (ops: () => DraftEditOp[]) => Promise<boolean>;

/**
 * The row's queue of cell edits. `commit` takes the copy at the moment the edit is made; the ops
 * are worked out when its turn comes (the row as stored then, against that copy). `reset` drops
 * the edits queued before another exercise took the slot.
 */
export class RowEditQueue {
  /** The copy as last sent (what the store holds once the queue lands); null when nothing is out. */
  sent: ProgramExerciseDto | null = null;
  #out = 0;
  #resets = 0;

  reset() {
    this.#resets++;
    this.sent = null;
  }

  /** Queue `copy` on `run`; resolves with whether it saved and the ops it tried (none once reset). */
  async commit(
    run: RunOps,
    copy: ProgramExerciseDto,
    stored: () => ProgramExerciseDto,
    ops: (from: ProgramExerciseDto, to: ProgramExerciseDto) => DraftEditOp[],
  ): Promise<{ saved: boolean; tried: DraftEditOp[] }> {
    this.#out++;
    let tried: DraftEditOp[] = [];
    const r = this.#resets;
    const saved = await run(() => {
      if (r !== this.#resets) return (tried = []);
      tried = ops(stored(), copy);
      this.sent = copy;
      return tried;
    });
    this.#out--;
    if (this.#out === 0 || !saved) this.sent = null;
    return { saved, tried };
  }
}
