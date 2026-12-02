<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import Icon from "$lib/ui/Icon.svelte";

  /**
   * "Note on this": selecting text in an AI reply inside `root` floats a small button over the
   * selection; pressing it hands the reply (its `data-quote` key) and the selected words to the
   * page, which opens a note there. A selection that runs past the reply is clipped to it. Tab
   * right after a selection reaches the button.
   */
  interface Props {
    /** Only selections inside this element count. */
    root: HTMLElement | null;
    onnote: (host: string, text: string) => void;
  }

  let { root, onnote }: Props = $props();

  let at = $state<{ host: string; text: string; x: number; y: number } | null>(null);
  let btn = $state<HTMLButtonElement | null>(null);
  /** A touch screen: the OS puts its own selection menu above the words. */
  const coarse = new MediaQuery("pointer: coarse");

  function read() {
    const sel = window.getSelection();
    if (!root || !sel || sel.isCollapsed || sel.rangeCount === 0) return void (at = null);
    const range = sel.getRangeAt(0).cloneRange();
    const node = range.startContainer;
    const host = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>("[data-quote]");
    if (!host?.dataset.quote || !root.contains(host)) return void (at = null);
    if (!host.contains(range.endContainer)) range.setEnd(host, host.childNodes.length);
    const text = range.toString().trim();
    // The selected lines on screen (a range's bounding box also spans blocks and lines scrolled away).
    const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight);
    if (text.length < 2 || lines.length === 0) return void (at = null);
    const first = lines[0];
    const last = lines[lines.length - 1];
    // On touch, under the last line, clear of the OS menu; with a mouse, above the first line, as
    // the mock has it, or under the last when there's no room above.
    const under = !!coarse.current || first.top - 40 < 8;
    const from = under ? last : first;
    const y = under ? Math.min(last.bottom + 8, window.innerHeight - 48) : first.top - 40;
    at = { host: host.dataset.quote, text, x: Math.min(Math.max(8, from.left), window.innerWidth - (coarse.current ? 164 : 140)), y };
  }

  $effect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(read, 40);
    };
    // Tab right after selecting goes to the button (it floats outside the words' tab order).
    const tab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || !at || !btn || document.activeElement === btn) return;
      e.preventDefault();
      btn.focus();
    };
    document.addEventListener("selectionchange", later);
    document.addEventListener("keydown", tab, true);
    window.addEventListener("scroll", later, true);
    window.addEventListener("resize", later);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", later);
      document.removeEventListener("keydown", tab, true);
      window.removeEventListener("scroll", later, true);
      window.removeEventListener("resize", later);
    };
  });

  function note() {
    const a = at;
    if (!a) return;
    at = null;
    window.getSelection()?.removeAllRanges();
    onnote(a.host, a.text);
  }

  /**
   * Pressing acts at once, with the words already read: on touch, the tap can clear the selection
   * (and the button with it) before a click would land. Kept from clearing it with a mouse, too.
   */
  function press(e: PointerEvent) {
    e.preventDefault();
    if (e.button === 0) note();
  }
</script>

{#if at}
  <button
    type="button"
    class="selnote"
    style:left="{at.x}px"
    style:top="{at.y}px"
    bind:this={btn}
    onpointerdown={press}
    onclick={note}
  >
    <Icon name="comment" />Note on this
  </button>
{/if}

<style>
  .selnote {
    position: fixed;
    z-index: 60;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 10px;
    border: 1px solid var(--ink);
    border-radius: 6px;
    background: var(--ink);
    color: var(--bg);
    font: 600 12px/1 var(--font-ui);
    cursor: pointer;
    box-shadow: var(--shadow-overlay);
  }
  .selnote :global(svg) {
    width: 12px;
    height: 12px;
  }
  .selnote:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  @media (max-width: 720px), (pointer: coarse) {
    .selnote {
      height: 40px;
      padding: 0 14px;
      font-size: 14px;
    }
  }
</style>
