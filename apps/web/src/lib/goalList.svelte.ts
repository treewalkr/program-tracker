import type { TrainerApi, TrainingGoalDto } from "$lib/api/types";

export type GoalListApi = Pick<TrainerApi, "trainingGoals" | "createTrainingGoal">;

/**
 * The account's training goals as a page holds them: read once, however many
 * pickers show them. `list` is null until read, and stays null when it couldn't
 * be: "unknown" must never look like "no goals" (a form would drop its own).
 */
export class GoalList {
  #api: GoalListApi;
  list = $state<TrainingGoalDto[] | null>(null);
  #reading: Promise<void> | null = null;

  constructor(api: GoalListApi) {
    this.#api = api;
  }

  /** Read the goals unless they're here (or on their way). Never rejects. */
  ensure(): Promise<void> {
    if (this.list) return Promise.resolve();
    return (this.#reading ??= this.#read().finally(() => (this.#reading = null)));
  }

  async #read(): Promise<void> {
    try {
      this.list = await this.#api.trainingGoals();
    } catch {
      // list stays as it is; the next ensure asks again
    }
  }

  nameOf(id: string | null | undefined): string | null {
    return (id && this.list?.find((g) => g.id === id)?.name) || null;
  }

  /** Save a goal of the trainer's own and put it in the list. */
  async add(name: string): Promise<TrainingGoalDto> {
    const created = await this.#api.createTrainingGoal(name);
    this.put(created);
    return created;
  }

  /** The server's copy of one goal: replaces it, or joins the end. */
  put(goal: TrainingGoalDto): void {
    const list = this.list ?? [];
    this.list = list.some((g) => g.id === goal.id) ? list.map((g) => (g.id === goal.id ? goal : g)) : [...list, goal];
  }
}
