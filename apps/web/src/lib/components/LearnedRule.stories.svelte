<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import LearnedRule from './LearnedRule.svelte';
  import type { CoachingRuleDto } from '$lib/api/types';

  const { Story } = defineMeta({
    title: 'Domain/Rules/LearnedRule',
    component: LearnedRule,
    parameters: {
      docs: {
        description: {
          component:
            'A rule the AI proposed from a note or a chat change. It does nothing until the trainer keeps it for this member or all members; Edit wording changes it first, Dismiss drops it. Kept, it opens the member’s active rules (Coaching rules · N) when the page passes them, else links to Coaching rules.',
        },
      },
    },
  });

  const base: CoachingRuleDto = {
    id: 'r1',
    clientId: 'cl-maya',
    clientName: 'Maya Chen',
    text: 'Swap the back squat for a front squat in every week.',
    category: 'style',
    status: 'proposed',
    source: 'chat',
    appliedCount: 0,
    violatedCount: 0,
    createdAt: '2026-12-02T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
  };
  const kept = { ...base, status: 'active' as const };
  const activeRules = { all: [], member: [kept], count: 1, left: 0 };
</script>

<Story name="Waiting" args={{ rule: base, clientId: 'cl-maya', clientName: 'Maya' }} />
<Story name="Kept, with the member's rules" args={{ rule: kept, clientId: 'cl-maya', clientName: 'Maya', activeRules }} />
<Story name="Kept for all members" args={{ rule: { ...kept, clientId: null }, clientId: 'cl-maya', clientName: 'Maya' }} />
<Story name="Dismissed" args={{ rule: { ...base, status: 'retired' }, clientId: 'cl-maya', clientName: 'Maya' }} />
