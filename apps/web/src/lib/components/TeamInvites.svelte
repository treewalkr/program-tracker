<script lang="ts">
  /**
   * A team owner's invites waiting for this person (teams, phase 4c): each says which team, the
   * role offered and who sent it, with Join and Decline. Joining moves the session into that team
   * (a full reload: another account's ids); declining just drops the line. Shown above every page
   * and on the no-team page, where a team-only person with no team waits for one.
   */
  import { MEMBER_ROLE_INFO } from "@pt/shared";
  import type { SessionInvite } from "$lib/api/auth";
  import Note from "$lib/ui/Note.svelte";
  import Button from "$lib/ui/Button.svelte";

  interface Props {
    invites: SessionInvite[];
    /** Join (true) or decline (false) one invite; reject with the reason it was refused. */
    onanswer: (invite: SessionInvite, accept: boolean) => Promise<void>;
  }

  let { invites, onanswer }: Props = $props();

  let busy = $state<string | null>(null);
  let error = $state<string | null>(null);
  let gone = $state<string[]>([]);
  const shown = $derived(invites.filter((i) => !gone.includes(i.workspaceId)));

  async function answer(invite: SessionInvite, accept: boolean) {
    busy = `${accept ? "join" : "decline"}:${invite.workspaceId}`;
    error = null;
    try {
      await onanswer(invite, accept);
      if (!accept) gone = [...gone, invite.workspaceId];
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = null;
    }
  }
</script>

{#each shown as invite (invite.workspaceId)}
  <Note tone="ok" role="status" class="team-invite">
    <div class="invite">
      <p>
        {#if invite.invitedBy}<strong>{invite.invitedBy}</strong> invited you{:else}You're invited{/if}
        to work in <strong>{invite.name}</strong> as {MEMBER_ROLE_INFO[invite.role].label.toLowerCase()}.
        <span class="muted">{MEMBER_ROLE_INFO[invite.role].description}.</span>
      </p>
      <div class="acts">
        <Button variant="primary" small disabled={busy !== null} onclick={() => answer(invite, true)}>
          {busy === `join:${invite.workspaceId}` ? "Joining…" : `Join ${invite.name}`}
        </Button>
        <Button variant="ghost" small disabled={busy !== null} onclick={() => answer(invite, false)}>
          {busy === `decline:${invite.workspaceId}` ? "Declining…" : "Decline"}
        </Button>
      </div>
    </div>
  </Note>
{/each}
{#if error}<p class="err" role="alert">Couldn't answer the invite — {error}</p>{/if}

<style>
  .invite { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .invite p { margin: 0; overflow-wrap: anywhere; }
  .acts { display: flex; gap: 6px; flex-wrap: wrap; }
  .muted { color: var(--muted); }
  .err { color: var(--bad); font-size: 13px; margin: 4px 0 0; }
</style>
