<script lang="ts" module>
  /** Move focus to the canvas's heading (the draft's name), so a screen reader starts there. */
  export function focusCanvasHead(root: ParentNode | null = typeof document === "undefined" ? null : document.getElementById("plan-canvas")) {
    const head = root?.querySelector<HTMLElement>("h2") ?? null;
    if (!head) return;
    head.tabIndex = -1;
    head.focus({ preventScroll: true });
  }
</script>

<script lang="ts">
  import { tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import type { SlotChange } from "@pt/shared";
  import type { VersionRow, VersionView } from "$lib/chatRefine";
  import type { DraftEditor } from "$lib/draftEditor.svelte";
  import DraftPreview from "$lib/components/DraftPreview.svelte";

  /**
   * The canvas beside the plan chat: one AI draft, open on a version. A side panel from 921px; below
   * that a full-screen sheet over the chat, closed from its head. It holds the Draft chat pane as
   * is (version picker, week tabs, the session cards with their row menus and select mode, the
   * hand-edit dock with Undo, the building row with Cancel); approving still happens on the review
   * page it links to. Escape closes the sheet.
   *
   * The sheet is a modal dialog: it takes focus when it opens and Tab stays inside it. The side
   * panel is a labelled region; the page moves focus into it when the trainer opens it and back to
   * the opener when it closes.
   */
  interface Props {
    view: VersionView;
    latest: number;
    history: VersionRow[];
    unproposed?: SlotChange[];
    building?: { next: number; elapsed: string } | null;
    editor: DraftEditor;
    reviewHref: string;
    onview: (version: number) => void;
    onweek: (week: number) => void;
    oncancel?: () => void;
    onclose: () => void;
  }

  let { view, latest, history, unproposed = [], building = null, editor, reviewHref, onview, onweek, oncancel, onclose }: Props = $props();

  const title = $derived(view.generation.draft?.name ?? "Draft");
  /** Below 921px the canvas is a full-screen sheet over the chat. */
  const sheet = new MediaQuery("max-width: 920px");
  let el = $state<HTMLElement | null>(null);

  // The sheet opens as a dialog: focus goes to its heading.
  $effect(() => {
    if (!el || !sheet.current) return;
    if (el.contains(document.activeElement)) return;
    void tick().then(() => focusCanvasHead(el));
  });

  /** What Tab can reach inside the sheet. */
  function focusables(): HTMLElement[] {
    if (!el) return [];
    return [...el.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])")].filter(
      (x) => x.getClientRects().length > 0,
    );
  }

  /** The sheet is modal: Tab and Shift+Tab wrap inside it instead of reaching the chat under it. */
  function trapTab(e: KeyboardEvent) {
    const els = focusables();
    if (!els.length) return;
    const first = els[0];
    const last = els[els.length - 1];
    const at = document.activeElement as HTMLElement | null;
    const inside = !!at && !!el?.contains(at);
    if (e.shiftKey && (!inside || at === first)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (!inside || at === last)) {
      e.preventDefault();
      first.focus();
    }
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (!sheet.current || e.defaultPrevented) return;
    if (e.key === "Escape") onclose();
    else if (e.key === "Tab") trapTab(e);
  }}
/>

<aside
  bind:this={el}
  class="canvas"
  id="plan-canvas"
  role={sheet.current ? "dialog" : "region"}
  aria-modal={sheet.current ? "true" : undefined}
  aria-label="Draft canvas"
>
  <DraftPreview
    canvas
    {title}
    {view}
    {latest}
    {history}
    {unproposed}
    {building}
    {reviewHref}
    {onview}
    {oncancel}
    {editor}
    {onweek}
    {onclose}
  />
</aside>

<style>
  .canvas {
    min-width: 0;
    min-height: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    border-left: 1px solid var(--line);
    background: var(--bg);
  }
  .canvas > :global(.pane) {
    flex: 1;
  }
  /* Below 921px the canvas is a sheet over the whole page, the chat under it. */
  @media (max-width: 920px) {
    .canvas {
      position: fixed;
      inset: 0;
      z-index: 70;
      height: 100dvh;
      border-left: 0;
      padding-top: env(safe-area-inset-top);
      padding-bottom: env(safe-area-inset-bottom);
    }
  }
</style>
