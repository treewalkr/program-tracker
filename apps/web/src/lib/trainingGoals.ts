import { TRAINING_GOAL_NAME_MAX, normalizeGoalName } from "@pt/shared";
import type { TrainingGoalDto } from "$lib/api/types";
import type { SelectOption } from "$lib/ui/select/options";

/**
 * What the training goal picker offers and refuses (`TrainingGoalPicker.svelte`), and how a form
 * starts from a member's current block. Pure, so the rules are tested without a page.
 */

/** The picker's "No goal" row: the combobox holds strings only. */
export const NO_GOAL = "";

/** The rows: "No goal", the presets, the trainer's own. An archived goal shows only while it is the one picked. */
export function goalOptions(goals: readonly TrainingGoalDto[], value: string | null, currentName?: string | null): SelectOption[] {
  const row = (g: TrainingGoalDto, group: string): SelectOption => ({ value: g.id, label: g.name, group, ...(g.archivedAt ? { tag: "Archived" } : {}) });
  const shown = goals.filter((g) => !g.archivedAt || g.id === value);
  return [
    { value: NO_GOAL, label: "No goal" },
    // the list didn't load (or doesn't have it): the goal still reads by the name the program keeps
    ...(value && !goals.some((g) => g.id === value) ? [{ value, label: currentName || "Goal" }] : []),
    ...shown.filter((g) => g.presetKey).map((g) => row(g, "Presets")),
    ...shown.filter((g) => !g.presetKey).map((g) => row(g, "Your goals")),
  ];
}

/** Why a typed name can't be added as a goal, or null. An archived goal of that name is named, as the list hides it. */
export function goalNameRefusal(goals: readonly TrainingGoalDto[], raw: string): string | null {
  const name = normalizeGoalName(raw);
  if (!name) return "Type a name for the goal.";
  if (name.length > TRAINING_GOAL_NAME_MAX) return `A goal name is at most ${TRAINING_GOAL_NAME_MAX} characters.`;
  const same = goals.find((g) => g.name.toLowerCase() === name.toLowerCase());
  if (same?.archivedAt) return `“${same.name}” is archived. Restore it under Manage goals.`;
  return same ? `“${same.name}” is already a goal.` : null;
}

/** The goal a new hand-built block opens with: the member's current block's, unless it was archived since. */
export function nextBlockGoal(goals: readonly TrainingGoalDto[] | null, current: { goalId?: string | null } | null | undefined): string | null {
  const id = current?.goalId ?? null;
  return id && goals?.some((g) => g.id === id && !g.archivedAt) ? id : null;
}

/**
 * The goal "Try again" sends for a draft that failed: the one it had, or absent (inherit the
 * program's) when it was archived or deleted since, as sending it again could only be refused.
 */
export function retryGoal(goals: readonly TrainingGoalDto[] | null, goalId: string | null | undefined): string | null | undefined {
  if (!goalId || !goals) return goalId;
  return goals.some((g) => g.id === goalId && !g.archivedAt) ? goalId : undefined;
}

/** What a form says when the goal it was kept with is gone. */
export const GOAL_GONE = "The training goal this draft had was deleted, so it has no goal now. Pick another if you want one.";
export const GOAL_ARCHIVED = "The training goal this draft had was archived, so it has no goal now. Pick another if you want one.";

/**
 * A form kept on this device, against the goals as they are now: a goal deleted or archived since
 * is cleared, with a line to say so (saving it would be refused). Goals that didn't load (null)
 * clear nothing.
 */
export function keptGoal(
  goalId: string | null | undefined,
  goals: readonly TrainingGoalDto[] | null,
): { goalId: string | null; notice: string | null } {
  if (!goalId) return { goalId: null, notice: null };
  if (!goals) return { goalId, notice: null };
  const goal = goals.find((g) => g.id === goalId);
  if (!goal) return { goalId: null, notice: GOAL_GONE };
  return goal.archivedAt ? { goalId: null, notice: GOAL_ARCHIVED } : { goalId, notice: null };
}
