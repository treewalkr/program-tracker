import { normalizeGoalName } from "@pt/shared";
import type { TrainerApi, TrainingGoalDto } from "$lib/api/types";

export type GoalListApi = Pick<TrainerApi, "trainingGoals" | "createTrainingGoal">;

/**
 * The account's training goals as a page holds them: one list, read once however
 * many pickers show it, and read again when the trainer comes back to the tab
 * (`watch`), since Manage goals opens in another one. `list` is null until read, and
 * stays null when it couldn't be: "unknown" must never look like "no goals" (a form
 * would drop its own).
 */
export class GoalList {
  #api: GoalListApi;
  list = $state<TrainingGoalDto[] | null>(null);
  #reading: Promise<void> | null = null;
  /** Something on this page asked for the goals; until then a return to the tab reads nothing. */
  #wanted = false;
  /** Counts this page's own changes: a read that started before one is stale. */
  #changes = 0;

  constructor(api: GoalListApi) {
    this.#api = api;
  }

  /** Read the goals unless they're here (or on their way). Never rejects. */
  ensure(): Promise<void> {
    this.#wanted = true;
    return this.list ? Promise.resolve() : this.refresh();
  }

  /** Read them again; what's here stays until the answer lands, or if it fails. Never rejects. */
  refresh(): Promise<void> {
    return (this.#reading ??= this.#read().finally(() => (this.#reading = null)));
  }

  async #read(): Promise<void> {
    try {
      let rows: TrainingGoalDto[];
      let asOf: number;
      do {
        asOf = this.#changes;
        rows = await this.#api.trainingGoals();
      } while (asOf !== this.#changes);
      this.list = rows;
    } catch {
      // list stays as it is; the next ensure or return to the tab asks again
    }
  }

  /**
   * Refresh when the trainer comes back: to this tab, or to this window beside another. Not on
   * load, which leaves nothing to come back from. Returns the stop; run it in the page's `$effect`.
   */
  watch(win: EventTarget = window, doc: EventTarget & { visibilityState: string } = document): () => void {
    let away = false;
    const leave = () => void (away = true);
    const back = () => {
      if (!away || doc.visibilityState === "hidden") return;
      away = false;
      if (this.#wanted) void this.refresh();
    };
    const seen = () => (doc.visibilityState === "hidden" ? leave() : back());
    win.addEventListener("blur", leave);
    win.addEventListener("focus", back);
    doc.addEventListener("visibilitychange", seen);
    return () => {
      win.removeEventListener("blur", leave);
      win.removeEventListener("focus", back);
      doc.removeEventListener("visibilitychange", seen);
    };
  }

  nameOf(id: string | null | undefined): string | null {
    return (id && this.list?.find((g) => g.id === id)?.name) || null;
  }

  /**
   * Save a goal of the trainer's own and put it in the list. A name another tab or a teammate
   * added first (409) is that goal: the list is read again and it comes back, unless it's archived.
   */
  async add(name: string): Promise<TrainingGoalDto> {
    try {
      const created = await this.#api.createTrainingGoal(name);
      this.put(created);
      return created;
    } catch (err) {
      if ((err as { status?: number }).status !== 409) throw err;
      await this.refresh();
      const key = normalizeGoalName(name).toLowerCase();
      const there = this.list?.find((g) => g.name.toLowerCase() === key && !g.archivedAt);
      if (!there) throw err;
      return there;
    }
  }

  /** The server's copy of one goal: replaces it, or joins the end. */
  put(goal: TrainingGoalDto): void {
    this.#changes++;
    const list = this.list ?? [];
    this.list = list.some((g) => g.id === goal.id) ? list.map((g) => (g.id === goal.id ? goal : g)) : [...list, goal];
  }
}
