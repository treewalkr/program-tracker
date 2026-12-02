<script lang="ts">
  import type { GenerationDto } from "$lib/api/types";
  import { shortReason } from "$lib/generationWatch.svelte";
  import Button from "$lib/ui/Button.svelte";
  import GeneratingState from "$lib/ui/GeneratingState.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Pill from "$lib/ui/Pill.svelte";

  /**
   * One AI draft in the plan chat: a block, a week or a fill, from its brief. A button opens it in
   * the canvas beside the chat; the week cells fill once the draft is written (the draft arrives
   * whole, not week by week). While it is written it carries the progress (elapsed time, model,
   * Cancel); a failed draft says so and offers Try again. The card follows the draft's newest
   * version, so it says v2 once a change is built.
   */
  interface Props {
    /** The first version (the brief's draft): its status drives the card. */
    generation: GenerationDto;
    /** The newest version in its chain (the one the canvas opens on). */
    latest: GenerationDto;
    version: number;
    /** "Hypertrophy Block 2", when the draft adds to a live program. */
    programName?: string | null;
    /** Week numbers the draft writes, known before it lands (from the brief); the draft's own once it does. */
    weeks?: number[];
    /** The canvas shows this draft now. */
    open?: boolean;
    providerLabel?: string;
    cancelling?: boolean;
    onopen?: () => void;
    oncancel?: () => void;
    /** Failed: run the same brief again (absent when this page no longer holds it). */
    onretry?: () => void;
    /** Failed: open a fresh brief. */
    onbrief?: () => void;
  }

  let {
    generation: g,
    latest,
    version,
    programName = null,
    weeks = [],
    open = false,
    providerLabel = "",
    cancelling = false,
    onopen,
    oncancel,
    onretry,
    onbrief,
  }: Props = $props();

  const writing = $derived(g.status === "pending");
  const failed = $derived(g.status === "failed_provider" || g.status === "failed_validation");
  const cancelled = $derived(g.status === "cancelled");
  const ready = $derived(!!latest.draft && !writing && !failed && !cancelled);
  const draftWeeks = $derived(latest.draft?.weeks.map((w) => w.week) ?? []);
  const cells = $derived(draftWeeks.length ? draftWeeks : weeks);
  const sessions = $derived(latest.draft?.weeks[0]?.sessions.length ?? null);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const range = $derived(cells.length > 1 ? `Weeks ${cells[0]}–${cells[cells.length - 1]}` : cells.length ? `Week ${cells[0]}` : "");
  const title = $derived(
    latest.draft?.name ??
      (g.kind === "week" ? `Week ${g.targetWeek ?? ""} draft`.replace("  ", " ") : g.kind === "fill" ? "Fill draft" : "Block draft"),
  );
  const meta = $derived(
    [
      g.kind === "block" ? (cells.length ? plural(cells.length, "week") : null) : range,
      g.kind !== "block" && programName ? `adds to ${programName}` : null,
      g.kind === "block" && sessions ? plural(sessions, "session") : null,
      ready ? `v${version}` : null,
      // The examples the AI was shown, credited as the review credits them.
      ready && latest.exampleProgramIds.length ? `shaped by ${plural(latest.exampleProgramIds.length, "example program")}` : null,
      latest.status === "approved" ? "approved" : null,
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const what = $derived(g.kind === "week" ? `Writing week ${g.targetWeek ?? ""}…` : g.kind === "fill" ? `Writing ${range.toLowerCase() || "the weeks"}…` : `Writing ${cells.length ? plural(cells.length, "week") : "the block"}…`);
</script>

<!-- Focusable (not in the tab order) so focus can land here when Generate's button gives way to this card. -->
<div class="dcard" class:open class:off={failed || cancelled} role="group" aria-label={title} tabindex="-1">
  <button type="button" class="art" disabled={!ready} aria-pressed={ready ? open : undefined} onclick={() => onopen?.()}>
    <span class="ico" aria-hidden="true"><Icon name={failed ? "x" : "layers"} /></span>
    <span class="t">{title}</span>
    {#if ready}<span class="go">{open ? "Open beside" : "Open"} <Icon name="arrow-right" /></span>{/if}
    <span class="meta">{failed ? "Didn't finish" : cancelled ? "Cancelled · nothing was saved" : meta}</span>
  </button>
  {#if cells.length}
    <div class="cells" role="img" aria-label={ready ? `${plural(cells.length, "week")} written` : writing ? `${plural(cells.length, "week")} being written` : "No weeks written"}>
      {#each cells as w (w)}
        <span class="cell" class:done={ready} class:wait={writing}><i></i><span>W{w}</span></span>
      {/each}
    </div>
  {/if}

  {#if writing}
    <div class="prog">
      <GeneratingState
        startedAt={g.createdAt}
        {providerLabel}
        model={g.model}
        title={what}
        note="You can leave this chat. The draft is written on the server, every week at once, and waits here for your review."
      />
      <div><Button small onclick={() => oncancel?.()} disabled={cancelling}>{cancelling ? "Cancelling…" : "Cancel generation"}</Button></div>
    </div>
  {:else if failed}
    <div class="fail">
      <div class="rows">
        <div><span>Why</span><b>{shortReason(g.error) ?? (g.status === "failed_validation" ? "The draft failed the checks" : "Provider error")}</b></div>
        <div><span>Model</span><b>{providerLabel ? `${providerLabel} · ` : ""}{g.model}</b></div>
        <div><span>Saved</span><b>nothing</b></div>
      </div>
      <div class="foot">
        <Pill tone="bad">{g.status === "failed_validation" ? "failed the checks" : "provider error"}</Pill>
        <span class="grow"></span>
        {#if onbrief}<Button small variant="ghost" onclick={onbrief}>Change the brief</Button>{/if}
        {#if onretry}<Button small variant="primary" onclick={onretry}>Try again</Button>{/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .dcard {
    margin-top: 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--bg);
    overflow: hidden;
    min-width: 0;
  }
  .dcard.open {
    border-color: var(--blue-line);
  }
  .dcard:focus {
    outline: none;
  }
  .dcard:focus-visible {
    box-shadow: 0 0 0 3px var(--focus);
  }
  .art {
    appearance: none;
    width: 100%;
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr) auto;
    grid-template-rows: auto auto;
    column-gap: 12px;
    row-gap: 2px;
    align-items: center;
    padding: 14px 14px 10px;
    border: 0;
    background: none;
    color: var(--ink);
    text-align: left;
    font: inherit;
    cursor: pointer;
  }
  .art:disabled {
    cursor: default;
  }
  .art:not(:disabled):hover .t {
    text-decoration: underline;
  }
  .art:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 3px var(--focus);
    border-radius: 8px;
  }
  .ico {
    grid-row: 1 / span 2;
    width: 40px;
    height: 40px;
    border: 1px solid var(--line);
    border-radius: 8px;
    display: grid;
    place-items: center;
    background: var(--well);
    color: var(--muted);
  }
  .ico :global(svg) {
    width: 18px;
    height: 18px;
  }
  .t {
    font: 600 15px/1.3 var(--font-ui);
    overflow-wrap: anywhere;
  }
  .go {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--blue);
    font: 500 13px/1 var(--font-ui);
    white-space: nowrap;
  }
  .go :global(svg) {
    width: 13px;
    height: 13px;
  }
  .meta {
    grid-column: 2 / span 2;
    color: var(--muted);
    font-size: 13px;
  }
  .cells {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 0 14px 14px 66px;
  }
  .cell {
    display: grid;
    justify-items: center;
    gap: 3px;
    font: 500 10px/1 var(--font-mono);
    color: var(--muted);
  }
  .cell i {
    width: 22px;
    height: 22px;
    border-radius: 4px;
    border: 1px solid var(--line);
    background: var(--well);
  }
  .cell.done i {
    background: var(--good);
    border-color: var(--good);
  }
  .cell.wait i {
    animation: wait 1.6s ease-in-out infinite;
  }
  @keyframes wait {
    50% {
      background: var(--good-bg);
    }
  }
  .prog {
    display: grid;
    gap: 12px;
    padding: 12px 14px 14px;
    border-top: 1px solid var(--line-soft);
    background: var(--well);
  }
  .prog :global(.title) {
    font-size: 14px;
  }
  .fail {
    border-top: 1px solid var(--line-soft);
  }
  .rows {
    display: grid;
    padding: 6px 14px;
  }
  .rows > div {
    display: flex;
    gap: 12px;
    justify-content: space-between;
    padding: 5px 0;
    border-bottom: 1px solid var(--line-soft);
    font-size: 13px;
  }
  .rows > div:last-child {
    border-bottom: 0;
  }
  .rows span {
    color: var(--muted);
    flex: none;
  }
  .rows b {
    font-weight: 500;
    text-align: right;
    overflow-wrap: anywhere;
  }
  .foot {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 14px;
    border-top: 1px solid var(--line-soft);
  }
  .grow {
    flex: 1;
  }
  .off .ico {
    color: var(--bad);
  }
  @media (max-width: 520px) {
    .cells {
      padding-left: 14px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .cell.wait i {
      animation: none;
    }
  }
</style>
