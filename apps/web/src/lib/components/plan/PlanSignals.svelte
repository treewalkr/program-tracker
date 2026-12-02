<script lang="ts">
  import type { SignalDto } from "$lib/api/types";
  import SignalRow from "$lib/components/SignalRow.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Icon from "$lib/ui/Icon.svelte";

  /**
   * The member's training signals on the plan chat's landing (the member page's list, here): a
   * block ending or a week rolling over. Each opens its brief in the chat (Draft next block, with
   * the signal's note and rule; Generate week N, for one week) or snoozes for a week. A signal
   * with neither action keeps its link, when it has one.
   */
  interface Props {
    signals: SignalDto[];
    /** The signal whose snooze is being saved. */
    snoozing?: string | null;
    /** Snooze failures by signal id. */
    errors?: Record<string, string>;
    ongo: (signal: SignalDto) => void;
    onsnooze: (signal: SignalDto) => void;
  }

  let { signals, snoozing = null, errors = {}, ongo, onsnooze }: Props = $props();
</script>

{#if signals.length}
  <section class="sigs" aria-label="Training signals">
    <h2>Training signals</h2>
    {#each signals as s (s.id)}
      <SignalRow severity={s.severity} title={s.title} evidence={s.evidence} error={errors[s.id] ? `Couldn't snooze: ${errors[s.id]}` : undefined}>
        {#snippet actions()}
          {#if s.targetWeek}
            <Button small variant="primary" onclick={() => ongo(s)}>{#snippet icon()}<Icon name="sparkle" />{/snippet}Generate week {s.targetWeek}</Button>
          {:else if s.prefillNote}
            <Button small variant="primary" onclick={() => ongo(s)}>{#snippet icon()}<Icon name="sparkle" />{/snippet}Draft next block</Button>
          {:else if s.altHref && s.altLabel}
            <Button small href={s.altHref}>{s.altLabel}</Button>
          {/if}
          <button type="button" class="snooze" disabled={snoozing === s.id} onclick={() => onsnooze(s)}>
            {snoozing === s.id ? "Snoozing…" : "Snooze 1 wk"}
          </button>
        {/snippet}
      </SignalRow>
    {/each}
  </section>
{/if}

<style>
  .sigs {
    margin-top: 14px;
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 10px 14px 4px;
    background: var(--bg);
  }
  h2 {
    margin: 0 0 4px;
    font: 500 12px/1.4 var(--font-ui);
    color: var(--muted);
  }
  .sigs :global(.signal) {
    padding: 10px 0;
  }
  .sigs :global(.act) {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .sigs :global(.act svg) {
    width: 14px;
    height: 14px;
  }
  .snooze {
    appearance: none;
    background: none;
    border: 0;
    padding: 4px 2px;
    color: var(--muted);
    font: 500 13px/1.3 var(--font-ui);
    cursor: pointer;
  }
  .snooze:hover {
    color: var(--ink);
  }
  .snooze:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
    border-radius: 4px;
  }
  .snooze:disabled {
    cursor: default;
    opacity: 0.6;
  }
  @media (max-width: 720px), (pointer: coarse) {
    .snooze {
      min-height: 40px;
    }
  }
</style>
