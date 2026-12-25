import type { GoalList } from "$lib/goalList.svelte";
import { goalNameRefusal } from "$lib/trainingGoals";

export interface GoalPickerDeps {
  goals: () => GoalList;
  /** The goal picked now, as the caller holds it. */
  value: () => string | null;
  onchange: (goalId: string | null) => void;
}

/** What the goal picker does with a pick and a typed name (`TrainingGoalPicker.svelte` is its markup). */
export class GoalPicker {
  #deps: GoalPickerDeps;
  /** The name being added. */
  adding = $state<string | null>(null);
  /** Counts picks and adds: an add that lands after a newer one is saved but not picked. */
  #turn = 0;
  #refused = $state<{ name: string; text: string; byServer: boolean } | null>(null);

  constructor(deps: GoalPickerDeps) {
    this.#deps = deps;
  }

  /**
   * Why the typed name wasn't added. What the list refused goes once the list no longer does: the
   * archived goal it named was restored in another tab, so it can be picked now.
   */
  get refusal(): string | null {
    const r = this.#refused;
    if (!r || r.byServer) return r?.text ?? null;
    return goalNameRefusal(this.#deps.goals().list ?? [], r.name) === r.text ? r.text : null;
  }

  pick(id: string | null): void {
    this.#turn++;
    this.adding = null;
    this.#refused = null;
    if (id !== this.#deps.value()) this.#deps.onchange(id);
  }

  /** Add the typed name as the trainer's own goal and pick it, unless they picked or added another meanwhile. */
  async add(name: string): Promise<void> {
    const goals = this.#deps.goals();
    if (!goals.list) return;
    const refusal = goalNameRefusal(goals.list, name);
    this.#refused = refusal ? { name, text: refusal, byServer: false } : null;
    const turn = ++this.#turn;
    this.adding = refusal ? null : name;
    if (refusal) return;
    try {
      const made = await goals.add(name);
      if (turn === this.#turn) this.pick(made.id);
    } catch (err) {
      if (turn !== this.#turn) return;
      this.adding = null;
      // taken by a goal archived elsewhere: the list was read again, and says where to restore it
      const refusal = goalNameRefusal(goals.list ?? [], name);
      this.#refused = { name, text: refusal ?? ((err as Error).message || "Couldn't add the goal."), byServer: !refusal };
    }
  }
}
