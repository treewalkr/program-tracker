<script lang="ts" module>
  import type { IconName } from "./Icon.svelte";

  /** One example prompt under a chip. */
  export interface SuggestItem {
    title: string;
    /** One quiet line under the title. */
    sub?: string;
    /** A small green tag after the title ("Suggested"). */
    pill?: string;
  }

  /** An action chip: with `items` it opens their list; with `href` it is a link; else a click is the action itself. */
  export interface SuggestChip {
    key: string;
    label: string;
    icon?: IconName;
    items?: SuggestItem[];
    href?: string;
    /** The row's main next step, filled in ink ("Review & approve"). */
    go?: boolean;
  }
</script>

<script lang="ts">
  import Icon from "./Icon.svelte";

  /**
   * A chat landing's action chips (Claude / ChatGPT style): a centred row of pills under the
   * composer. A chip with example prompts opens them in a panel below (one chip at a time; the chip
   * shows as pressed); picking a prompt, or a chip with no prompts, calls `onpick`. Under a chat
   * reply the row starts at the left (`align="start"`), as follow-ups.
   */
  interface Props {
    chips: SuggestChip[];
    /** `item` is the picked prompt's index, or null for a chip with no prompts. */
    onpick: (chip: SuggestChip, item: number | null) => void;
    /** Accessible name of the chip row. */
    label?: string;
    /** The open chip's key. */
    open?: string | null;
    align?: "center" | "start";
    disabled?: boolean;
  }

  let { chips, onpick, label = "Suggestions", open = $bindable(null), align = "center", disabled = false }: Props = $props();

  const uid = $props.id();
  const shown = $derived(chips.find((c) => c.key === open && c.items?.length) ?? null);

  function press(c: SuggestChip) {
    if (c.items?.length) open = open === c.key ? null : c.key;
    else {
      open = null;
      onpick(c, null);
    }
  }
</script>

<div class="chips" class:start={align === "start"} role="group" aria-label={label}>
  {#each chips as c (c.key)}
    {#if c.href}
      <a class="chip" class:go={c.go} href={c.href}>
        {#if c.icon}<Icon name={c.icon} />{/if}{c.label}
      </a>
    {:else if c.items?.length}
      <button type="button" class="chip" aria-expanded={open === c.key} aria-controls={`${uid}-list`} onclick={() => press(c)}>
        {#if c.icon}<Icon name={c.icon} />{/if}{c.label}
      </button>
    {:else}
      <button type="button" class="chip" class:go={c.go} {disabled} onclick={() => press(c)}>
        {#if c.icon}<Icon name={c.icon} />{/if}{c.label}
      </button>
    {/if}
  {/each}
</div>

{#if shown}
  <div class="sugg" id={`${uid}-list`} role="group" aria-label={shown.label}>
    <div class="sugg-h">
      {#if shown.icon}<Icon name={shown.icon} />{/if}<b>{shown.label}</b>
      <button type="button" class="close" aria-label={`Close ${shown.label}`} onclick={() => (open = null)}><Icon name="x" /></button>
    </div>
    {#each shown.items ?? [] as it, i (i)}
      <button type="button" class="it" onclick={() => onpick(shown, i)}>
        <span class="t">{it.title}{#if it.pill}<span class="pill">{it.pill}</span>{/if}</span>
        {#if it.sub}<span class="s">{it.sub}</span>{/if}
        <Icon name="arrow-right" />
      </button>
    {/each}
  </div>
{/if}

<style>
  .chips {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }
  .chip {
    appearance: none;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 32px;
    padding: 0 13px;
    border: 1px solid var(--line);
    border-radius: 99px;
    background: var(--bg);
    color: var(--ink);
    font: 500 13px/1 var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
  }
  .chip :global(svg) {
    width: 14px;
    height: 14px;
    color: var(--muted);
  }
  .chips.start {
    justify-content: flex-start;
  }
  a.chip {
    text-decoration: none;
  }
  .chip:hover {
    background: var(--well);
    border-color: var(--line-strong);
  }
  .chip:disabled {
    cursor: default;
    opacity: 0.55;
  }
  .chip:disabled:hover {
    background: var(--bg);
    border-color: var(--line);
  }
  .chip.go {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--bg);
  }
  .chip.go:hover {
    opacity: 0.9;
  }
  .chip.go :global(svg) {
    color: inherit;
  }
  .chip[aria-expanded="true"] {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--bg);
  }
  .chip[aria-expanded="true"] :global(svg) {
    color: inherit;
  }
  .chip:focus-visible,
  .it:focus-visible,
  .close:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .sugg {
    margin-top: 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--bg);
    overflow: hidden;
    animation: sugg-in 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  }
  @keyframes sugg-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
  }
  .sugg-h {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 6px 6px 14px;
    border-bottom: 1px solid var(--line-soft);
    color: var(--muted);
    font-size: 13px;
  }
  .sugg-h :global(svg) {
    width: 14px;
    height: 14px;
  }
  .sugg-h b {
    font-weight: 600;
    color: var(--ink);
  }
  .close {
    appearance: none;
    margin-left: auto;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 6px;
    background: none;
    display: grid;
    place-items: center;
    color: var(--muted);
    cursor: pointer;
  }
  .close:hover {
    background: var(--well-2);
    color: var(--ink);
  }
  .it {
    appearance: none;
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px 12px;
    align-items: center;
    padding: 11px 14px;
    border: 0;
    border-bottom: 1px solid var(--line-soft);
    background: none;
    text-align: left;
    color: var(--ink);
    font: inherit;
    cursor: pointer;
  }
  .it:last-child {
    border-bottom: 0;
  }
  .it:hover {
    background: var(--well);
  }
  .t {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    font: 500 14px/1.4 var(--font-ui);
    text-wrap: pretty;
    overflow-wrap: anywhere;
  }
  .s {
    grid-column: 1;
    font-size: 12px;
    line-height: 1.4;
    color: var(--muted);
  }
  .it > :global(svg) {
    grid-column: 2;
    grid-row: 1 / span 2;
    width: 14px;
    height: 14px;
    color: var(--faint);
  }
  .it:hover > :global(svg) {
    color: var(--blue);
  }
  .pill {
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 8px;
    border: 1px solid var(--good-line);
    border-radius: 99px;
    background: var(--good-bg);
    color: var(--good);
    font: 500 12px/1 var(--font-ui);
    white-space: nowrap;
  }
  @media (max-width: 720px), (pointer: coarse) {
    .chip {
      height: 40px;
    }
    .close {
      width: 40px;
      height: 40px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .sugg {
      animation: none;
    }
  }
</style>
