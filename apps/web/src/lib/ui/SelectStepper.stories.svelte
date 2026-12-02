<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import SelectStepper from './SelectStepper.svelte';

  const { Story } = defineMeta({
    title: 'UI/Select/05 Figure stepper',
    component: SelectStepper,
    parameters: {
      docs: {
        description: {
          component:
            'Mono tabular value with a unit, stacked step buttons, and a number grid on open. For numbers picked repeatedly: reps, kg, RPE, rest. Closed, ↑/↓ step the value; open, arrows move through the grid. A null value shows the placeholder until it is picked (a required session RPE is never prefilled), and the first step lands on `start`. `layout="count"` is the small − figure + stepper for a count in a row (sets, rounds): 28px, a hairline frame, a white figure between well-gray step buttons that grow to full 40×40px squares on touch (the hairline frame is drawn over them, never inside); the figure still opens the grid.',
        },
      },
    },
  });

  const rpeValues = [5, 6, 7, 7.5, 8, 8.5, 9, 9.5, 10];
  const rpeScale = (v: number) => (v < 7 ? 'low' : v < 9 ? 'mid' : 'high');
  const rir = (v: number) => (v >= 10 ? 'no reps in reserve' : v >= 9 ? 'about 1 rep in reserve' : v >= 8 ? 'about 1–2 reps in reserve' : 'plenty left in the tank');
  const rests = [30, 45, 60, 90, 120, 150, 180, 240, 300];
</script>

<script lang="ts">
  let rpe = $state(8.5);
  let rest = $state(120);
  let sessionRpe = $state<number | null>(null);
  let open = $state(true);
  let sets = $state(3);
  let rounds = $state(1);
  const counts = Array.from({ length: 20 }, (_, i) => i + 1);
</script>

<Story name="RPE (open)" asChild>
  <div style="min-height: 190px"><SelectStepper label="RPE" unit="RPE" values={rpeValues} scale={rpeScale} describe={rir} bind:value={rpe} bind:open /></div>
</Story>

<Story name="Rest seconds" asChild>
  <div style="min-height: 190px"><SelectStepper label="Rest" unit="s rest" values={rests} columns={3} bind:value={rest} /></div>
</Story>

<Story name="Not given yet" asChild>
  <div style="min-height: 190px"><SelectStepper label="Session RPE" unit="RPE" values={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]} columns={5} start={5} bind:value={sessionRpe} /></div>
</Story>

<Story name="Full width (portal)" asChild>
  <div style="width: 358px; min-height: 260px"><SelectStepper label="Session RPE" unit="RPE" values={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]} columns={5} start={5} block bind:value={sessionRpe} /></div>
</Story>

<Story name="Count: sets in a row" asChild>
  <div style="min-height: 190px; display: flex; gap: 8px; align-items: center; font-size: 12px; color: var(--muted)">
    <SelectStepper layout="count" label="Number of sets" values={counts} columns={5} bind:value={sets} />
    <span>sets</span>
  </div>
</Story>

<Story name="Count: at its limit" asChild>
  <div style="min-height: 190px; display: flex; gap: 8px; align-items: center; font-size: 12px; color: var(--muted)">
    <SelectStepper layout="count" label="Rounds for superset A" values={counts} columns={5} bind:value={rounds} />
    <span>rounds (− is off at 1)</span>
  </div>
</Story>
