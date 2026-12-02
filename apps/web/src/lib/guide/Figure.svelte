<script lang="ts">
  import type { Snippet } from "svelte";
  import { rich } from "./rich";

  /**
   * A drawn specimen of the real screen, not a screenshot: it stays crisp,
   * follows the theme and language, and nothing inside it is interactive
   * (`inert`), so a reader never mistakes the picture for the product.
   * `controls` sits above the picture, outside the inert stage. `key` is the
   * picture's numbered legend: drawn in the same frame, but outside the inert
   * stage so screen readers read it. The caption names the figure.
   */
  let { caption, children, controls, key = [] }: { caption: string; children: Snippet; controls?: Snippet; key?: readonly string[] } = $props();
  const uid = $props.id();
</script>

<figure class="fig" aria-labelledby="{uid}-cap">
  {#if controls}<div class="controls">{@render controls()}</div>{/if}
  <div class="frame">
    <div class="stage" inert>{@render children()}</div>
    {#if key.length}
      <ol class="key">
        {#each key as item, i (i)}<li><span class="n" aria-hidden="true">{i + 1}</span><span>{@html rich(item)}</span></li>{/each}
      </ol>
    {/if}
  </div>
  <figcaption id="{uid}-cap">{caption}</figcaption>
</figure>

<style>
  .fig { margin: 4px 0 16px; }
  .controls { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-bottom: 6px; font-size: 13px; color: var(--muted); }
  .frame { border: 1px solid var(--line); border-radius: var(--radius); background: var(--well); overflow: hidden; container-type: inline-size; }
  .stage { display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; padding: 16px; overflow: hidden; container-type: inline-size; }
  figcaption { max-width: 60ch; margin-top: 6px; font-size: 13px; line-height: 1.5; color: var(--muted); text-wrap: pretty; }

  /* The legend for the picture's numbered callouts, in the frame under it. */
  .key { list-style: none; margin: -4px auto 0; padding: 0 16px 16px; max-width: 712px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 16px; font-size: 12.5px; line-height: 1.45; }
  .key li { display: flex; gap: 8px; align-items: baseline; }
  .key .n { display: inline-grid; place-items: center; flex: none; width: 18px; height: 18px; border-radius: 50%; background: var(--hover-ink); color: var(--on-ink); font: 600 11px/1 var(--font-mono); transform: translateY(3px); }
  .key :global(em) { font-style: normal; font-weight: 500; }
  @container (max-width: 560px) { .key { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 640px) { .stage { padding: 12px; } .key { padding: 0 12px 12px; } }
</style>
