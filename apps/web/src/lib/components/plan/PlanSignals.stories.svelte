<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import PlanSignals from './PlanSignals.svelte';
  import type { SignalDto } from '$lib/api/types';

  const { Story } = defineMeta({
    title: 'Domain/Plan/PlanSignals',
    component: PlanSignals,
    parameters: {
      docs: {
        description: {
          component:
            "The member's training signals on the plan chat's landing. A block ending opens a block brief with the signal's note (Draft next block); a week rolling over opens a week brief (Generate week N); others keep their link. Each snoozes for a week.",
        },
      },
    },
  });

  const base = { programId: 'p1', clientId: 'cl-jonas' };
  const signals: SignalDto[] = [
    { ...base, id: 'low-adherence:p1', kind: 'adherence', severity: 'attention', title: 'Low adherence — check in', evidence: '2 of ~6 exercise sessions due so far.', altHref: '/clients/cl-jonas', altLabel: 'Review member' },
    { ...base, id: 'week-ending:p1', kind: 'week-ending', severity: 'info', title: 'Week 2 of 6 ends soon — draft week 3', evidence: '“Hypertrophy Block 2” rolls into week 3.', targetWeek: 3 },
  ];
  const ending: SignalDto[] = [
    { ...base, clientId: 'cl-maya', id: 'block-ending:p1', kind: 'block-ending', severity: 'attention', title: 'Accumulation block ends this week — deload, then intensification', evidence: 'Week 6 of 6 on “Strength Base A” is the planned deload.', prefillNote: 'Deload, then an intensification block.' },
  ];
  const noop = () => {};
</script>

<Story name="Mid-block" args={{ signals, ongo: noop, onsnooze: noop }} />
<Story name="Block ending" args={{ signals: ending, ongo: noop, onsnooze: noop }} />
<Story name="Snoozing" args={{ signals, snoozing: 'week-ending:p1', ongo: noop, onsnooze: noop }} />
<Story name="Snooze failed" args={{ signals, errors: { 'low-adherence:p1': 'the server did not answer' }, ongo: noop, onsnooze: noop }} />
