<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import TeamMemberList from './TeamMemberList.svelte';

  const { Story } = defineMeta({
    title: 'Domain/Teams/TeamMemberList',
    component: TeamMemberList,
    parameters: {
      docs: {
        description: {
          component:
            "A team's members as rows: who they are, their tags (Invited, Not signed in yet, Access off, Team only), a role picker (Select 07) and Remove — Cancel invite for an invite still waiting, which shows only the email the owner typed. Shared by Platform → Trainers › Team and Settings → Team.",
        },
      },
    },
  });
</script>

<script lang="ts">
  import type { TeamListMember } from './TeamMemberList.svelte';

  let members = $state<TeamListMember[]>([
    { id: 'm1', name: 'Mia Wong', email: 'mia@demo.test', role: 'coach', status: 'active' },
    { id: 'm2', name: 'Lee Ong', email: 'lee@demo.test', role: 'assistant', status: 'active', memberOnly: true },
    { id: 'm3', name: 'Jo Ito', email: 'jo@demo.test', role: 'coach', status: 'disabled' },
    { id: 'm4', name: null, email: 'sam@demo.test', role: 'coach', status: 'invited', waiting: true },
  ]);
  let said = $state('');
</script>

{#snippet list()}
  <div style="max-width: 640px;">
    <TeamMemberList
      {members}
      label="Members of Your Studio"
      onrole={async (m, role) => {
        members = members.map((x) => (x.id === m.id ? { ...x, role } : x));
        said = `${m.name ?? m.email} is now ${role}`;
        return true;
      }}
      onremove={(m) => {
        members = members.filter((x) => x.id !== m.id);
        said = `${m.waiting ? 'Cancelled the invite to' : 'Removed'} ${m.name ?? m.email}`;
      }}
    />
    <p style="font-size: 12px; color: var(--muted);" aria-live="polite">{said}</p>
  </div>
{/snippet}

<Story name="Members and a waiting invite" template={list} />
