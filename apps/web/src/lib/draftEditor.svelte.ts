import { DRAFT_UNDO_STALE, type DraftEditOp, type DraftRef } from "@pt/shared";
import type { DraftEditResultDto, GenerationDto, ProgramPhasingDto, TrainerApi } from "$lib/api/types";
import { followSelection, keyRef, refKey } from "$lib/draftEditMenu";

export interface DraftEditToast {
  version: number;
  text: string;
  /** Ops that put the previous version back; null once undone. */
  undo: DraftEditOp[] | null;
}

const TOAST_MS = 8000;
/** Most hand edits Undo walks back. */
const UNDO_MAX = 20;

/**
 * Hand edits on the latest draft version, shared by the chat draft pane, the
 * plan canvas and the review page: select mode and its ticked rows, the save
 * in flight, the "edited · Undo" toast, and an Undo stack. Each action is
 * saved by the server (which replays the ops): as a new version, or folded
 * into the latest one when that is already a hand-edit version. Undo saves
 * the inverse the same way.
 *
 * The stack holds each edit's inverse, newest last. It stays usable for as
 * long as the version it was made on is still the one edits go to; an AI
 * build or a block-plan save moves on, and the stack empties.
 */
export class DraftEditor {
  selecting = $state(false);
  /** Ticked rows as "day:slot" keys into the latest version. */
  selected = $state<string[]>([]);
  busy = $state(false);
  error = $state<string | null>(null);
  toast = $state<DraftEditToast | null>(null);
  /** Inverses of the hand edits since the version moved on, newest last. */
  #stack = $state<{ on: string; ops: DraftEditOp[]; text: string }[]>([]);
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly opts: {
      api: Pick<TrainerApi, "editDraft"> & Partial<Pick<TrainerApi, "savePhasing">>;
      /** The version edits apply to (the latest), or null when editing is off. */
      target: () => { id: string } | null;
      /** A new version was saved: show it (and its chat note). */
      onsaved: (res: DraftEditResultDto) => void;
      /** A block-plan edit was saved as the next version (no chat note); omit where the plan isn't edited. */
      onplan?: (generation: GenerationDto) => void;
    }
  ) {}

  get refs(): DraftRef[] {
    return this.selected.map(keyRef);
  }

  /** The edit Undo puts back, while the version it was made on is still the one edits go to. */
  get canUndo(): { text: string } | null {
    const top = this.#stack.at(-1);
    const target = this.opts.target();
    return top && target && top.on === target.id ? { text: top.text } : null;
  }

  isSelected(r: DraftRef): boolean {
    return this.selected.includes(refKey(r));
  }

  toggle(r: DraftRef) {
    const k = refKey(r);
    this.selected = this.selected.includes(k) ? this.selected.filter((x) => x !== k) : [...this.selected, k];
  }

  setSelecting(on: boolean) {
    this.selecting = on;
    if (!on) this.selected = [];
  }

  clear() {
    this.selected = [];
  }

  dismiss() {
    clearTimeout(this.#timer);
    this.toast = null;
  }

  /** Save one action as the next version. `keep` follows the ticked rows to their new places. Resolves true once saved. */
  async run(ops: DraftEditOp[], opts: { keep?: boolean; undoing?: boolean } = {}): Promise<boolean> {
    const target = this.opts.target();
    if (!target || this.busy) return false;
    this.busy = true;
    this.error = null;
    try {
      const res = await this.opts.api.editDraft(target.id, ops);
      this.selected = opts.keep ? followSelection(this.selected, res.undo) : [];
      const text = res.changes.join("; ") || "Edited";
      if (opts.undoing) this.#stack = this.#stack.slice(0, -1).map((u) => ({ ...u, on: res.generation.id }));
      else {
        const kept = this.#stack.filter((u) => u.on === target.id).slice(-(UNDO_MAX - 1));
        this.#stack = [...kept.map((u) => ({ ...u, on: res.generation.id })), { on: res.generation.id, ops: res.undo, text }];
      }
      this.opts.onsaved(res);
      this.#show({ version: res.version, text, undo: opts.undoing ? null : res.undo });
      return true;
    } catch (err) {
      this.error = (err as Error).message || "Could not save the edit";
      // The draft changed since that edit (a newer edit, another tab): Undo would wipe it, so it goes off.
      if (opts.undoing && this.error === DRAFT_UNDO_STALE) {
        this.#stack = [];
        if (this.toast) this.toast = { ...this.toast, undo: null };
      }
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** Put back the last hand edit (the toast's, or the stack's newest). */
  async undo() {
    const ops = this.canUndo ? this.#stack.at(-1)!.ops : this.toast?.undo;
    if (!ops) return;
    await this.run(ops, { undoing: true });
  }

  /** Can the block plan be saved from here? */
  get plans(): boolean {
    return !!this.opts.api.savePhasing && !!this.opts.onplan;
  }

  /** Save an edited block plan as the next version (no chat note, no Undo: the version picker goes back). */
  async savePlan(phasing: ProgramPhasingDto): Promise<GenerationDto | null> {
    const target = this.opts.target();
    if (!target || this.busy || !this.opts.api.savePhasing || !this.opts.onplan) return null;
    this.busy = true;
    this.error = null;
    try {
      const generation = await this.opts.api.savePhasing(target.id, phasing);
      this.#stack = [];
      this.dismiss();
      this.opts.onplan(generation);
      return generation;
    } catch (err) {
      this.error = (err as Error).message || "Could not save the plan";
      return null;
    } finally {
      this.busy = false;
    }
  }

  #show(t: DraftEditToast) {
    clearTimeout(this.#timer);
    this.toast = t;
    this.#timer = setTimeout(() => (this.toast = null), TOAST_MS);
  }
}
