<script lang="ts">
  import { tick } from "svelte";
  import { feedbackMode } from "./mode.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import LinkButton from "$lib/ui/LinkButton.svelte";

  /**
   * The Feedback launcher docked in a page's own line (the plan chat's footnote under the
   * composer), for a page where the floating pill would cover the thread or the canvas. While it
   * is mounted the idle pill hides (`--feedback-idle`); feedback mode itself still floats.
   */
  $effect(() => {
    const root = document.documentElement;
    root.style.setProperty("--feedback-idle", "none");
    root.dataset.feedbackDocks = String(Number(root.dataset.feedbackDocks ?? 0) + 1);
    return () => {
      const left = Number(root.dataset.feedbackDocks ?? 1) - 1;
      if (left > 0) root.dataset.feedbackDocks = String(left);
      else {
        delete root.dataset.feedbackDocks;
        root.style.removeProperty("--feedback-idle");
      }
    };
  });

  // The launcher leaves as feedback mode starts: focus goes to the mode's toolbar.
  async function start() {
    feedbackMode.set(true);
    await tick();
    document.querySelector<HTMLElement>('.bar.on[role="toolbar"] button')?.focus();
  }
</script>

{#if !feedbackMode.on}
  <LinkButton class="fb-dock" onclick={start}><Icon name="comment" />Feedback</LinkButton>
{/if}

<style>
  :global(.lnk.fb-dock) {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--muted);
    font-weight: 500;
  }
  :global(.lnk.fb-dock:hover) {
    color: var(--ink);
  }
  :global(.lnk.fb-dock svg) {
    width: 13px;
    height: 13px;
  }
</style>
