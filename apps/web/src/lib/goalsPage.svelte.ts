import type { TrainerApi, TrainingGoalDto, TrainingGoalPatch } from "$lib/api/types";

type GoalsApi = Pick<TrainerApi, "trainingGoals" | "createTrainingGoal" | "patchTrainingGoal" | "deleteTrainingGoal">;

/** The Training goals page: the list, adding, renaming, archiving and deleting, and what went wrong. */
export class GoalsPage {
  #api: GoalsApi;
  goals = $state<TrainingGoalDto[]>([]);
  loaded = $state(false);
  error = $state<string | null>(null);
  newName = $state("");
  adding = $state(false);
  /** "Added X.", after an add. */
  added = $state<string | null>(null);

  constructor(api: GoalsApi) {
    this.#api = api;
  }

  readonly presets = $derived(this.goals.filter((g) => !g.archivedAt && g.presetKey));
  readonly own = $derived(this.goals.filter((g) => !g.archivedAt && !g.presetKey));
  readonly archived = $derived(this.goals.filter((g) => g.archivedAt));

  async #run(fn: () => Promise<void>): Promise<void> {
    this.error = null;
    try {
      await fn();
    } catch (e) {
      this.error = (e as Error).message;
    }
  }

  async load(): Promise<void> {
    await this.#run(async () => void (this.goals = await this.#api.trainingGoals()));
    this.loaded = true;
  }

  /** The new goal's name as typed. An edit answers the last refusal, so it goes. */
  type(name: string): void {
    if (name !== this.newName) this.error = null;
    this.newName = name;
    if (name) this.added = null;
  }

  /** Returns the goal added, or null when it wasn't. */
  async add(): Promise<TrainingGoalDto | null> {
    if (!this.newName.trim() || this.adding) return null;
    this.adding = true;
    let made: TrainingGoalDto | null = null;
    await this.#run(async () => {
      const row = await this.#api.createTrainingGoal(this.newName);
      this.goals = [...this.goals, row];
      this.newName = "";
      this.added = `Added ${row.name}.`;
      made = row;
    });
    this.adding = false;
    return made;
  }

  patch(g: TrainingGoalDto, change: TrainingGoalPatch): Promise<void> {
    return this.#run(async () => {
      const row = await this.#api.patchTrainingGoal(g.id, change);
      this.goals = this.goals.map((x) => (x.id === row.id ? row : x));
    });
  }

  remove(g: TrainingGoalDto): Promise<void> {
    return this.#run(async () => {
      await this.#api.deleteTrainingGoal(g.id);
      this.goals = this.goals.filter((x) => x.id !== g.id);
    });
  }
}
