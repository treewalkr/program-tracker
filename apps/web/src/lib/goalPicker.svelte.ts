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
  /** Why the typed name wasn't added. */
  refusal = $state<string | null>(null);

  constructor(deps: GoalPickerDeps) {
    this.#deps = deps;
  }

  pick(id: string | null): void {
    this.refusal = null;
    if (id !== this.#deps.value()) this.#deps.onchange(id);
  }

  /** Add the typed name as the trainer's own goal and pick it. */
  async add(name: string): Promise<void> {
    const goals = this.#deps.goals();
    if (!goals.list || this.adding !== null) return;
    this.refusal = goalNameRefusal(goals.list, name);
    if (this.refusal) return;
    this.adding = name;
    try {
      this.pick((await goals.add(name)).id);
    } catch (err) {
      this.refusal = (err as Error).message || "Couldn't add the goal.";
    } finally {
      this.adding = null;
    }
  }
}
