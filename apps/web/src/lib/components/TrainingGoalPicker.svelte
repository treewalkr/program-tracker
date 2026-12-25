<script lang="ts">
  import type { TrainingGoalDto } from "$lib/api/types";
  import { NO_GOAL, goalNameRefusal, goalOptions } from "$lib/trainingGoals";
  import SelectCombobox from "$lib/ui/SelectCombobox.svelte";

  /**
   * What a training block is for: one goal, a preset or the trainer's own, or none (optional
   * everywhere). A search combobox (Select 06) over "No goal", the presets and the trainer's
   * goals. Typing a new name adds it as their own goal and picks it. An archived goal is offered
   * only while it is the one picked. Callers show it with `programs.write`, and pass `oncreate`
   * with `library.write` (roleGates.ts). `value` is the caller's: a pick calls `onchange` and shows
   * once the caller takes it, so a save that fails puts the old goal back.
   */
  interface Props {
    /** Every goal, archived included; null while loading or when the list couldn't be read. */
    goals: TrainingGoalDto[] | null;
    /** The goal picked; null = no goal. */
    value: string | null;
    /** The picked goal's name as its program keeps it, for when the list hasn't got it. */
    currentName?: string | null;
    onchange: (goalId: string | null) => void;
    /** Saves a new goal and returns it. Omit to hide "Add". */
    oncreate?: (name: string) => Promise<TrainingGoalDto>;
    label?: string;
    hint?: string;
    disabled?: boolean;
    /** Why the last pick wasn't saved. */
    error?: string | null;
  }

  let { goals, value, currentName = null, onchange, oncreate, label = "Training goal", hint, disabled = false, error = null }: Props = $props();

  let adding = $state(false);
  let refusal = $state<string | null>(null);

  const options = $derived(goalOptions(goals ?? [], value, currentName));

  function pick(id: string | null) {
    refusal = null;
    if (id !== (value ?? null)) onchange(id);
  }

  async function add(name: string) {
    if (!oncreate || !goals || adding) return;
    refusal = goalNameRefusal(goals, name);
    if (refusal) return;
    adding = true;
    try {
      pick((await oncreate(name)).id);
    } catch (err) {
      refusal = (err as Error).message || "Couldn't add the goal.";
    } finally {
      adding = false;
    }
  }
</script>

<div class="goal">
  <div class="row">
    <!-- visible twin of the combobox's aria-label -->
    <span class="lbl" aria-hidden="true">{label}</span>
    {#if oncreate}<a class="manage" href="/training-goals" target="_blank" rel="noopener">Manage goals</a>{/if}
  </div>
  <SelectCombobox
    {label}
    {options}
    bind:value={() => value ?? NO_GOAL, (v) => pick(v === NO_GOAL ? null : v)}
    oncreate={oncreate && goals ? add : undefined}
    createLabel={(q) => `Add “${q}” as a goal`}
    placeholder={oncreate ? "Search or add a goal…" : "Search goals…"}
    emptyText="No goals match"
    disabled={disabled || adding || !goals}
  />
  {#if refusal || error}<p class="err" role="alert">{refusal ?? error}</p>{:else if hint}<p class="hint">{hint}</p>{/if}
</div>

<style>
  /* as wide as the combobox grows, so "Manage goals" ends where the field does */
  .goal { display: grid; gap: 4px; min-width: 0; max-width: 340px; }
  .row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .lbl { font: 500 12px var(--font-ui); color: var(--ink); }
  .manage { font-size: 12px; }
  .hint { margin: 0; font: 400 12px/1.4 var(--font-ui); color: var(--muted); }
  /* A finger-sized link that doesn't push the field down. */
  @media (max-width: 720px), (pointer: coarse) {
    .manage { display: inline-flex; align-items: center; min-height: 40px; margin-block: -12px; }
  }
</style>
