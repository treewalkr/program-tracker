<script lang="ts">
  import { EXAMPLE_LEVELS } from "@pt/shared";
  import type { ExampleMark } from "$lib/programEditing";
  import Button from "$lib/ui/Button.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import InputNote from "$lib/ui/InputNote.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";

  /**
   * An example's goal, level and note: "Mark as an example" on a program or an approved draft, and
   * Edit on one already in the library. Goal is required (members are matched on it and the level).
   */
  interface Props {
    /** Starting values (an example being edited); empty for a new one. */
    initial?: ExampleMark;
    /** One line over the fields. */
    lead?: string;
    submitLabel: string;
    busyLabel: string;
    busy?: boolean;
    error?: string | null;
    /** Its id, for `aria-controls` on the button that opens it. */
    id?: string;
    onsubmit: (mark: ExampleMark) => void;
    oncancel: () => void;
  }

  let { initial = { goal: "", level: "intermediate", note: "" }, lead, submitLabel, busyLabel, busy = false, error = null, id, onsubmit, oncancel }: Props = $props();

  // A form starts from its initial values; later changes to them don't reset what the trainer typed.
  // svelte-ignore state_referenced_locally
  let mark = $state<ExampleMark>({ ...initial });
  const LEVELS = EXAMPLE_LEVELS.map((l) => ({ value: l, label: l.charAt(0).toUpperCase() + l.slice(1) }));

  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!mark.goal.trim() || busy) return;
    onsubmit($state.snapshot(mark));
  }
</script>

<form class="mark" {id} aria-label={submitLabel} onsubmit={submit}>
  {#if lead}<p class="lead">{lead}</p>{/if}
  <InputField label="Goal" placeholder="e.g. strength, hypertrophy, general fitness" maxlength={120} bind:value={mark.goal} />
  <Segmented label="Level" lead="Level" value={mark.level} onchange={(v) => (mark.level = v)} items={LEVELS} />
  <InputNote label="Note" optional rows={2} maxlength={500} placeholder="When to reuse this block" bind:value={mark.note} />
  <div class="acts">
    {#if error}<span class="why bad" role="alert">{error}</span>{/if}
    <Button small variant="ghost" type="button" onclick={oncancel}>Cancel</Button>
    <Button small variant="primary" type="submit" disabled={busy || !mark.goal.trim()}>{busy ? busyLabel : submitLabel}</Button>
  </div>
</form>

<style>
  .mark {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
  }
  .lead {
    margin: 0;
    font-size: 12.5px;
    color: var(--muted);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }
  .why {
    flex: 1 1 100%;
    font-size: 12px;
  }
  .bad {
    color: var(--bad-ink);
  }
</style>
