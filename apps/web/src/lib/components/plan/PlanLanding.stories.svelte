<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { landingChips, landingGreeting, landingStarters, type PlanLandingContext } from '@pt/shared';
  import PlanLanding from './PlanLanding.svelte';
  import Composer from '$lib/ui/Composer.svelte';

  const { Story } = defineMeta({
    title: 'Domain/Plan/PlanLanding',
    component: PlanLanding,
    parameters: {
      docs: {
        description: {
          component:
            'A member’s empty plan chat: a centred greeting, the composer, action chips that open example prompts, and three starters (a starter fills the composer; an example prompt sends). The chips follow where the member stands: no block yet, mid-block, or next block due.',
        },
      },
    },
  });

  const next: PlanLandingContext = { firstName: 'Maya', stage: 'next', programName: 'Strength Base A', week: 6, plannedWeeks: 6, sessionsPerWeek: 4 };
  const mid: PlanLandingContext = { firstName: 'Jonas', stage: 'mid', programName: 'Hypertrophy Block 2', week: 3, plannedWeeks: 6, sessionsPerWeek: 3 };
  const first: PlanLandingContext = { firstName: 'Ploy', stage: 'first', programName: null, week: null, plannedWeeks: null, sessionsPerWeek: 3 };
</script>

<script lang="ts">
  let text = $state('');
  let sent = $state('');
</script>

{#snippet land(c: PlanLandingContext)}
  <div style="height: 640px; display: flex; flex-direction: column;">
    <PlanLanding
      greeting={landingGreeting(c)}
      chips={landingChips(c)}
      starters={landingStarters(c)}
      firstName={c.firstName}
      onprompt={(p, intent) => (sent = `${intent}: ${p}`)}
      onstarter={(s) => (text = s)}
    >
      {#snippet composer()}
        <Composer bind:value={text} label={`Message about ${c.firstName}`} placeholder={`Ask about ${c.firstName}, or say what to plan`} raised onsend={() => (sent = text)} />
      {/snippet}
    </PlanLanding>
  </div>
  <p style="font-size: 13px; color: var(--muted);">Sent: {sent || '—'}</p>
{/snippet}

<Story name="Next block due" asChild>{@render land(next)}</Story>
<Story name="Mid-block" asChild>{@render land(mid)}</Story>
<Story name="No block yet" asChild>{@render land(first)}</Story>
