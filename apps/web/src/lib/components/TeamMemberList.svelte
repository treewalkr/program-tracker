<script lang="ts" module>
  import { MEMBER_ROLE_INFO, type MemberRole } from "@pt/shared";
  import type { SelectOption } from "$lib/ui/select/options";

  /** The member roles as a role picker (Select 07) lists them, each with its one-line explanation. */
  export const TEAM_ROLE_OPTIONS: SelectOption<MemberRole>[] = [
    { value: "coach", label: MEMBER_ROLE_INFO.coach.label, description: MEMBER_ROLE_INFO.coach.description },
    { value: "assistant", label: MEMBER_ROLE_INFO.assistant.label, description: MEMBER_ROLE_INFO.assistant.description },
  ];

  /** One person in a team's list: the admin's panel (Platform → Trainers) and the owner's (Settings → Team). */
  export interface TeamListMember {
    id: string;
    /** null = an invite still waiting: only its email is known to the owner. */
    name: string | null;
    email: string;
    role: MemberRole;
    /** Works only in teams: no account of their own. */
    memberOnly?: boolean;
    /** invited = never signed in; disabled = their access is off. */
    status?: "invited" | "active" | "disabled";
    /** An invite they haven't accepted yet: not a member until they do. */
    waiting?: boolean;
  }
</script>

<script lang="ts">
  /**
   * A team's members as rows: who, their tags (invited, team only, access off), a role picker
   * (Select 07, the role's one-line explanation) and Remove — "Cancel invite" for an invite still
   * waiting. Shared by the admin's team panel and the owner's Settings → Team.
   */
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import SelectDescribed from "$lib/ui/SelectDescribed.svelte";
  import Avatar from "$lib/ui/Avatar.svelte";

  interface Props {
    members: TeamListMember[];
    /** The list's accessible name ("Members of Kai's Studio"). */
    label: string;
    /** A change is running: every control waits. `busyKey` = `remove:<id>` while that one is removed. */
    busyKey?: string | null;
    /** Change a role; resolve false when refused, so the picker shows the stored role again. */
    onrole: (member: TeamListMember, role: MemberRole) => Promise<boolean>;
    onremove: (member: TeamListMember) => void;
  }

  let { members, label, busyKey = null, onrole, onremove }: Props = $props();

  /** Redraws a member's role picker on its stored role after a refused change. */
  let rev = $state<Record<string, number>>({});
  async function setRole(m: TeamListMember, role: MemberRole) {
    if (!(await onrole(m, role))) rev[m.id] = (rev[m.id] ?? 0) + 1;
  }
  const who = (m: TeamListMember) => m.name ?? m.email;
</script>

<ul class="members" aria-label={label}>
  {#each members as m (m.id)}
    <li>
      <span class="face"><Avatar name={who(m)} /></span>
      <div class="who">
        <div class="line">
          <strong>{who(m)}</strong>
          {#if m.waiting}
            <span class="tag" title="Invited: not in the team until they accept">Invited</span>
          {:else if m.status === "invited"}
            <span class="tag" title="Added, but hasn't signed in yet">Not signed in yet</span>
          {/if}
          {#if m.status === "disabled" && !m.waiting}<span class="tag" title="Their access is turned off">Access off</span>{/if}
          {#if m.memberOnly}<span class="tag" title="Works only inside teams: no account of their own">Team only</span>{/if}
        </div>
        {#if m.name}<div class="subtle mail">{m.email}</div>{/if}
      </div>
      <div class="acts">
        <div class="rolepick">
          {#key rev[m.id] ?? 0}
            <SelectDescribed
              label="Role for {who(m)}"
              hideLabel
              compact
              maxWidth="140px"
              options={TEAM_ROLE_OPTIONS}
              value={m.role}
              disabled={busyKey !== null}
              onchange={(v) => setRole(m, v)}
            />
          {/key}
        </div>
        <ConfirmButton
          small
          label={busyKey === `remove:${m.id}` ? (m.waiting ? "Cancelling…" : "Removing…") : m.waiting ? "Cancel invite" : "Remove"}
          confirmLabel={m.waiting ? "Cancel the invite?" : "Remove from team?"}
          subject={who(m)}
          disabled={busyKey !== null}
          onconfirm={() => onremove(m)}
        />
      </div>
    </li>
  {/each}
</ul>

<style>
  .members { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; border-top: 1px solid var(--line-soft); }
  .members li { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--line-soft); flex-wrap: wrap; }
  .face { flex: none; }
  .who { flex: 1 1 140px; min-width: 0; }
  .line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
  .line strong { overflow-wrap: anywhere; }
  .mail { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .acts { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .rolepick { width: 140px; }
  .tag { font-size: 11px; padding: 1px 6px; border: 1px solid var(--line); border-radius: 99px; color: var(--muted); white-space: nowrap; }
  .subtle { color: var(--muted); font-size: 12px; }
</style>
