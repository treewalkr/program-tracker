<script lang="ts">
  import { tick } from "svelte";
  import { localDateOf } from "@pt/shared";
  import type { ProgramDto } from "$lib/api/types";
  import { programOptions } from "$lib/plan/programs";
  import SelectButtonPanel from "$lib/ui/SelectButtonPanel.svelte";

  /**
   * The chat header's Programs picker ("Programs 3"): every program the member has, live first,
   * then drafts (AI-approved or hand-made), then the archive, each with its version and dates.
   * Picking one opens it in the program panel beside the chat. Select 02 (Button panel).
   *
   * Folded (the narrowest phones), the header has no room for it: the ⋯ menu's "Programs (3)…"
   * sets `open`, and the same panel opens under the header, its trigger kept off screen (it holds
   * the keyboard: arrows, Enter, Esc). Closed without a pick, `onfoldclose` puts focus back.
   */
  interface Props {
    programs: ProgramDto[];
    firstName: string;
    /** The program open in the panel now. */
    openId?: string | null;
    /** A phone header: the layers icon alone ("Programs, 3" is read out). */
    compact?: boolean;
    /** No room in the header: shown only while `open`, from the ⋯ menu. */
    folded?: boolean;
    open?: boolean;
    onfoldclose?: () => void;
    onopen: (programId: string) => void;
  }

  let { programs, firstName, openId = null, compact = false, folded = false, open = $bindable(false), onfoldclose, onopen }: Props = $props();
  const options = $derived(programOptions(programs, localDateOf(Date.now())));
  let root = $state<HTMLDivElement | null>(null);
  let picked = false;

  // Folded: the panel opens from the ⋯ menu, so its trigger takes focus for the keyboard; closed without a pick, focus goes back.
  let wasOpen = false;
  $effect(() => {
    const now = open && folded;
    if (now && !wasOpen) {
      picked = false;
      void tick().then(() => root?.querySelector<HTMLElement>("button")?.focus());
    } else if (!now && wasOpen && !picked) {
      void tick().then(() => {
        if (document.activeElement === document.body || !document.activeElement) onfoldclose?.();
      });
    }
    wasOpen = now;
  });
</script>

{#if programs.length && (!folded || open)}
  <div class="pk" class:folded bind:this={root}>
    <SelectButtonPanel
      label="Programs"
      display={String(programs.length)}
      mono
      {compact}
      icon="layers"
      title={`${firstName}'s programs`}
      footer="Opens in the program panel beside the chat."
      {options}
      value={openId ?? undefined}
      bind:open
      onchange={(v) => {
        picked = true;
        onopen(v);
      }}
    />
  </div>
{/if}

<style>
  .pk {
    display: contents;
  }
  /* Folded: no width in the header; the panel hangs from the header's foot, the trigger off screen. */
  .pk.folded {
    display: flex;
    align-self: stretch;
    width: 0;
    position: relative;
  }
  .pk.folded :global(.dd) {
    height: 100%;
  }
  .pk.folded :global(.sel) {
    position: absolute;
    width: 1px;
    height: 1px;
    min-height: 0;
    padding: 0;
    border: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
