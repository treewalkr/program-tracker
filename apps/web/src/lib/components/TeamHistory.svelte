<script lang="ts">
  /**
   * A team's history, newest first: what changed, who changed it, how long ago. Shared by the
   * admin's team panel (Platform → Trainers) and the owner's Settings → Team. Shows nothing while
   * it loads or when there is nothing yet; one line when it couldn't load.
   */
  import { ago } from "$lib/draftReview";
  import { teamEventText } from "$lib/teamHistory";
  import type { TeamEvent } from "$lib/api/admin";

  interface Props {
    events: TeamEvent[] | null;
    error?: string | null;
    /** The section's accessible name ("History of Kai's Studio"). */
    label: string;
    /** Who a line names when the account that made the change is gone. */
    actorFallback?: string;
  }

  let { events, error = null, label, actorFallback = "a deleted account" }: Props = $props();
</script>

{#if error}
  <p class="subtle">Couldn't load the team's history — {error}</p>
{:else if events?.length}
  <section class="history" aria-label={label}>
    <div class="head">History</div>
    <ol>
      {#each events as e (e.id)}
        <li>
          <span class="what">{teamEventText(e)}</span>
          <span class="subtle by">{e.actorName ?? actorFallback} · <time datetime={e.at} title={new Date(e.at).toLocaleString()}>{ago(e.at)}</time></span>
        </li>
      {/each}
    </ol>
  </section>
{/if}

<style>
  .history { display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--line-soft); padding-top: 10px; }
  .head { font: 600 12px var(--font-ui); color: var(--muted); }
  ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 240px; overflow-y: auto; }
  li { display: flex; gap: 4px 10px; flex-wrap: wrap; align-items: baseline; font-size: 13px; min-width: 0; }
  .what { flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
  .by { white-space: nowrap; }
  .subtle { color: var(--muted); font-size: 12px; margin: 0; }
</style>
