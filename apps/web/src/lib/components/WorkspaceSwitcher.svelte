<script lang="ts">
  /**
   * The sidebar's team switcher (Select 02 · Button panel): where this session
   * works — "Your account" or a team. It scopes everything under it, so it sits
   * above the nav. Choosing one hands the id to `onswitch` (the layout switches
   * and reloads to the home page). Shown only with two or more places to work.
   */
  import SelectButtonPanel from "$lib/ui/SelectButtonPanel.svelte";
  import type { SessionWorkspace } from "$lib/api/auth";
  import { workspaceOptions } from "$lib/workspaces";

  interface Props {
    workspaces: SessionWorkspace[];
    /** Where the session works now. */
    current: SessionWorkspace;
    /** The icon rail: the users icon alone, its name read out. */
    compact?: boolean;
    /** A switch is on its way: the button waits. */
    busy?: boolean;
    onswitch: (workspace: SessionWorkspace) => void;
    open?: boolean;
  }

  let { workspaces, current, compact = false, busy = false, onswitch, open = $bindable(false) }: Props = $props();

  const options = $derived(workspaceOptions(workspaces));
  let value = $derived<string | undefined>(current.id);
</script>

<SelectButtonPanel
  label="Team"
  title="Switch team"
  footer="Opens that account's home page. Members, programs and libraries are the account's own."
  {options}
  bind:value
  bind:open
  display={current.own ? "Your account" : current.name}
  {compact}
  icon={compact ? "users" : undefined}
  block={!compact}
  fixed
  disabled={busy}
  onchange={(id) => {
    const next = workspaces.find((w) => w.id === id);
    if (next && next.id !== current.id) onswitch(next);
  }}
/>
