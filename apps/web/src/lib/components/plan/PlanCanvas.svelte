<script lang="ts">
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
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape" && !e.defaultPrevented && window.matchMedia("(max-width: 920px)").matches) onclose();
  }}
/>

<aside class="canvas" id="plan-canvas" aria-label="Draft canvas">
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
