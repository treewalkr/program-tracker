<script lang="ts">
  import { tick } from "svelte";
  import { planThreadState } from "@pt/shared";
  import type { PlanThreadDto } from "$lib/api/types";
  import Icon from "$lib/ui/Icon.svelte";

  /**
   * The chat header's member switcher: the open member's name and where their block stands, opening
   * a short list of every member ("Plan for") where a tick marks the open one. Each row is a link to
   * that member's conversation. Esc or a tap outside closes; arrow keys move.
   */
  interface Props {
    threads: PlanThreadDto[];
    activeId: string | null;
    /** Replaces the open member's status line (the page names the draft version open in its canvas). */
    detail?: string | null;
    now?: number;
  }

  let { threads, activeId, detail = null, now = Date.now() }: Props = $props();

  let open = $state(false);
  let root = $state<HTMLDivElement | null>(null);
  let btn = $state<HTMLButtonElement | null>(null);
  let list = $state<HTMLDivElement | null>(null);
  const uid = $props.id();

  const active = $derived(threads.find((t) => t.client.id === activeId) ?? null);
  const ctx = $derived(detail ?? (active ? planThreadState(active, now).detail : ""));
  const initials = (name: string) =>
    name
      .split(/\s+/)
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();

  async function toggle() {
    open = !open;
    if (!open) return;
    await tick();
    (list?.querySelector<HTMLElement>("[aria-current='page']") ?? list?.querySelector<HTMLElement>("a"))?.focus();
  }

  function close(refocus = true) {
    open = false;
    if (refocus) btn?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    if (!open || !list) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...list.querySelectorAll<HTMLElement>("a")];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[e.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length].focus();
  }
</script>

<svelte:window
  onpointerdown={(e) => {
    if (open && root && !root.contains(e.target as Node)) close(false);
  }}
/>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="switcher" bind:this={root} {onkeydown}>
  <button bind:this={btn} type="button" class="switch-btn" aria-expanded={open} aria-controls={`${uid}-list`} onclick={toggle}>
    {#if active}
      {@const [first, ...rest] = active.client.name.split(/\s+/)}
      <span class="av sm" aria-hidden="true">{initials(active.client.name)}</span><b>{first}{#if rest.length}<span class="rest">{` ${rest.join(" ")}`}</span>{/if}</b><span class="ctx">{ctx}</span>
    {:else}
      <b>Pick a member</b>
    {/if}
    <Icon name="chevron" />
  </button>
  {#if open}
    <div class="menu" bind:this={list} id={`${uid}-list`}>
      <div class="menu-label">Plan for</div>
      <nav aria-label="Members">
        {#each threads as t (t.client.id)}
          {@const on = t.client.id === activeId}
          <a class="menu-item" href={`/plan/${t.client.id}`} aria-current={on ? "page" : undefined} onclick={() => close(false)}>
            <span class="av" aria-hidden="true">{initials(t.client.name)}</span>
            <b>{t.client.name}</b>
            {#if on}<Icon name="check" />{:else}<span></span>{/if}
            <span class="what">{planThreadState(t, now).detail}</span>
          </a>
        {/each}
      </nav>
    </div>
  {/if}
</div>

<style>
  .switcher {
    position: relative;
    min-width: 0;
  }
  .switch-btn {
    appearance: none;
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 100%;
    height: 36px;
    padding: 0 10px 0 6px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--ink);
    cursor: pointer;
    min-width: 0;
  }
  .switch-btn:hover,
  .switch-btn[aria-expanded="true"] {
    background: var(--well);
  }
  .switch-btn:focus-visible,
  .menu-item:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .switch-btn b {
    /* Next to nothing beside the status's 1000: the name gives no subpixel away (an ellipsis) while the status has room to give. */
    flex: 0 0.001 auto;
    /* Room for a letter and the ellipsis, never a bare clipped letter. */
    min-width: 2em;
    font: 600 15px/1 var(--font-ui);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* The status gives way first: it shrinks long before the name does. */
  .ctx {
    flex: 0 1000 auto;
    min-width: 0;
    font: 400 13px/1 var(--font-ui);
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .switch-btn > :global(svg) {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--muted);
  }
  .av {
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: 99px;
    background: var(--avatar-bg);
    display: grid;
    place-items: center;
    font: 600 11px/1 var(--font-ui);
    color: var(--muted);
  }
  .av.sm {
    width: 22px;
    height: 22px;
  }
  .menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 30;
    width: 300px;
    max-width: calc(100vw - 32px);
    max-height: min(420px, 70vh);
    overflow: auto;
    padding: 6px;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: var(--shadow-overlay);
  }
  .menu-label {
    font: 600 12px/1 var(--font-ui);
    color: var(--muted);
    padding: 8px 8px 6px;
  }
  .menu-item {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr) 16px;
    gap: 0 10px;
    align-items: center;
    padding: 7px 8px;
    border-radius: 6px;
    color: var(--ink);
    text-decoration: none;
  }
  .menu-item:hover {
    background: var(--well);
    text-decoration: none;
  }
  .menu-item .av {
    grid-row: span 2;
  }
  .menu-item b {
    font: 600 13px/1.3 var(--font-ui);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .menu-item > :global(svg) {
    grid-row: span 2;
    width: 16px;
    height: 16px;
  }
  .what {
    grid-column: 2;
    font-size: 12px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @media (max-width: 720px) {
    .ctx {
      display: none;
    }
  }
  /* A phone header gives the name the room: the avatar goes. */
  @media (max-width: 520px) {
    .switch-btn .av.sm {
      display: none;
    }
  }
  /* The narrowest phones keep the first name whole: the surname goes too. */
  @media (max-width: 359px) {
    .switch-btn .rest {
      display: none;
    }
  }
  @media (max-width: 720px), (pointer: coarse) {
    .switch-btn {
      height: 44px;
    }
    .menu-item {
      min-height: 44px;
    }
  }
</style>
