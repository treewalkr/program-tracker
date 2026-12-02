<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon, { type IconName } from "$lib/ui/Icon.svelte";

  /**
   * The plan chat's draft card face, as the mock draws a draft in the thread: an icon tile, the
   * name, "Open →" (or "Open beside" while it's in the canvas), a meta line ("4 weeks · 3 sessions ·
   * v1") and a cell per week. The whole head is one button. AI drafts (DraftCard) add their progress
   * or failure under it (`children`); hand-built drafts (HandTurn) use it as is.
   */
  export interface FaceCell {
    label: string;
    done?: boolean;
    wait?: boolean;
  }
  interface Props {
    title: string;
    meta: string;
    icon?: IconName;
    /** The head's link text ("Open", "Open beside", "Open program"); null = nothing to open yet. */
    go?: string | null;
    /** aria-pressed on the head (the card's draft shows in the canvas); undefined when it isn't a toggle. */
    pressed?: boolean;
    /** Blue edge: what it opens is in the canvas now. */
    open?: boolean;
    /** Dimmed icon in Danger Red: failed or cancelled. */
    off?: boolean;
    cells?: FaceCell[];
    /** What the cells say together ("4 weeks written"). */
    cellsLabel?: string;
    onopen?: () => void;
    children?: Snippet;
  }

  let { title, meta, icon = "layers", go = null, pressed, open = false, off = false, cells = [], cellsLabel = "", onopen, children }: Props = $props();
</script>

<!-- Focusable (not in the tab order) so focus can land here when the button that made it gives way. -->
<div class="dcard" class:open class:off role="group" aria-label={title} tabindex="-1">
  <button type="button" class="art" disabled={!go} aria-pressed={go ? pressed : undefined} onclick={() => onopen?.()}>
    <span class="ico" aria-hidden="true"><Icon name={icon} /></span>
    <span class="t">{title}</span>
    {#if go}<span class="go">{go} <Icon name="arrow-right" /></span>{/if}
    <span class="meta">{meta}</span>
  </button>
  {#if cells.length}
    <div class="cells" role="img" aria-label={cellsLabel}>
      {#each cells as c, i (i)}
        <span class="cell" class:done={c.done} class:wait={c.wait}><i></i><span>{c.label}</span></span>
      {/each}
    </div>
  {/if}
  {@render children?.()}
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
