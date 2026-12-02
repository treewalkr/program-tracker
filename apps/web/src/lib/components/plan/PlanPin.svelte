<script lang="ts">
  import type { ProgramDto } from "$lib/api/types";
  import type { PlanPin } from "$lib/plan/pin";
  import DraftBanner from "$lib/components/DraftBanner.svelte";
  import Button from "$lib/ui/Button.svelte";

  /**
   * The plan chat's pin above the thread (and on the landing): where the member's plan stands, with
   * its one or two actions (`planPin` picks it). A build or a draft being written: Watch progress
   * and Cancel. A draft ready: Review. A draft program: Open program and Activate. The live program:
   * Open program, the title alone once the chat has messages. Open program hides while that program
   * is open in the panel.
   */
  interface Props {
    pin: PlanPin;
    /** The program open in the panel now (`?program=`). */
    openProgramId?: string | null;
    activating?: boolean;
    cancelling?: boolean;
    onwatch?: () => void;
    oncancel?: () => void;
    onreview?: () => void;
    onopen?: (programId: string) => void;
    onactivate?: (program: ProgramDto) => void;
  }

  let { pin, openProgramId = null, activating = false, cancelling = false, onwatch, oncancel, onreview, onopen, onactivate }: Props = $props();
  const p = $derived(pin.program);
</script>

<div data-pin={pin.key}>
  <DraftBanner tone={pin.tone} title={pin.title} text={pin.text ?? undefined} spread={pin.key === "ready"} compact={!pin.text}>
    {#snippet actions()}
      {#if pin.key === "build" || pin.key === "writing"}
        <Button small onclick={() => onwatch?.()}>Watch progress</Button>
        {#if oncancel}<Button small variant="ghost" data-act="cancel" aria-disabled={cancelling || undefined} onclick={() => !cancelling && oncancel()}>{cancelling ? "Cancelling…" : "Cancel"}</Button>{/if}
      {:else if pin.key === "ready"}
        <Button small variant="primary" onclick={() => onreview?.()}>Review</Button>
      {:else if p}
        {#if p.id !== openProgramId}<Button small onclick={() => onopen?.(p.id)} data-act="open" data-open={p.id}>Open program</Button>{/if}
        {#if pin.key === "approved" || pin.key === "draft"}
          <Button small variant="primary" data-act="activate" aria-disabled={activating || undefined} onclick={() => !activating && onactivate?.(p)}>{activating ? "Activating…" : "Activate"}</Button>
        {/if}
      {/if}
    {/snippet}
  </DraftBanner>
</div>
