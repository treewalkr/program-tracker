import type { ProgramDto, TrainerApi } from "$lib/api/types";
import type { GoalList } from "$lib/goalList.svelte";

type Goal = Pick<ProgramDto, "goalId" | "goalName">;

export interface GoalSaveDeps {
  api: Pick<TrainerApi, "saveProgramGoal">;
  goals: GoalList;
  /** The program on screen: its goal is changed in place, its weeks and unsaved edits are left alone. */
  program: () => ProgramDto | null;
  onsaved?: (saved: ProgramDto) => void;
}

/** One program's saves: what the server holds, and the pick still to send. */
interface Job {
  saved: Goal;
  /** The newest pick not sent yet; undefined = none waiting. */
  next?: string | null;
  running: Promise<boolean> | null;
}

/**
 * A program's training goal, saved as it is picked (the program page and the plan chat's panel):
 * shown at once, no new version, and a refused save puts the old goal back. The picker stays usable
 * while a save runs: saves go one at a time, so they can't land out of order, and of the picks made
 * meanwhile the last one is sent.
 */
export class GoalSave {
  #deps: GoalSaveDeps;
  #jobs = new Map<string, Job>();
  saving = $state(false);
  error = $state<string | null>(null);

  constructor(deps: GoalSaveDeps) {
    this.#deps = deps;
  }

  /** Resolves once nothing is left to send: true = the last pick was saved. */
  pick(goalId: string | null): Promise<boolean> {
    const p = this.#deps.program();
    if (!p) return Promise.resolve(false);
    let job = this.#jobs.get(p.id);
    if (!job) this.#jobs.set(p.id, (job = { saved: { goalId: p.goalId, goalName: p.goalName }, running: null }));
    job.next = goalId;
    this.error = null;
    this.saving = true;
    this.#show(p.id, { goalId, goalName: this.#deps.goals.nameOf(goalId) });
    return (job.running ??= this.#run(p.id, job));
  }

  /** Onto the program on screen: a save of the weeks may have replaced it, or the page moved to another. */
  #show(id: string, g: Goal): void {
    const now = this.#deps.program();
    if (now?.id === id) Object.assign(now, { goalId: g.goalId, goalName: g.goalName });
  }

  async #run(id: string, job: Job): Promise<boolean> {
    let last: ProgramDto | null = null;
    let failed: string | null = null;
    while (job.next !== undefined) {
      const goalId = job.next;
      job.next = undefined;
      try {
        last = await this.#deps.api.saveProgramGoal(id, goalId);
        job.saved = { goalId: last.goalId, goalName: last.goalName };
        failed = null;
      } catch (e) {
        failed = (e as Error).message || "Couldn't save the goal. Try again.";
      }
    }
    this.#jobs.delete(id);
    this.#show(id, job.saved);
    this.saving = this.#jobs.size > 0;
    if (failed && this.#deps.program()?.id === id) this.error = failed;
    if (last) this.#deps.onsaved?.(last);
    return failed === null;
  }
}
