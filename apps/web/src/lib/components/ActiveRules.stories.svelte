<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import ActiveRules from './ActiveRules.svelte';
  import type { CoachingRuleDto } from '$lib/api/types';

  const { Story } = defineMeta({
    title: 'Domain/Rules/ActiveRules',
    component: ActiveRules,
    parameters: {
      docs: {
        description: {
          component:
            "The coaching rules every draft for a member gets, read-only, in the prompt's order: the member's own first, then all members', with kind, use count and origin. Shown under Read rules on a brief and in a kept learned rule's card; managing stays on Coaching rules.",
        },
      },
    },
  });

  const rule = (id: string, text: string, over: Partial<CoachingRuleDto> = {}): CoachingRuleDto => ({
    id,
    clientId: null,
    clientName: null,
    text,
    category: 'style',
    status: 'active',
    source: 'manual',
    appliedCount: 3,
    violatedCount: 0,
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
    ...over,
  });
  const all = [rule('a1', 'Main lift first in every session', { source: 'note' })];
  const member = [
    rule('m1', 'Keep working sets at RPE 7–8 until week 4', { clientId: 'cl-maya', category: 'load_off', violatedCount: 2, appliedCount: 6 }),
    rule('m2', 'Swap the back squat for a front squat in every week.', { clientId: 'cl-maya', source: 'chat', appliedCount: 0 }),
  ];
</script>

<Story name="Grouped" args={{ all, member, name: 'Maya' }} />
<Story name="None yet" args={{ all: [], member: [], name: 'Maya' }} />
