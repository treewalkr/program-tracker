<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import InputCell from './InputCell.svelte';
  import SelectCell from './SelectCell.svelte';
  import SelectStepper from './SelectStepper.svelte';

  const { Story } = defineMeta({
    title: 'UI/Input/04 Framed cell',
    component: InputCell,
    parameters: {
      docs: {
        description: {
          component:
            'Edit text or a figure inside a dense table, a week row or a session header. Always framed, so the value reads as editable before any hover: Canvas White fill, 1px hairline border, 4px radius, 28px tall. Hover deepens the border; focus is the field focus (blue border and the 3px halo); `invalid` takes a red border for a value that cannot be saved; `readonly` or `disabled` drops the frame. Text cells fill their column in 13px UI type (`width` in `ch` to size one). `figure` is 12px/500 mono, tabular and centred in a 46px cell, and a tap selects the figure so typing replaces it; with `step` (and `min`/`max`) ↑/↓ step it, Shift ×10. `signed` gives a keyboard with a minus key and `numeric` the digits-only keypad (bpm, reps). `maxlength` caps the text. Enter (Done on a phone keyboard) commits, Esc reverts to the value it had on focus; `oncommit` fires only when the value changed. On a touch screen or a narrow window it reads app.css `--field-font`/`--field-h`: 16px type (no iOS focus zoom), 40px tall, 56px figures. Shares a row with Select 04 (`SelectCell`) and the Select 05 count stepper.',
        },
      },
    },
  });

  const roles = [
    { value: 'main', label: 'Main' },
    { value: 'secondary', label: 'Secondary' },
    { value: 'accessory', label: 'Accessory' },
  ];
  const counts = Array.from({ length: 20 }, (_, i) => i + 1);
  const types = [
    { value: 'exercises', label: 'Exercises' },
    { value: 'cardio', label: 'Cardio' },
  ];
  const th = 'text-align: left; padding: 6px 8px; font: 500 11px var(--font-ui); color: var(--muted); background: var(--well); border-bottom: 1px solid var(--line)';
  const td = 'padding: 4px 8px; border-bottom: 1px solid var(--line-soft); vertical-align: middle';
</script>

<script lang="ts">
  let note = $state('Pause 2 s at the bottom');
  let load = $state('102.5');
  let blank = $state('');
  let committed = $state('');
  let rest = $state('90');
  let tempo = $state('3-1-1-0');
  let rpe = $state('8.x');
  let session = $state('Lower — squat');
  let kind = $state<string | undefined>('exercises');
  let rows = $state([
    { name: 'Back squat', role: 'main' as string | undefined, sets: 3, reps: '5', load: '102.5', note: 'Pause 2 s at the bottom' },
    { name: 'Romanian deadlift', role: 'secondary' as string | undefined, sets: 3, reps: '8', load: '80', note: '' },
    { name: 'Leg curl', role: 'accessory' as string | undefined, sets: 2, reps: '10–12', load: '35', note: 'Slow eccentric' },
  ]);
</script>

<Story name="Text cell" asChild>
  <div style="max-width: 280px">
    <InputCell label="Notes for Back squat" bind:value={note} oncommit={(v) => (committed = v)} />
    <p style="margin: 8px 0 0; font-size: 12px; color: var(--muted)">Last commit: {committed || 'none yet'}</p>
  </div>
</Story>

<Story name="Figure cell" asChild>
  <InputCell label="Load for Back squat, kg" bind:value={load} figure />
</Story>

<Story name="Stepped figure" asChild>
  <InputCell label="Rest seconds" bind:value={rest} figure step={15} min={0} max={600} />
</Story>

<Story name="Signed figure" asChild>
  <InputCell label="Target change, percent" value="-5" figure signed step={1} min={-100} max={200} placeholder="±%" />
</Story>

<Story name="Whole-number figure" asChild>
  <InputCell label="Zone 2 min bpm" value="128" figure numeric placeholder="min" />
</Story>

<Story name="Capped length" asChild>
  <InputCell label="Tempo" bind:value={tempo} width={8} maxlength={7} placeholder="3-1-1-0" />
</Story>

<Story name="Invalid" asChild>
  <InputCell label="RPE" bind:value={rpe} figure invalid />
</Story>

<Story name="Empty" asChild>
  <div style="max-width: 280px"><InputCell label="Notes for Leg curl" bind:value={blank} placeholder="Add note" /></div>
</Story>

<Story name="Read-only and disabled" asChild>
  <div style="display: flex; gap: 12px; align-items: center">
    <InputCell label="Load, read-only" value="102.5" figure readonly />
    <InputCell label="Load, disabled" value="80" figure disabled />
    <span style="font-size: 12px; color: var(--muted)">No frame: the value is shown, not edited.</span>
  </div>
</Story>

<Story name="Session header" asChild>
  <div style="display: flex; gap: 8px; align-items: center; max-width: 480px; padding: 8px 12px; background: var(--well); border: 1px solid var(--line); border-radius: 6px">
    <span style="font: 500 11px var(--font-mono); color: var(--muted); white-space: nowrap">SESSION 1</span>
    <InputCell label="Session 1 name" bind:value={session} placeholder="Add a name" />
    <SelectCell label="Session 1 type" options={types} bind:value={kind} />
  </div>
</Story>

<Story name="In a table row" asChild>
  <table style="width: 100%; max-width: 760px; border-collapse: collapse; font-size: 14px">
    <thead>
      <tr>
        <th style={th}>Exercise</th>
        <th style={th}>Role</th>
        <th style="{th}; text-align: center">Sets</th>
        <th style="{th}; text-align: center">Reps</th>
        <th style="{th}; text-align: center">kg</th>
        <th style={th}>Note</th>
      </tr>
    </thead>
    <tbody>
      {#each rows as r (r.name)}
        <tr>
          <td style="{td}; white-space: nowrap">{r.name}</td>
          <td style={td}><SelectCell label="Role for {r.name}" options={roles} bind:value={r.role} /></td>
          <td style="{td}; text-align: center"><SelectStepper layout="count" label="Sets for {r.name}" values={counts} columns={5} bind:value={r.sets} /></td>
          <td style="{td}; text-align: center"><InputCell label="Reps for {r.name}" bind:value={r.reps} figure /></td>
          <td style="{td}; text-align: center"><InputCell label="Load for {r.name}, kg" bind:value={r.load} figure /></td>
          <td style="{td}; width: 100%"><InputCell label="Note for {r.name}" bind:value={r.note} placeholder="Add note" /></td>
        </tr>
      {/each}
    </tbody>
  </table>
</Story>
