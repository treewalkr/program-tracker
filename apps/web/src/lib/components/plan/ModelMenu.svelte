<script lang="ts" module>
  /** Display names and one-line notes for models the app knows; others show their id. */
  const MODEL_INFO: Record<string, [name: string, note: string]> = {
    "deepseek-flash": ["DeepSeek Flash", "Fast. Good for questions and one week."],
    "deepseek-v4-pro": ["DeepSeek V4 Pro", "Slower. Stronger on whole blocks."],
    "mock-draft-v1": ["Mock", "Canned answers, no AI call."],
  };
  const EFFORT_NOTE: Record<string, string> = {
    none: "Answers straight away, no reasoning.",
    low: "A short check before it answers.",
    medium: "Thinks a little before it answers.",
    high: "Reasons through loads and volume.",
    max: "Thinks longest. Best for a whole block.",
  };

  export const modelName = (id: string) => MODEL_INFO[id]?.[0] ?? id;
  /** Known models, weakest first: what "Retry with a stronger model" steps up through. */
  const STRENGTH = ["deepseek-flash", "deepseek-v4-pro"];
  /** The next stronger model the provider offers after `id`, or null (unknown model, or already the strongest). */
  export function strongerModel(id: string, models: readonly string[]): string | null {
    const at = STRENGTH.indexOf(id);
    if (at < 0) return null;
    return STRENGTH.slice(at + 1).find((m) => models.includes(m)) ?? null;
  }
  export const effortWord = (level: string) => (level === "none" ? "No thinking" : level.charAt(0).toUpperCase() + level.slice(1));
</script>

<script lang="ts">
  import { tick } from "svelte";
  import type { ProviderDto } from "$lib/api/types";
  import Icon from "$lib/ui/Icon.svelte";

  /**
   * The plan chat's model and thinking-effort menu, as Claude and ChatGPT draw theirs: a quiet text
   * trigger ("DeepSeek Flash · Max ▾"), a plain list where only a tick marks the chosen model, and
   * "Thinking effort ›" opening the effort list in the same menu. The same providers, models and
   * defaults as Draft chat's picker; "" model or effort = the provider's default. Picking closes the
   * menu; arrow keys move (→ opens the effort list, ← goes back), Esc closes, and Tab, focus leaving
   * or a tap outside closes.
   */
  interface Props {
    providers: ProviderDto[];
    providerId: string;
    model: string;
    effort: string;
    /** Open above the trigger (a composer docked at the bottom). */
    up?: boolean;
  }

  let { providers, providerId = $bindable(""), model = $bindable(""), effort = $bindable(""), up = false }: Props = $props();

  let open = $state(false);
  let view = $state<"models" | "effort">("models");
  let root = $state<HTMLDivElement | null>(null);
  let btn = $state<HTMLButtonElement | null>(null);
  let menu = $state<HTMLDivElement | null>(null);
  const uid = $props.id();

  const provider = $derived(providers.find((p) => p.id === providerId) ?? null);
  const shownModel = $derived(model || provider?.model || "");
  const defaultEffort = $derived(provider?.defaultEffort ?? provider?.effortLevels?.[0] ?? "");
  const shownEffort = $derived(effort || defaultEffort);
  const levels = $derived(provider?.effortLevels ?? []);
  const label = $derived(
    shownModel ? `${modelName(shownModel)}${shownEffort ? ` · ${effortWord(shownEffort)}` : ""}` : "Model",
  );

  async function focusFirst(selector = "[aria-checked='true'], button") {
    await tick();
    (menu?.querySelector<HTMLButtonElement>(selector) ?? menu?.querySelector<HTMLButtonElement>("button"))?.focus();
  }

  function toggle() {
    open = !open;
    view = "models";
    if (open) focusFirst();
  }

  function close(refocus = true) {
    open = false;
    view = "models";
    if (refocus) btn?.focus();
  }

  function pickModel(p: ProviderDto, m: string) {
    // A new provider starts on its own defaults; the same provider keeps the effort.
    if (p.id !== providerId) effort = "";
    providerId = p.id;
    model = m === p.model ? "" : m;
    close();
  }

  function pickEffort(level: string) {
    effort = level === defaultEffort ? "" : level;
    close();
  }

  /** Swap the menu's list; back on the models list, focus lands on the effort row it came from. */
  function showView(v: "models" | "effort") {
    const back = view === "effort" && v === "models";
    view = v;
    focusFirst(back ? ".row" : v === "effort" ? ".item[aria-checked='true']" : undefined);
  }

  function onkeydown(e: KeyboardEvent) {
    if (!open || !menu) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (view === "effort") showView("models");
      else close();
      return;
    }
    // Tab leaves the menu: it closes and focus moves on as usual.
    if (e.key === "Tab") {
      close(false);
      return;
    }
    // → opens the effort list from its row, ← goes back to the models.
    if (e.key === "ArrowRight" && view === "models" && (document.activeElement as HTMLElement | null)?.classList.contains("row")) {
      e.preventDefault();
      showView("effort");
      return;
    }
    if (e.key === "ArrowLeft" && view === "effort") {
      e.preventDefault();
      showView("models");
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[next].focus();
  }
</script>

<svelte:window
  onpointerdown={(e) => {
    if (open && root && !root.contains(e.target as Node)) close(false);
  }}
/>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="mm"
  bind:this={root}
  {onkeydown}
  onfocusout={(e) => {
    // Focus moved out of the menu (a click elsewhere, a screen reader jump): close it.
    const to = e.relatedTarget as Node | null;
    if (open && to && root && !root.contains(to)) close(false);
  }}
>
  <button
    bind:this={btn}
    type="button"
    class="trigger"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-controls={`${uid}-menu`}
    aria-label={`AI model: ${label}`}
    onclick={toggle}
  >
    <span class="name">{shownModel ? modelName(shownModel) : "Model"}</span>{#if shownEffort}<span class="eff">· {effortWord(shownEffort)}</span>{/if}
    <Icon name="chevron" />
  </button>

  {#if open}
    <div class="menu" class:up bind:this={menu} id={`${uid}-menu`} role="menu" aria-label={view === "effort" ? "Thinking effort" : "Model"}>
      {#if view === "effort"}
        <button type="button" class="back" role="menuitem" onclick={() => showView("models")}><Icon name="chevron" />Thinking effort</button>
        {#each levels as level (level)}
          <button type="button" class="item" role="menuitemradio" aria-checked={shownEffort === level} onclick={() => pickEffort(level)}>
            <b>{effortWord(level)}{level === defaultEffort ? " (default)" : ""}</b>
            {#if EFFORT_NOTE[level]}<small>{EFFORT_NOTE[level]}</small>{/if}
            {#if shownEffort === level}<Icon name="check" />{/if}
          </button>
        {/each}
      {:else}
        {#each providers as p (p.id)}
          {#each p.models as m (m)}
            {@const on = providerId === p.id && shownModel === m}
            <button
              type="button"
              class="item"
              role="menuitemradio"
              aria-checked={on}
              disabled={!p.configured}
              onclick={() => pickModel(p, m)}
            >
              <b>{modelName(m)}</b>
              <small>{p.configured ? (MODEL_INFO[m]?.[1] ?? p.label) : `${p.label} · no API key`}</small>
              {#if on}<Icon name="check" />{/if}
            </button>
          {/each}
        {/each}
        {#if levels.length}
          <div class="sep" role="separator"></div>
          <button type="button" class="row" role="menuitem" aria-haspopup="menu" onclick={() => showView("effort")}>
            <b>Thinking effort</b><span>{effortWord(shownEffort)}</span><Icon name="chevron" />
          </button>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  .mm {
    position: relative;
    min-width: 0;
  }
  .trigger {
    appearance: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: 99px;
    background: none;
    color: var(--muted);
    font: 500 13px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
  }
  .trigger .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .trigger .eff {
    color: var(--faint);
  }
  .trigger :global(svg) {
    flex: none;
    width: 14px;
    height: 14px;
  }
  .trigger:hover,
  .trigger[aria-expanded="true"] {
    background: var(--well);
    color: var(--ink);
  }
  .trigger:focus-visible,
  .menu button:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .menu {
    position: absolute;
    top: calc(100% + 8px);
    left: 0;
    z-index: 30;
    width: 300px;
    max-width: calc(100vw - 32px);
    padding: 6px;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 12px;
    box-shadow: var(--shadow-overlay);
  }
  .menu.up {
    top: auto;
    bottom: calc(100% + 8px);
  }
  .item {
    appearance: none;
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 16px;
    gap: 1px 12px;
    align-items: center;
    padding: 8px 10px;
    border: 0;
    border-radius: 8px;
    background: none;
    text-align: left;
    color: var(--ink);
    font: inherit;
    cursor: pointer;
  }
  .item b {
    font: 500 14px/1.35 var(--font-ui);
  }
  .item small {
    grid-column: 1;
    font-size: 12px;
    line-height: 1.35;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .item > :global(svg) {
    grid-column: 2;
    grid-row: 1 / span 2;
    width: 16px;
    height: 16px;
    color: var(--ink);
  }
  .item:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }
  .sep {
    height: 1px;
    margin: 6px 4px;
    background: var(--line-soft);
  }
  .row,
  .back {
    appearance: none;
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 10px;
    border: 0;
    border-radius: 8px;
    background: none;
    text-align: left;
    color: var(--ink);
    font: inherit;
    cursor: pointer;
  }
  .row b {
    flex: 1;
    font: 500 14px/1.35 var(--font-ui);
  }
  .row span {
    font-size: 13px;
    color: var(--muted);
  }
  .row :global(svg),
  .back :global(svg) {
    width: 14px;
    height: 14px;
    color: var(--muted);
  }
  .row :global(svg) {
    transform: rotate(-90deg);
  }
  .back {
    margin-bottom: 2px;
    gap: 6px;
    padding: 8px 10px;
    font: 600 13px/1.35 var(--font-ui);
    color: var(--muted);
  }
  .back :global(svg) {
    transform: rotate(90deg);
  }
  .item:hover:not(:disabled),
  .row:hover,
  .back:hover {
    background: var(--well);
  }
  @media (max-width: 720px), (pointer: coarse) {
    .trigger {
      height: 40px;
    }
    .item,
    .row,
    .back {
      min-height: 44px;
    }
  }
</style>
