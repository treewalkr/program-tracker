<script lang="ts">
  import type { Snippet } from "svelte";
  import { tick, untrack } from "svelte";
  import { page } from "$app/state";
  import { api } from "$lib/api";
  import { planChatOn } from "$lib/api/auth";
  import { appTopbar } from "$lib/nav/appTopbar";
  import { PlanShell, setPlanShell } from "$lib/plan/shell.svelte";
  import { generationWatch } from "$lib/draftWatch";
  import PlanSidebar from "$lib/components/plan/PlanSidebar.svelte";
  import PageHead from "$lib/ui/PageHead.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import Icon from "$lib/ui/Icon.svelte";

  /**
   * The plan chat's frame: the thread column beside the open conversation. The column is open from
   * 1280px; below that it is a drawer the header's chats button opens. While the draft canvas is
   * open it folds into the drawer below 1600px too, so the chat and the canvas share the width. Behind the plan_chat flag
   * (Settings › Features); off, the route says so and loads nothing.
   */
  let { children }: { children: Snippet } = $props();

  const on = $derived(planChatOn(page.data.session));
  const topbar = appTopbar();
  const shell = new PlanShell(api, lead);
  setPlanShell(shell);

  let drawerBtn = $state<HTMLButtonElement | null>(null);
  let drawerEl = $state<HTMLDivElement | null>(null);
  const activeId = $derived(page.params.clientId ?? null);

  $effect(() => {
    if (on && shell.threads === null && !shell.error) shell.load();
  });

  // A draft ready (or failed) for another member while this chat is open: their row's status line
  // follows at once instead of on the next full load. Each notice re-reads its row once.
  const noticed = new Set<string>();
  $effect(() => {
    for (const n of generationWatch.notices) {
      if (noticed.has(n.id)) continue;
      noticed.add(n.id);
      untrack(() => void shell.refresh(n.clientId));
    }
  });

  /** The drawer is sliding (open or close): its transition runs only then. */
  let moving = $state(false);
  let moveTimer: ReturnType<typeof setTimeout> | undefined;
  function slide() {
    moving = true;
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => (moving = false), 300);
  }

  // The canvas opening or closing changes where the column lives: the drawer starts closed either way.
  $effect(() => {
    void shell.canvasOpen;
    untrack(() => {
      if (shell.drawerOpen) shell.drawerOpen = false;
    });
  });

  async function openDrawer() {
    slide();
    shell.drawerOpen = true;
    await tick();
    (drawerEl?.querySelector<HTMLElement>("[aria-current='page']") ?? focusables()[0])?.focus();
  }

  /** What Tab can reach inside the open drawer. */
  function focusables(): HTMLElement[] {
    if (!drawerEl) return [];
    return [...drawerEl.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])")].filter(
      (el) => el.getClientRects().length > 0,
    );
  }

  /** The drawer is modal: Tab and Shift+Tab wrap inside it instead of reaching the page behind the scrim. */
  function trapTab(e: KeyboardEvent) {
    const els = focusables();
    if (!els.length) return;
    const first = els[0];
    const last = els[els.length - 1];
    const at = document.activeElement as HTMLElement | null;
    const inside = !!at && !!drawerEl?.contains(at);
    if (e.shiftKey && (!inside || at === first)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (!inside || at === last)) {
      e.preventDefault();
      first.focus();
    }
  }

  function closeDrawer(refocus = true) {
    slide();
    shell.drawerOpen = false;
    if (refocus) drawerBtn?.focus();
  }
</script>

<svelte:window
  onkeydown={(e) => {
    // A search box's own Esc (it clears the text) leaves the drawer open.
    if (e.key === "Escape" && shell.drawerOpen && !e.defaultPrevented) closeDrawer();
    else if (e.key === "Tab" && shell.drawerOpen) trapTab(e);
  }}
/>

{#snippet lead()}
  {#if topbar}{@render topbar()}{/if}
  <button bind:this={drawerBtn} type="button" class="drawer-btn" aria-label="Open chats" aria-expanded={shell.drawerOpen} aria-controls="plan-threads" onclick={openDrawer}>
    <Icon name="comment" />
  </button>
{/snippet}

<svelte:head><title>Plan · Program Tracker</title></svelte:head>

{#if on}
  <div class="plan" class:drawer-open={shell.drawerOpen} class:drawer-moving={moving} class:canvas-open={shell.canvasOpen}>
    <div class="threads" id="plan-threads" bind:this={drawerEl} role={shell.drawerOpen ? "dialog" : undefined} aria-modal={shell.drawerOpen ? "true" : undefined} aria-label="Plan chats">
      <PlanSidebar
        threads={shell.threads}
        error={shell.error}
        onretry={() => shell.load()}
        {activeId}
        onnew={shell.clear
          ? () => {
              shell.clear?.();
              closeDrawer(false);
            }
          : undefined}
        canClear={shell.canClear}
        onclose={shell.drawerOpen ? () => closeDrawer() : undefined}
        onpick={() => closeDrawer(false)}
        programs={shell.programs}
        onprogram={shell.openProgram ?? undefined}
        said={shell.said}
      />
    </div>
    {#if shell.drawerOpen}
      <button type="button" class="scrim" aria-label="Close chats" tabindex="-1" onclick={() => closeDrawer()}></button>
    {/if}
    <div class="chat">{@render children()}</div>
  </div>
{:else}
  <!-- Off, /plan is a plain page: the app layout draws the top bar, Back and the page padding. -->
  <PageHead title="Plan" />
  <EmptyState>Plan chat isn't switched on.</EmptyState>
{/if}

<style>
  .plan {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 264px minmax(0, 1fr);
    position: relative;
  }
  .threads {
    min-height: 0;
    min-width: 0;
  }
  .chat {
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
  .drawer-btn {
    display: none;
    appearance: none;
    flex: none;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 6px;
    background: none;
    place-items: center;
    color: var(--muted);
    cursor: pointer;
  }
  .drawer-btn :global(svg) {
    width: 16px;
    height: 16px;
  }
  .drawer-btn:hover {
    background: var(--well);
    color: var(--ink);
  }
  .drawer-btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .scrim {
    display: none;
  }
  /* Below 1280px the thread column is a drawer over the page; below 1600px too while the canvas is open. */
  @media (max-width: 1599px) {
    .plan.canvas-open {
      grid-template-columns: minmax(0, 1fr);
    }
    .canvas-open .threads {
      position: fixed;
      z-index: 60;
      top: 0;
      bottom: 0;
      left: 0;
      width: min(300px, 86vw);
      transform: translateX(-100%);
      visibility: hidden;
    }
    .canvas-open.drawer-open .threads {
      transform: none;
      visibility: visible;
      box-shadow: var(--shadow-overlay);
    }
    .canvas-open .scrim {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 55;
      border: 0;
      background: var(--scrim);
    }
    .canvas-open .drawer-btn {
      display: grid;
    }
  }
  @media (max-width: 1279px) {
    .plan {
      grid-template-columns: minmax(0, 1fr);
    }
    .threads {
      position: fixed;
      z-index: 60;
      top: 0;
      bottom: 0;
      left: 0;
      width: min(300px, 86vw);
      transform: translateX(-100%);
      visibility: hidden;
    }
    .drawer-open .threads {
      transform: none;
      visibility: visible;
      box-shadow: var(--shadow-overlay);
    }
    .scrim {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 55;
      border: 0;
      background: var(--scrim);
    }
    .drawer-btn {
      display: grid;
    }
  }
  @media (max-width: 720px), (pointer: coarse) {
    .drawer-btn {
      width: 44px;
      height: 44px;
    }
  }
  /* Only the drawer's own open and close slide. Opening or closing the canvas folds the column in or out
     at once, so it never sweeps across the app's menu on the way. */
  .drawer-moving .threads {
    transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), visibility 0s linear 0.25s;
  }
  .drawer-moving.drawer-open .threads {
    transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
  }
  @media (prefers-reduced-motion: reduce) {
    .drawer-moving .threads,
    .drawer-moving.drawer-open .threads {
      transition: none;
    }
  }
</style>
