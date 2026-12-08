<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import TrainerTeam from './TrainerTeam.svelte';

  const { Story } = defineMeta({
    title: 'Domain/Admin/TrainerTeam',
    component: TrainerTeam,
    parameters: {
      docs: {
        description: {
          component:
            "A row's team on Platform → Trainers (admins with trainers.manage, teams flag on): make the account a team, rename or dissolve it, add a trainer or someone new by email (optionally team-only), change a member's role, remove. Members are coaches until role limits ship — picking Assistant is refused. Runs on the demo's in-memory accounts.",
        },
      },
    },
  });
</script>

<script lang="ts">
  import { mockAdminApi, resetMockTrainers } from '$lib/api/mock/admin';
  import type { TrainerAccount } from '$lib/api/admin';

  resetMockTrainers();
  let list = $state<TrainerAccount[]>([]);
  mockAdminApi.trainers().then((rows) => (list = rows));
  let said = $state('');
</script>

{#snippet panel(id: string)}
  {@const team = list.find((t) => t.id === id)}
  {#if team}
    <div style="max-width: 640px;">
      <TrainerTeam {team} trainers={list} calls={mockAdminApi} onlist={(rows) => (list = rows)} onsay={(t) => (said = t)} />
      <p style="font-size: 12px; color: var(--muted);" aria-live="polite">{said}</p>
    </div>
  {/if}
{/snippet}
{#snippet kai()}{@render panel('mock-t-kai')}{/snippet}
{#snippet mo()}{@render panel('mock-t-mo')}{/snippet}

<Story name="A team with members" template={kai} />
<Story name="Solo account: make a team" template={mo} />
