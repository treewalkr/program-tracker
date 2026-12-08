<script lang="ts">
  /**
   * The dead end for a team-only person with no team to work in (removed from it, the team
   * gone, or teams paused). They never get an account of their own, so there is nothing
   * else to show: who they are, why, and Sign out. The layout sends every path here.
   */
  import { goto } from "$app/navigation";
  import { authApi } from "$lib/api/auth";
  import { clearAllNewClientDrafts } from "$lib/newClientDraft";
  import Button from "$lib/ui/Button.svelte";
  import Panel from "$lib/ui/Panel.svelte";
  import TeamInvites from "$lib/components/TeamInvites.svelte";
  import { answerTeamInvite } from "$lib/teamInvites";

  let { data } = $props();

  const person = $derived(data.session.kind === "signedIn" ? data.session.trainer : null);
  const ended = $derived(data.session.kind !== "signedOut" ? data.session.workspaceEnded : null);
  const why = $derived(
    ended === "flag_off"
      ? "Teams are paused for now, so there's no team for you to work in."
      : ended === "disabled"
        ? "The team you work in has been switched off."
        : "You're no longer in a team, and your login only works inside one.",
  );
  /** An owner's invite waiting (teams on): joining it is the way back in. */
  const invites = $derived(
    data.session.kind !== "signedOut" && data.session.flags?.teams === true ? (data.session.invites ?? []) : [],
  );
  let leaving = $state(false);

  async function signOut() {
    leaving = true;
    clearAllNewClientDrafts();
    await authApi.signOut();
    await goto("/login", { invalidateAll: true });
  }
</script>

<svelte:head><title>No team · Program Tracker</title></svelte:head>

<main class="no-team">
  <Panel title="No team to work in">
    <div class="body">
      {#if person}<p class="who">Signed in as <strong>{person.name}</strong> · {person.email}</p>{/if}
      <p>{why}</p>
      {#if invites.length}
        <TeamInvites {invites} onanswer={answerTeamInvite} />
      {:else}
        <p class="next">Ask the person who added you to add you back, or to make you a regular trainer.</p>
      {/if}
      <div class="actions">
        <Button variant="primary" onclick={signOut} disabled={leaving}>Sign out</Button>
      </div>
    </div>
  </Panel>
</main>

<style>
  .no-team {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: 24px 16px;
    box-sizing: border-box;
  }
  .no-team :global(.panel) { width: min(440px, 100%); }
  .body { padding: 16px; display: flex; flex-direction: column; gap: 8px; }
  .body p { margin: 0; overflow-wrap: anywhere; }
  .who { color: var(--muted); font-size: 13px; }
  .next { color: var(--muted); }
  .actions { margin-top: 8px; }
</style>
