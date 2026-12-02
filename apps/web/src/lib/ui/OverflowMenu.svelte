<script module lang="ts">
  import type { IconName } from "./Icon.svelte";

  export interface OverflowItem {
    label: string;
    icon?: IconName;
    /** Shown after the label, muted: "pain or technique". */
    hint?: string;
    disabled?: boolean;
    tone?: "danger";
    /** Group heading shown above the first item of a run with this section ("Move to"). */
    section?: string;
    /** A second, muted line under the label: what the action does ("The draft stays"). */
    description?: string;
    /** Ask first, inside the menu: a title, what happens, and the confirming button's word. */
    confirm?: { title: string; text: string; action: string };
    onselect: () => void;
  }
</script>

<script lang="ts">
  /**
   * A "⋯ More" button that opens a short action menu (ARIA menu pattern). The
   * menu is a native popover: it sits in the top layer (no clipping by cards
   * or panels), closes on Esc or an outside tap, and is placed off the trigger
   * — below it, right edges aligned; above it when there's no room.
   */
  import { tick } from "svelte";
  import Icon from "./Icon.svelte";
  import Button from "./Button.svelte";

  interface Props {
    items: OverflowItem[];
    /** The trigger's accessible name: "More actions for Bench press". */
    label: string;
    /** Visible trigger word beside the icon; omit for an icon-only trigger. */
    text?: string;
    /** Trigger icon (default the ⋯ dots). */
    icon?: IconName;
    /** Trigger button classes (default a small ghost button). */
    triggerClass?: string;
    disabled?: boolean;
  }

  let { items, label, text, icon = "more", triggerClass = "btn ghost small", disabled = false }: Props = $props();

  const uid = $props.id();
  const menuId = `overflow-${uid}`;
  let trigger = $state<HTMLButtonElement>();
  let menu = $state<HTMLDivElement>();
  let open = $state(false);
  let pos = $state({ top: 0, left: 0 });
  /** The item asking to confirm, shown in place of the list. */
  let asking = $state<OverflowItem | null>(null);

  const GAP = 4;
  const MARGIN = 8;

  function place() {
    if (!trigger || !menu) return;
    const t = trigger.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const left = Math.min(Math.max(MARGIN, t.right - w), window.innerWidth - w - MARGIN);
    const below = t.bottom + GAP;
    const top = below + h + MARGIN <= window.innerHeight ? below : Math.max(MARGIN, t.top - GAP - h);
    pos = { top, left };
  }

  const enabled = () => [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? [])];

  function toggle() {
    if (open) return menu?.hidePopover();
    menu?.showPopover();
    // Placed in the same frame it opens: measured now, painted once, at the trigger.
    place();
  }

  async function onToggle(e: ToggleEvent) {
    open = e.newState === "open";
    if (!open) {
      asking = null;
      // Esc or picking an item: focus goes back to the trigger. An outside tap leaves it where it landed.
      if (menu?.contains(document.activeElement) || document.activeElement === document.body) trigger?.focus();
      return;
    }
    await tick();
    enabled()[0]?.focus();
  }

  async function pick(item: OverflowItem) {
    if (item.confirm) {
      asking = item;
      await tick();
      place();
      menu?.querySelector<HTMLElement>("[data-go]")?.focus();
      return;
    }
    menu?.hidePopover();
    item.onselect();
  }

  /** Cancel the confirm: back to the list, on the item that asked. */
  async function unask() {
    const label = asking?.label;
    asking = null;
    await tick();
    place();
    enabled().find((b) => b.dataset.label === label)?.focus();
  }

  function onKey(e: KeyboardEvent) {
    const list = enabled();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | null = null;
    if (e.key === "ArrowDown") next = (at + 1) % list.length;
    else if (e.key === "ArrowUp") next = (at - 1 + list.length) % list.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = list.length - 1;
    else if (e.key === "Escape") {
      // Only the menu closes: a sheet or dialog around it (which closes on Esc too) stays open.
      e.preventDefault();
      e.stopPropagation();
      menu?.hidePopover();
      trigger?.focus();
      return;
    }
    else if (e.key === "Tab") {
      e.preventDefault();
      menu?.hidePopover();
      return;
    }
    if (next !== null) {
      e.preventDefault();
      list[next]?.focus();
    }
  }

  // The page moving under an open menu would strand it: scrolling or resizing closes it.
  $effect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === "scroll" && menu?.contains(e.target as Node)) return;
      menu?.hidePopover();
    };
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, { capture: true, passive: true });
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, { capture: true });
    };
  });
</script>

<button
  type="button"
  class="{triggerClass} trigger"
  class:open
  class:icon-only={!text}
  bind:this={trigger}
  aria-haspopup="menu"
  aria-expanded={open}
  aria-controls={menuId}
  aria-label={label}
  {disabled}
  onclick={toggle}
  onkeydown={(e) => {
    // Esc with focus still on the trigger (a menu with nothing to pick): only the menu closes.
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      menu?.hidePopover();
    }
  }}
>
  <Icon name={icon} />
  {#if text}<span>{text}</span>{/if}
</button>

<div
  class="menu"
  id={menuId}
  popover="auto"
  role="menu"
  aria-label={label}
  tabindex="-1"
  bind:this={menu}
  style:top="{pos.top}px"
  style:left="{pos.left}px"
  ontoggle={onToggle}
  onkeydown={onKey}
>
  {#if asking?.confirm}
    {@const item = asking}
    <div class="ask" role="group" aria-label={asking.confirm.title}>
      <p class="ask-t">{asking.confirm.title}</p>
      <p class="ask-x">{asking.confirm.text}</p>
      <div class="ask-acts">
        <Button
          small
          variant="danger"
          role="menuitem"
          tabindex={-1}
          data-go
          onclick={() => {
            menu?.hidePopover();
            item.onselect();
          }}>{asking.confirm.action}</Button
        >
        <Button small role="menuitem" tabindex={-1} onclick={unask}>Cancel</Button>
      </div>
    </div>
  {:else}
    {#each items as item, i (item.label)}
      {#if item.section && item.section !== items[i - 1]?.section}
        <div class="section" role="presentation">{item.section}</div>
      {/if}
      <button
        type="button"
        class="item"
        class:danger={item.tone === "danger"}
        class:two={!!item.description}
        role="menuitem"
        tabindex="-1"
        data-label={item.label}
        disabled={item.disabled}
        onclick={() => pick(item)}
      >
        {#if item.icon}<Icon name={item.icon} />{/if}
        {#if item.description}
          <span class="label">{item.label}<small class="desc">{item.description}</small></span>
        {:else}
          <span class="label">{item.label}</span>
        {/if}
        {#if item.hint}<span class="hint">{item.hint}</span>{/if}
      </button>
    {/each}
  {/if}
</div>

<style>
  .trigger { gap: 6px; }
  .trigger.icon-only { padding-inline: 6px; }
  .trigger.open { background: var(--well-2); }
  .trigger :global(svg) { width: 16px; height: 16px; }

  .menu {
    position: fixed;
    inset: auto;
    margin: 0;
    min-width: 200px;
    max-width: calc(100vw - 16px);
    padding: 4px;
    color: var(--ink);
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: var(--shadow-overlay);
  }
  .menu:popover-open { animation: menu-in 140ms cubic-bezier(0.16, 1, 0.3, 1); }
  .menu:focus { outline: none; }
  @keyframes menu-in {
    from { opacity: 0; transform: translateY(-4px); }
  }

  .item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 32px;
    padding: 4px 8px;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--ink);
    font: 400 14px/1.3 var(--font-ui);
    text-align: left;
    cursor: pointer;
  }
  .item :global(svg) { flex: 0 0 auto; width: 16px; height: 16px; color: var(--muted); }
  .item:focus { outline: none; }
  .item:hover:not(:disabled),
  .item:focus-visible { background: var(--well-2); }
  .item:hover :global(svg),
  .item:focus-visible :global(svg) { color: var(--ink); }
  .item:disabled { color: var(--faint); cursor: default; }
  .item:disabled :global(svg) { color: var(--faint); }
  .item.danger { color: var(--bad); }
  .item.danger :global(svg) { color: var(--bad); }
  .section {
    padding: 8px 8px 4px;
    border-top: 1px solid var(--line);
    margin-top: 4px;
    font: 500 12px/1.2 var(--font-ui);
    color: var(--muted);
  }
  .section:first-child { border-top: 0; margin-top: 0; }
  /* A long hint wraps in the menu (capped at the screen less 16px) rather than running off it. */
  .hint { flex: 0 1 auto; min-width: 0; margin-left: auto; padding-left: 16px; font-size: 12px; color: var(--muted); text-align: right; }
  .item.two { padding: 6px 8px; align-items: flex-start; max-width: min(300px, 100%); }
  .item.two :global(svg) { margin-top: 1px; }
  .label { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .item:not(.two) .label { flex: none; white-space: nowrap; }
  .desc { font-size: 12px; line-height: 1.35; color: var(--muted); }
  .item:disabled .desc { color: var(--faint); }
  .ask { display: grid; gap: 4px; padding: 8px 8px 6px; max-width: 280px; }
  .ask-t { margin: 0; font: 600 14px/1.3 var(--font-ui); }
  .ask-x { margin: 0; font-size: 13px; line-height: 1.4; color: var(--muted); }
  .ask-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }

  /* Touch: rows a thumb can hit. */
  @media (pointer: coarse) {
    .item { min-height: 44px; font-size: 15px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .menu:popover-open { animation: none; }
  }
</style>
