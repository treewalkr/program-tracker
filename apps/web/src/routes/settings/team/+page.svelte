<script lang="ts">
  /**
   * Settings → Team (teams, phase 4c). The owner (workspace.manage) manages their own team here:
   * its name, who is in it and their roles, invites by email, and its history — one request for the
   * whole page. A coach or an assistant sees where they work and can leave.
   *
   * An invite shows only what the owner typed (the email, the role) until the person answers, so
   * whether that email already had an account never shows. The app sends no email: the owner hands
   * them the sign-in link.
   */
  import { onMount } from "svelte";
  import { MEMBER_ROLE_INFO, type MemberRole } from "@pt/shared";
  import { api } from "$lib/api";
  import type { TeamViewDto } from "$lib/api/types";
  import { sessionCan } from "$lib/access";
  import { loadTeamPage } from "$lib/pageLoads";
  import { clearAllNewClientDrafts } from "$lib/newClientDraft";
  import Panel from "$lib/ui/Panel.svelte";
  import Button from "$lib/ui/Button.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import InputRename from "$lib/ui/InputRename.svelte";
  import InputCopy from "$lib/ui/InputCopy.svelte";
  import SelectDescribed from "$lib/ui/SelectDescribed.svelte";
  import Note from "$lib/ui/Note.svelte";
  import SkeletonRows from "$lib/ui/SkeletonRows.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import TeamMemberList, { TEAM_ROLE_OPTIONS, type TeamListMember } from "$lib/components/TeamMemberList.svelte";
  import TeamHistory from "$lib/components/TeamHistory.svelte";

  let { data } = $props();

  const session = $derived(data.session);
  const owner = $derived(sessionCan(session, "workspace.manage"));
  const here = $derived(session.kind !== "signedOut" ? (session.workspace ?? null) : null);

  // ── the owner ──
  /** The page: undefined while it loads, null when it couldn't. */
  let view = $state<TeamViewDto | null | undefined>(undefined);
  let loadError = $state<string | null>(null);
  let busy = $state<string | null>(null);
  let error = $state<string | null>(null);
  let said = $state("");

  onMount(() => {
    if (!owner) return;
    loadTeamPage(api).then(
      (v) => (view = v),
      (err) => {
        view = null;
        loadError = (err as Error).message;
      },
    );
  });

  async function save(key: string, run: () => Promise<TeamViewDto>): Promise<boolean> {
    busy = key;
    error = null;
    try {
      view = await run();
      return true;
    } catch (err) {
      error = (err as Error).message;
      return false;
    } finally {
      busy = null;
    }
  }

  const members = $derived<TeamListMember[]>(
    (view?.members ?? []).map((m) => ({ ...m, waiting: m.name === null })),
  );
  const joined = $derived(members.filter((m) => !m.waiting).length);
  const waiting = $derived(members.length - joined);

  async function rename(name: string) {
    if (await save("rename", () => api.renameTeam(name))) said = `Renamed the team to ${name}`;
  }
  const setRole = (m: TeamListMember, role: MemberRole) =>
    save(`role:${m.id}`, () => api.setTeamRole(m.id, role)).then((ok) => {
      if (ok) said = `${m.name ?? m.email} is now ${MEMBER_ROLE_INFO[role].label.toLowerCase()}`;
      return ok;
    });
  async function remove(m: TeamListMember) {
    if (await save(`remove:${m.id}`, () => api.removeFromTeam(m.id))) {
      said = m.waiting ? `Cancelled the invite to ${m.email}` : `Removed ${m.name ?? m.email} from the team`;
    }
  }

  // invite
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  let email = $state("");
  let role = $state<MemberRole>("coach");
  let inviteError = $state<string | null>(null);
  /** The invite just sent: who and as what, for the hand-off note with the sign-in link. */
  let sent = $state<{ email: string; role: MemberRole } | null>(null);
  const signInLink = $derived(typeof location === "undefined" ? "/login" : `${location.origin}/login`);

  async function invite(e: SubmitEvent) {
    e.preventDefault();
    inviteError = null;
    const typed = email.trim().toLowerCase();
    if (!EMAIL.test(typed)) {
      inviteError = "Type the Google email they sign in with";
      return;
    }
    const ok = await save("invite", () => api.inviteToTeam(typed, role));
    if (!ok) {
      inviteError = error;
      error = null;
      return;
    }
    sent = { email: typed, role };
    said = `Invited ${typed} as ${MEMBER_ROLE_INFO[role].label.toLowerCase()}`;
    email = "";
    role = "coach";
  }

  // ── a member: leave ──
  /** A team-only person in no other team: leaving leaves them nowhere to work. */
  const lastTeam = $derived(
    session.kind !== "signedOut" && !!session.memberOnly && (session.workspaces ?? []).filter((w) => !w.own).length <= 1,
  );
  let leaving = $state(false);
  let leaveError = $state<string | null>(null);
  async function leave() {
    leaving = true;
    leaveError = null;
    try {
      await api.leaveTeam();
      clearAllNewClientDrafts();
      // a full reload home: this account's ids and caches are no longer ours (a team-only
      // person with no team lands on the no-team page)
      window.location.assign("/");
    } catch (err) {
      leaveError = (err as Error).message;
      leaving = false;
    }
  }
</script>

{#if owner}
  {#if view === undefined}
    <Panel title="Team">
      <div class="pad" aria-busy="true"><span class="sr-only" role="status">Loading your team…</span><SkeletonRows rows={3} /></div>
    </Panel>
  {:else if view === null}
    <Panel title="Team"><p class="pad muted">Your team isn't available right now — {loadError}</p></Panel>
  {:else}
    <Panel title="Team" count={waiting ? `${joined} in · ${waiting} invited` : `${joined} in`}>
      <div class="pad stack">
        <div class="name">
          <Icon name="users" size={14} />
          <InputRename value={view.team.name} thing="team" size="row" maxlength={80} disabled={busy !== null} onsave={rename} />
        </div>
        <p class="muted lede">
          Everyone here works in this account, each signed in as themself: they see every member, program and
          library. Coaches do everything but the team and account settings; assistants read everything and save
          session logs and assessments.
        </p>
        {#if members.length}
          <TeamMemberList members={members} label="Members of {view.team.name}" busyKey={busy} onrole={setRole} onremove={remove} />
        {:else}
          <p class="muted">Nobody else is in the team yet. Invite someone below.</p>
        {/if}
        {#if error}<p class="err" role="alert">{error}</p>{/if}
        <TeamHistory events={view.events} label="History of {view.team.name}" />
      </div>
    </Panel>

    <Panel title="Invite someone">
      <form class="pad stack" onsubmit={invite} novalidate>
        <div class="fields">
          <div class="grow">
            <InputField
              label="Google email"
              type="email"
              bind:value={email}
              maxlength={254}
              autocomplete="off"
              spellcheck={false}
              placeholder="name@gmail.com"
              error={inviteError}
            />
          </div>
          <div class="rolepick">
            <SelectDescribed label="Role" compact options={TEAM_ROLE_OPTIONS} value={role} onchange={(v) => (role = v)} />
          </div>
        </div>
        <p class="muted small">
          Someone new gets a login that works only in this team. A trainer who already has an account keeps it and
          joins once they accept. Either way they show as invited until then.
        </p>
        <div class="foot">
          <Button variant="primary" small type="submit" disabled={busy !== null}>
            {#snippet icon()}<Icon name="plus" />{/snippet}
            {busy === "invite" ? "Inviting…" : "Invite"}
          </Button>
        </div>
        {#if sent}
          <Note tone="ok" role="status">
            <div class="sent">
              <p>
                Invited <strong>{sent.email}</strong> as {MEMBER_ROLE_INFO[sent.role].label.toLowerCase()}. The app doesn't
                email invites: send them this link, and they sign in with Google as {sent.email}.
              </p>
              <InputCopy label="Sign-in link" value={signInLink} />
            </div>
          </Note>
        {/if}
      </form>
    </Panel>
  {/if}
  <p class="sr-only" aria-live="polite">{said}</p>
{:else if here && !here.own}
  <Panel title="Team">
    <div class="pad stack">
      <p>
        You work in <strong>{here.name}</strong> as {here.role === "owner" ? "its owner" : MEMBER_ROLE_INFO[here.role].label.toLowerCase()}.
        {#if here.role !== "owner"}<span class="muted">{MEMBER_ROLE_INFO[here.role].description}.</span>{/if}
      </p>
      <p class="muted">Only the team's owner changes who is in it and what each person can do.</p>
      {#if lastTeam}
        <Note tone="warn" role="note">
          You work only in teams, and {here.name} is your only one. If you leave, you'll have no team: you won't be
          able to open members, programs or anything else until someone adds you again. You can still sign in.
        </Note>
      {:else}
        <p class="muted">
          Leaving takes you out of {here.name}: its members and programs stay with the team, and you go back to
          {session.kind !== "signedOut" && session.memberOnly ? "your other team" : "your own account"}.
        </p>
      {/if}
      <div class="foot">
        <ConfirmButton
          small
          variant="default"
          armedVariant="danger"
          label={leaving ? "Leaving…" : `Leave ${here.name}`}
          confirmLabel={lastTeam ? "Leave and lose access?" : `Leave ${here.name}?`}
          busy={leaving}
          onconfirm={leave}
        />
      </div>
      {#if leaveError}<p class="err" role="alert">Couldn't leave — {leaveError}</p>{/if}
    </div>
  </Panel>
{:else}
  <Panel title="Team"><p class="pad muted">You're in your own account, which isn't a team.</p></Panel>
{/if}

<style>
  .pad { padding: 12px 16px; }
  .stack { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .name { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .name :global(svg) { color: var(--muted); flex: none; }
  .lede { margin: 0; font-size: 13px; }
  .fields { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-start; }
  .grow { flex: 1 1 220px; min-width: 0; }
  .rolepick { flex: 0 1 220px; min-width: 0; }
  .foot { display: flex; gap: 8px; flex-wrap: wrap; }
  .sent { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .sent p { margin: 0; overflow-wrap: anywhere; }
  .muted { color: var(--muted); }
  .small { font-size: 12px; margin: 0; }
  p { margin: 0; }
  .err { color: var(--bad); font-size: 13px; }
</style>
