<script lang="ts">
  import { localDateOf } from "@pt/shared";
  import type { ProgramDto } from "$lib/api/types";
  import { programOptions } from "$lib/plan/programs";
  import SelectButtonPanel from "$lib/ui/SelectButtonPanel.svelte";

  /**
   * The chat header's Programs picker ("Programs 3"): every program the member has, live first,
   * then drafts (AI-approved or hand-made), then the archive, each with its version and dates.
   * Picking one opens it in the program panel beside the chat. Select 02 (Button panel).
   */
  interface Props {
    programs: ProgramDto[];
    firstName: string;
    /** The program open in the panel now. */
    openId?: string | null;
    /** A phone header: the count alone ("Programs" is read out). */
    compact?: boolean;
    onopen: (programId: string) => void;
  }

  let { programs, firstName, openId = null, compact = false, onopen }: Props = $props();
  const options = $derived(programOptions(programs, localDateOf(Date.now())));
</script>

{#if programs.length}
  <SelectButtonPanel
    label="Programs"
    display={String(programs.length)}
    mono
    {compact}
    title={`${firstName}'s programs`}
    footer="Opens in the program panel beside the chat."
    {options}
    value={openId ?? undefined}
    onchange={(v) => onopen(v)}
  />
{/if}
