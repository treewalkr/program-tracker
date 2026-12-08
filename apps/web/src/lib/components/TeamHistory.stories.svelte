<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import TeamHistory from './TeamHistory.svelte';

  const { Story } = defineMeta({
    title: 'Domain/Teams/TeamHistory',
    component: TeamHistory,
    parameters: {
      docs: {
        description: {
          component:
            "A team's history, newest first: what changed, who changed it, how long ago. Nothing while it loads or is empty; one line when it couldn't load. Shared by Platform → Trainers › Team and Settings → Team.",
        },
      },
    },
  });
</script>

<script lang="ts">
  import type { TeamEvent } from '$lib/api/admin';

  const at = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const ev = (id: string, action: TeamEvent['action'], days: number, extra: Partial<TeamEvent> = {}): TeamEvent => ({
    id,
    action,
    memberId: null,
    memberEmail: null,
    memberName: null,
    from: null,
    to: null,
    actorName: 'Kai Tan',
    at: at(days),
    ...extra,
  });
  const events: TeamEvent[] = [
    ev('e5', 'member_left', 0.1, { memberName: 'Jo Ito', memberEmail: 'jo@demo.test', from: 'coach', actorName: 'Jo Ito' }),
    ev('e4', 'invite_accepted', 1, { memberName: 'Ana Lim', memberEmail: 'ana@demo.test', to: 'assistant', actorName: 'Ana Lim' }),
    ev('e3', 'member_invited', 2, { memberEmail: 'sam@demo.test', to: 'coach' }),
    ev('e2', 'role_changed', 5, { memberName: 'Mia Wong', memberEmail: 'mia@demo.test', from: 'coach', to: 'assistant' }),
    ev('e1', 'team_created', 40, { to: "Kai's Studio", actorName: 'Platform admin' }),
  ];
</script>

{#snippet full()}
  <div style="max-width: 640px;"><TeamHistory {events} label="History of Kai's Studio" /></div>
{/snippet}
{#snippet failed()}
  <div style="max-width: 640px;"><TeamHistory events={null} error="the API didn't answer" label="History of Kai's Studio" /></div>
{/snippet}

<Story name="A team's changes" template={full} />
<Story name="Couldn't load" template={failed} />
