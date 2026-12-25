<script lang="ts">
  import { fmtTonnage as tonnage } from "$lib/units.svelte";
  import type { ProgramPhasingDto, ProgramWeekDto, WeekDirective, WeekMetric } from "$lib/api/types";
  import type { OneRepMaxes } from "@pt/shared";
  import { phasingToRows, progressionPreview, rowsToPhasing, type PhasingRow } from "$lib/phasing";
  import { weekList, weekSpan } from "$lib/programEdit";
  import WeekPlanRows from "./WeekPlanRows.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import Note from "$lib/ui/Note.svelte";

  let {
    phasing = $bindable(),
    weeksCount,
    weeks = null,
    oneRepMaxes = null,
    hasLogs,
    onapply,
  }: {
    phasing: ProgramPhasingDto | null | undefined;
    weeksCount: number;
    /** The program's weeks; with `onapply`, "Preview progression" generates weeks 2…n from W1. */
    weeks?: ProgramWeekDto[] | null;
    /** The client's 1RMs, for the planned volume in the preview. */
    oneRepMaxes?: OneRepMaxes | null;
    /** Weeks with logs: the preview says so and Write weeks leaves them as they are. */
    hasLogs?: (week: number) => boolean;
    /** Writes the generated weeks into the program (unsaved until the trainer saves). */
    onapply?: (weeks: ProgramWeekDto[]) => void;
  } = $props();

  let enabled = $state(phasing != null);
  let phase = $state(phasing?.phase ?? "accumulation");
  let nextPhase = $state(phasing?.nextPhase ?? "");
  // svelte-ignore state_referenced_locally
  let rows = $state<PhasingRow[]>(
    phasingToRows(phasing ?? null).length > 0
      ? phasingToRows(phasing ?? null)
      : Array.from({ length: Math.max(2, weeksCount) }, (_, i) => ({
          directive: (i === weeksCount - 1 ? "deload" : i === 0 ? "base" : "+volume") as WeekDirective,
          metric: (i > 0 && i < weeksCount - 1 ? "overall_volume" : "") as WeekMetric | "",
          deltaPercent: i > 0 && i < weeksCount - 1 ? 5 : null,
        }))
  );

  const plannedWeeks = $derived(Math.max(rows.length, weeksCount));
  /** Plan rows past the last written week: they don't make the block longer (blockLength). */
  const unwritten = $derived(rows.length > weeksCount ? { from: weeksCount + 1, to: rows.length } : null);

  const hasRules = $derived(rows.some((r, i) => i > 0 && r.progKind && r.progAmount));
  let previewOpen = $state(false);
  const preview = $derived(previewOpen && weeks && phasing ? progressionPreview(weeks, phasing, oneRepMaxes, hasLogs) : null);
  const fmtTonnage = (t: number) => tonnage(t, undefined, " ");
  const MAX_CHANGES = 6;

  function apply() {
    if (!preview || !onapply) return;
    onapply(preview.weeks);
    previewOpen = false;
  }

  /** What the editor holds. Opening it writes nothing: the seeded rows are a suggestion until a field changes. */
  const held = $derived(JSON.stringify([enabled, phase, nextPhase, rows, weeksCount]));
  // svelte-ignore state_referenced_locally
  const opened = held;
  let touched = false;

  $effect(() => {
    if (!touched && held === opened) return;
    touched = true;
    if (!enabled) {
      phasing = null;
    } else {
      phasing = rowsToPhasing(rows, phase, nextPhase, weeksCount);
    }
  });
</script>

<div class="phasing-editor">
  <label class="enable-label">
    <input type="checkbox" bind:checked={enabled} />
    <span>Periodization plan</span>
  </label>

  {#if enabled}
    <div class="phase-inputs">
      <InputField label="Current phase" maxlength={120} placeholder="e.g. Accumulation" bind:value={phase} />
      <InputField label="Next phase" maxlength={120} placeholder="e.g. Intensification (optional)" bind:value={nextPhase} />
    </div>

    <div class="meta-row">
      <span class="derived-val">Planned: {plannedWeeks} weeks{#if unwritten}{` · ${weeksCount} written`}{/if}</span>
    </div>
    {#if unwritten}
      <Note tone="warn" class="unwritten-note">
        {unwritten.from === unwritten.to ? `Week ${unwritten.from} isn't` : `Weeks ${unwritten.from}–${unwritten.to} aren't`} written yet. The block ends after week {weeksCount} until you add them (Preview progression, or add a week).
      </Note>
    {/if}

    <WeekPlanRows bind:rows>
      {#snippet actions()}
        {#if onapply && weeks}
          <button
            type="button"
            class="btn ghost small"
            disabled={!hasRules}
            title={hasRules
              ? weeks.some((w) => w.rotation)
                ? "Generate later A weeks from W1 and B weeks from W2, with each week's rule"
                : "Generate weeks 2 onward from week 1 with each week's rule"
              : "Set a progression rule on a week first"}
            aria-expanded={previewOpen}
            onclick={() => (previewOpen = !previewOpen)}>Preview progression</button
          >
        {/if}
      {/snippet}
    </WeekPlanRows>

    {#if preview}
      <section class="prog-preview" aria-label="Progression preview">
        <p class="prog-lead">
          {#if preview.written.length === 0}
            Every week after week 1 has logs, so there's nothing to write.
          {:else}
            {weekSpan(preview.written)} rebuilt from week 1. Replaces what {preview.written.length === 1 ? "that week holds" : "those weeks hold"} now, except sessions week 1 doesn't have; nothing is saved until you save the program.{#if preview.logged.length > 0}{" "}{weekList(preview.logged)} {preview.logged.length === 1 ? "has logs, so it stays" : "have logs, so they stay"} as {preview.logged.length === 1 ? "it is" : "they are"}.{/if}
          {/if}
        </p>
        <ol class="prog-weeks">
          {#each preview.rows as row (row.week)}
            <li>
              <div class="prog-head">
                <span class="wk">W{row.week}</span>
                <span class="prog-rule">{row.rule}</span>
                <span class="prog-vol">{row.planned == null ? "no planned loads" : `${fmtTonnage(row.planned)} planned`}</span>
              </div>
              {#if row.isNew}
                <p class="prog-none">New week</p>
              {:else if row.changes.length === 0}
                <p class="prog-none">No change</p>
              {:else}
                <ul class="prog-changes">
                  {#each row.changes.slice(0, MAX_CHANGES) as c, ci (ci)}
                    <li><span class="prog-ex">{c.exercise}</span> {c.from ?? "—"} → {c.to ?? "—"}</li>
                  {/each}
                  {#if row.changes.length > MAX_CHANGES}<li class="prog-none">and {row.changes.length - MAX_CHANGES} more</li>{/if}
                </ul>
              {/if}
            </li>
          {/each}
        </ol>
        <div class="add-row">
          {#if preview.written.length > 0}
            <button type="button" class="btn small" onclick={apply}>Write {weekSpan(preview.written)}</button>
          {/if}
          <button type="button" class="btn ghost small" onclick={() => (previewOpen = false)}>Cancel</button>
        </div>
      </section>
    {/if}
  {/if}
</div>

<style>
  .phasing-editor {
    border-top: 1px solid var(--line);
    padding-top: 14px;
    margin-top: 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .enable-label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    font-weight: 600;
  }
  .phase-inputs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .phasing-editor :global(.unwritten-note) { margin: 0; }
  .meta-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 4px;
  }
  .derived-val {
    font: 600 13px var(--font-mono);
    color: var(--muted);
  }
  .wk {
    font: 500 12px var(--font-mono);
    width: 28px;
    color: var(--muted);
  }
  .prog-preview {
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--well);
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .prog-lead { margin: 0; font-size: 13px; color: var(--muted); }
  .prog-weeks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .prog-head { display: flex; align-items: baseline; gap: 10px; }
  .prog-rule { font-weight: 600; font-size: 13px; }
  .prog-vol { margin-left: auto; font: 12px var(--font-mono); color: var(--muted); font-variant-numeric: tabular-nums; }
  .prog-changes { margin: 2px 0 0 38px; padding: 0; list-style: none; font-size: 12.5px; font-variant-numeric: tabular-nums; }
  .prog-ex { font-weight: 500; }
  .prog-none { margin: 2px 0 0 38px; font-size: 12.5px; color: var(--muted); }
  .add-row {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-top: 4px;
  }
</style>
