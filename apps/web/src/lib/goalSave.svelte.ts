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

/**
 * A program's training goal, saved as it is picked (the program page and the plan chat's panel):
 * shown at once, no new version, and a refused save puts the old goal back.
 */
export class GoalSave {
  #deps: GoalSaveDeps;
  saving = $state(false);
  error = $state<string | null>(null);

  constructor(deps: GoalSaveDeps) {
    this.#deps = deps;
  }

  async pick(goalId: string | null): Promise<boolean> {
    const { api, goals, program, onsaved } = this.#deps;
    const p = program();
    if (!p || this.saving) return false;
    // onto the program on screen: a save of the weeks may replace it meanwhile
    const show = (g: Goal) => {
      const now = program();
      if (now?.id === p.id) Object.assign(now, { goalId: g.goalId, goalName: g.goalName });
    };
    const before: Goal = { goalId: p.goalId, goalName: p.goalName };
    this.saving = true;
    this.error = null;
    show({ goalId, goalName: goals.nameOf(goalId) });
    try {
      const saved = await api.saveProgramGoal(p.id, goalId);
      show(saved);
      onsaved?.(saved);
      return true;
    } catch (e) {
      show(before);
      this.error = (e as Error).message || "Couldn't save the goal. Try again.";
      return false;
    } finally {
      this.saving = false;
    }
  }
}
