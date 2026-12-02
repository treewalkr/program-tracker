<script lang="ts">
  import Icon from "$lib/ui/Icon.svelte";

  /**
   * "Note on this": selecting text in an AI reply inside `root` floats a small button over the
   * selection; pressing it hands the reply (its `data-quote` key) and the selected words to the
   * page, which opens a note there. A selection that runs past the reply is clipped to it.
   */
  interface Props {
    /** Only selections inside this element count. */
    root: HTMLElement | null;
    onnote: (host: string, text: string) => void;
  }

  let { root, onnote }: Props = $props();

  let at = $state<{ host: string; text: string; x: number; y: number } | null>(null);

  function read() {
    const sel = window.getSelection();
    if (!root || !sel || sel.isCollapsed || sel.rangeCount === 0) return void (at = null);
    const range = sel.getRangeAt(0).cloneRange();
    const node = range.startContainer;
    const host = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>("[data-quote]");
    if (!host?.dataset.quote || !root.contains(host)) return void (at = null);
    if (!host.contains(range.endContainer)) range.setEnd(host, host.childNodes.length);
    const text = range.toString().trim();
    const box = range.getBoundingClientRect();
    if (text.length < 2 || box.bottom < 0 || box.top > window.innerHeight) return void (at = null);
    // Above the selection, as the mock has it; below when there's no room above.
    const y = box.top - 40 >= 8 ? box.top - 40 : box.bottom + 8;
    at = { host: host.dataset.quote, text, x: Math.min(Math.max(8, box.left), window.innerWidth - 140), y };
  }

  $effect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(read, 40);
    };
    document.addEventListener("selectionchange", later);
    window.addEventListener("scroll", later, true);
    window.addEventListener("resize", later);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", later);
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
</script>

{#if at}
  <!-- Pressing it must not clear the selection before the click lands. -->
  <button type="button" class="selnote" style:left="{at.x}px" style:top="{at.y}px" onpointerdown={(e) => e.preventDefault()} onclick={note}>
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
