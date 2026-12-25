<script lang="ts">
  import type { GoalList } from "$lib/goalList.svelte";
  import { GoalPicker } from "$lib/goalPicker.svelte";
  import { NO_GOAL, goalOptions } from "$lib/trainingGoals";
  import SelectCombobox from "$lib/ui/SelectCombobox.svelte";

  /**
   * What a training block is for: one goal, a preset or the trainer's own, or none (optional
   * everywhere). A search combobox (Select 06) over "No goal", the presets and the trainer's
   * goals. Typing a new name adds it as their own goal and picks it. An archived goal is offered
   * only while it is the one picked. Callers show it with `programs.write`, and pass `canAdd`
   * with `library.write` (roleGates.ts). `value` is the caller's: a pick calls `onchange` and shows
   * once the caller takes it, so a save that fails puts the old goal back. The field is never
   * disabled for a save or an add of its own: that would drop the keyboard's focus.
   */
  interface Props {
    /** The page's goals; until they're read the picker shows what it has and can't change it. */
    goals: GoalList;
    /** The goal picked; null = no goal. */
    value: string | null;
    /** The picked goal's name as its program keeps it, for when the list hasn't got it. */
    currentName?: string | null;
    onchange: (goalId: string | null) => void;
    /** Offer "Add" for a typed name, and Manage goals. */
    canAdd?: boolean;
    label?: string;
    hint?: string;
    disabled?: boolean;
    /** Why the last pick wasn't saved. */
    error?: string | null;
  }

  let { goals, value, currentName = null, onchange, canAdd = false, label = "Training goal", hint, disabled = false, error = null }: Props = $props();

  const picker = new GoalPicker({ goals: () => goals, value: () => value ?? null, onchange: (id) => onchange(id) });
  const options = $derived(goalOptions(goals.list ?? [], value, currentName));
</script>

<div class="goal">
  <div class="row">
    <!-- visible twin of the combobox's aria-label -->
    <span class="lbl" aria-hidden="true">{label}</span>
    {#if canAdd}<a class="manage" href="/training-goals" target="_blank" rel="noopener">Manage goals</a>{/if}
  </div>
  <SelectCombobox
    {label}
    {options}
    bind:value={() => value ?? NO_GOAL, (v) => picker.pick(v === NO_GOAL ? null : v)}
    oncreate={canAdd && goals.list ? (name) => void picker.add(name) : undefined}
    createLabel={(q) => `Add “${q}” as a goal`}
    placeholder={canAdd ? "Search or add a goal…" : "Search goals…"}
    emptyText="No goals match"
    disabled={disabled || !goals.list}
  />
  {#if picker.refusal || error}<p class="err" role="alert">{picker.refusal ?? error}</p>{:else if picker.adding || hint}<p class="hint" role="status">{picker.adding ? `Adding “${picker.adding}”…` : hint}</p>{/if}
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
