<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import TeamInvites from './TeamInvites.svelte';

  const { Story } = defineMeta({
    title: 'Domain/Teams/TeamInvites',
    component: TeamInvites,
    parameters: {
      docs: {
        description: {
          component:
            "A team owner's invites waiting for this person: the team, the role offered, who sent it, with Join and Decline. Shown above every page and on the no-team page.",
        },
      },
    },
  });
</script>

<script lang="ts">
  import type { SessionInvite } from '$lib/api/auth';

  const invites: SessionInvite[] = [
    { workspaceId: 'ws-kai', name: "Kai's Studio", role: 'coach', invitedBy: 'Kai Tan', at: '2026-12-01T09:00:00.000Z' },
  ];
  const two: SessionInvite[] = [
    ...invites,
    { workspaceId: 'ws-bo', name: 'Bo Fitness', role: 'assistant', invitedBy: null, at: '2026-12-02T09:00:00.000Z' },
  ];
  const answer = () => new Promise<void>((r) => setTimeout(r, 400));
  const refused = () => Promise.reject(new Error('invite not found'));
</script>

{#snippet one()}
  <div style="max-width: 640px;"><TeamInvites {invites} onanswer={answer} /></div>
{/snippet}
{#snippet several()}
  <div style="max-width: 640px; display: flex; flex-direction: column; gap: 8px;"><TeamInvites invites={two} onanswer={answer} /></div>
{/snippet}
{#snippet gone()}
  <div style="max-width: 640px;"><TeamInvites {invites} onanswer={refused} /></div>
{/snippet}

<Story name="One invite" template={one} />
<Story name="Two teams" template={several} />
<Story name="Invite withdrawn meanwhile" template={gone} />
