<script lang="ts" module>
  import type { MemberRole } from "@pt/shared";
  import type { AddMember, TrainerAccount } from "$lib/api/admin";

  /** The four admin calls the panel makes (live or the demo's). */
  export interface TeamCalls {
    setTeam: (id: string, name: string | null) => Promise<TrainerAccount[]>;
    addMember: (teamId: string, body: AddMember) => Promise<TrainerAccount[]>;
    setMemberRole: (teamId: string, memberId: string, role: MemberRole) => Promise<TrainerAccount[]>;
    removeMember: (teamId: string, memberId: string) => Promise<{ trainers: TrainerAccount[]; lockedOut: boolean }>;
  }
</script>

<script lang="ts">
  /**
   * Platform → Trainers › a row's team (teams, phase 4a): make the account a
   * team, rename or dissolve it, and manage its members — add an existing
   * trainer or someone new by email, change a role, remove. Members act as
   * coaches until role limits exist (the API answers 422 for an assistant).
   * Every save answers the whole trainer list, handed to `onlist`.
   */
  import { tick } from "svelte";
  import { MEMBER_ROLE_INFO } from "@pt/shared";
  import type { SelectOption } from "$lib/ui/select/options";
  import Button from "$lib/ui/Button.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import InputRename from "$lib/ui/InputRename.svelte";
  import SelectCombobox from "$lib/ui/SelectCombobox.svelte";
  import SelectDescribed from "$lib/ui/SelectDescribed.svelte";
  import Avatar from "$lib/ui/Avatar.svelte";
  import Icon from "$lib/ui/Icon.svelte";

  interface Props {
    /** The account: a team (its owner's row) or a solo one about to become a team. */
    team: TrainerAccount;
    /** The whole list: members by id, and who can be added. */
    trainers: TrainerAccount[];
    calls: TeamCalls;
    /** Saves answer the whole list. */
    onlist: (trainers: TrainerAccount[]) => void;
    /** Polite announcement of what happened. */
    onsay?: (text: string) => void;
    /** Who is signed in: never offered as a member (nobody adds themself). */
    meId?: string | null;
  }

  let { team, trainers, calls, onlist, onsay, meId = null }: Props = $props();

  const ROLE_OPTIONS: SelectOption<MemberRole>[] = [
    { value: "coach", label: MEMBER_ROLE_INFO.coach.label, description: MEMBER_ROLE_INFO.coach.description },
    { value: "assistant", label: MEMBER_ROLE_INFO.assistant.label, description: `${MEMBER_ROLE_INFO.assistant.description} — comes with role limits` },
  ];
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const members = $derived(
    trainers
      .flatMap((t) => (t.teams ?? []).filter((m) => m.workspaceId === team.id).map((m) => ({ person: t, role: m.role as MemberRole })))
      .sort((a, b) => a.person.name.localeCompare(b.person.name)),
  );
  /**
   * Who may join: not the owner, not whoever is already in, not yourself, and never a platform
   * account (admin or support look inside an account through View as, which leaves a record).
   */
  const candidates = $derived(
    trainers
      .filter((t) => t.id !== team.id && t.id !== meId && !t.isAdmin && !t.platformRole && !members.some((m) => m.person.id === t.id))
      .map((t) => ({ value: t.id, label: t.name, hint: t.email })),
  );

  let busy = $state<string | null>(null);
  let error = $state<string | null>(null);
  let teamName = $state("");
  let nameError = $state<string | null>(null);
  /** The add form: an existing trainer picked, or someone new typed. */
  let pick = $state<string | undefined>(undefined);
  let fresh = $state<{ name: string; email: string } | null>(null);
  let memberOnly = $state(false);
  let addError = $state<string | null>(null);
  /** Redraws a member's role picker on its stored role after a refused change. */
  let rev = $state<Record<string, number>>({});

  async function save<T>(key: string, action: () => Promise<T>): Promise<T | null> {
    busy = key;
    error = null;
    try {
      return await action();
    } catch (err) {
      error = (err as Error).message;
      return null;
    } finally {
      busy = null;
    }
  }

  async function makeTeam(e: SubmitEvent) {
    e.preventDefault();
    const name = teamName.trim();
    if (!name) {
      nameError = "Name the team";
      return;
    }
    nameError = null;
    const list = await save("make", () => calls.setTeam(team.id, name));
    if (list) {
      onlist(list);
      onsay?.(`${team.name}'s account is now the team ${name}`);
    }
  }

  async function rename(name: string) {
    const list = await save("rename", () => calls.setTeam(team.id, name));
    if (list) onlist(list);
  }

  async function dissolve() {
    const list = await save("dissolve", () => calls.setTeam(team.id, null));
    if (list) {
      onlist(list);
      onsay?.(`${team.teamName} is a solo account again`);
    }
  }

  async function setRole(memberId: string, role: MemberRole) {
    const list = await save(`role:${memberId}`, () => calls.setMemberRole(team.id, memberId, role));
    if (list) onlist(list);
    else rev[memberId] = (rev[memberId] ?? 0) + 1;
  }

  async function remove(person: TrainerAccount) {
    const out = await save(`remove:${person.id}`, () => calls.removeMember(team.id, person.id));
    if (!out) return;
    onlist(out.trainers);
    onsay?.(
      out.lockedOut
        ? `Removed ${person.name}. They work only in teams and now have none: add them to a team or make them a regular trainer`
        : `Removed ${person.name} from ${team.teamName}`,
    );
  }

  async function startNew(query: string) {
    pick = undefined;
    const typed = query.trim();
    fresh = EMAIL.test(typed) ? { name: "", email: typed } : { name: typed, email: "" };
    await tick();
    document.getElementById(`team-${team.id}-${fresh.name ? "email" : "name"}`)?.focus();
  }

  async function add(e: SubmitEvent) {
    e.preventDefault();
    addError = null;
    let body: AddMember;
    if (fresh) {
      if (!fresh.name.trim() || !EMAIL.test(fresh.email.trim())) {
        addError = "Add their name and the Google email they'll sign in with";
        return;
      }
      body = { name: fresh.name.trim(), email: fresh.email.trim(), role: "coach", memberOnly };
    } else if (pick) {
      body = { trainerId: pick, role: "coach", memberOnly };
    } else {
      addError = "Pick a trainer, or type someone new";
      return;
    }
    const who = fresh ? fresh.name.trim() : (trainers.find((t) => t.id === pick)?.name ?? "them");
    const list = await save("add", () => calls.addMember(team.id, body));
    if (!list) {
      addError = error;
      error = null;
      return;
    }
    onlist(list);
    onsay?.(`Added ${who} to ${team.teamName}`);
    pick = undefined;
    fresh = null;
    memberOnly = false;
  }
</script>

<div class="team" aria-label="Team for {team.name}" role="group">
  {#if !team.teamName}
    <form class="make" onsubmit={makeTeam} novalidate>
      <p class="lede">
        A team works inside {team.name}'s account: every member sees its members, programs and libraries, each signed in
        as themself.
      </p>
      <div class="row">
        <div class="grow">
          <InputField label="Team name" id="team-{team.id}-team" bind:value={teamName} maxlength={80} placeholder="Kai's Studio" error={nameError} />
        </div>
        <Button variant="primary" type="submit" disabled={busy === "make"}>{busy === "make" ? "Making…" : "Make a team"}</Button>
      </div>
    </form>
  {:else}
    <div class="head">
      <Icon name="users" size={14} />
      <InputRename value={team.teamName} thing="team" size="row" maxlength={80} disabled={busy !== null} onsave={rename} />
      <span class="subtle">· {members.length} {members.length === 1 ? "member" : "members"}</span>
      {#if members.length === 0}
        <span class="dissolve">
          <ConfirmButton
            small
            variant="ghost"
            armedVariant="danger"
            label="Dissolve"
            confirmLabel="Dissolve the team?"
            subject={team.teamName}
            disabled={busy !== null}
            onconfirm={dissolve}
          />
        </span>
      {/if}
    </div>

    {#if members.length}
      <ul class="members" aria-label="Members of {team.teamName}">
        {#each members as m (m.person.id)}
          <li>
            <span class="face"><Avatar name={m.person.name} /></span>
            <div class="who">
              <div class="line">
                <strong>{m.person.name}</strong>
                {#if m.person.memberOnly}<span class="tag" title="Works only inside teams: no account of their own">Team only</span>{/if}
              </div>
              <div class="subtle mail">{m.person.email}</div>
            </div>
            <div class="acts">
              <div class="rolepick">
                {#key rev[m.person.id] ?? 0}
                  <SelectDescribed
                    label="Role for {m.person.name}"
                    hideLabel
                    compact
                    maxWidth="140px"
                    options={ROLE_OPTIONS}
                    value={m.role}
                    disabled={busy !== null}
                    onchange={(v) => setRole(m.person.id, v)}
                  />
                {/key}
              </div>
              <ConfirmButton
                small
                label={busy === `remove:${m.person.id}` ? "Removing…" : "Remove"}
                confirmLabel="Remove from team?"
                subject={m.person.name}
                disabled={busy !== null}
                onconfirm={() => remove(m.person)}
              />
            </div>
          </li>
        {/each}
      </ul>
    {/if}

    <form class="add" onsubmit={add} novalidate>
      <div class="addhead">Add a member</div>
      {#if fresh}
        <div class="fields">
          <InputField label="Name" id="team-{team.id}-name" bind:value={fresh.name} maxlength={120} autocomplete="off" placeholder="Full name" />
          <InputField
            label="Google email"
            id="team-{team.id}-email"
            type="email"
            bind:value={fresh.email}
            maxlength={254}
            autocomplete="off"
            placeholder="name@gmail.com"
          />
        </div>
      {:else}
        <SelectCombobox
          label="Trainer to add"
          placeholder="Search trainers"
          options={candidates}
          bind:value={pick}
          emptyText="No trainer matches"
          oncreate={startNew}
          createLabel={(q) => `Someone new: “${q}”`}
        />
      {/if}
      <label class="check">
        <input type="checkbox" bind:checked={memberOnly} />
        <span>Works only in this team <span class="subtle">— no account of their own</span></span>
      </label>
      <div class="foot">
        <Button variant="primary" small type="submit" disabled={busy === "add"}>
          {#snippet icon()}<Icon name="plus" />{/snippet}
          {busy === "add" ? "Adding…" : "Add as coach"}
        </Button>
        {#if fresh}<Button small variant="ghost" type="button" onclick={() => (fresh = null)}>Pick a trainer instead</Button>{/if}
      </div>
      {#if addError}<p class="err" role="alert">Couldn't add them — {addError}</p>{/if}
    </form>
  {/if}
  {#if error}<p class="err" role="alert">{error}</p>{/if}
</div>

<style>
  .team { display: flex; flex-direction: column; gap: 12px; padding: 12px; border: 1px solid var(--line-soft); border-radius: var(--radius); background: var(--well); min-width: 0; }
  .lede { margin: 0 0 8px; font-size: 13px; color: var(--muted); }
  .row { display: flex; align-items: flex-end; gap: 8px; flex-wrap: wrap; }
  .grow { flex: 1 1 200px; min-width: 0; }
  .head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
  .head :global(svg) { color: var(--muted); flex: none; }
  .dissolve { margin-left: auto; }
  .members { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; border-top: 1px solid var(--line-soft); }
  .members li { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--line-soft); flex-wrap: wrap; }
  .face { flex: none; }
  .who { flex: 1 1 140px; min-width: 0; }
  .line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .mail { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .acts { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .rolepick { width: 140px; }
  .tag { font-size: 11px; padding: 1px 6px; border: 1px solid var(--line); border-radius: 99px; color: var(--muted); white-space: nowrap; }
  .add { display: flex; flex-direction: column; gap: 8px; }
  .addhead { font: 600 12px var(--font-ui); color: var(--muted); }
  .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
  .check { display: flex; align-items: center; gap: 6px; font-size: 13px; }
  .foot { display: flex; gap: 8px; flex-wrap: wrap; }
  .subtle { color: var(--muted); font-size: 12px; }
  .err { margin: 0; color: var(--bad); font-size: 13px; }
</style>
