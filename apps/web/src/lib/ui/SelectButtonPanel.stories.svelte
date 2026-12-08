<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import SelectButtonPanel from './SelectButtonPanel.svelte';

  const { Story } = defineMeta({
    title: 'UI/Select/02 Button panel',
    component: SelectButtonPanel,
    parameters: {
      docs: {
        description: {
          component:
            'A button with a muted key and the value. Opens a titled panel whose footer says what choosing does. Use for page-level scope: client, program version, week switcher.',
        },
      },
    },
  });

  const weeks = [
    { value: '2', label: 'Week 2 · +volume', hint: 'done' },
    { value: '3', label: 'Week 3 · +intensity', hint: 'this week' },
    { value: '4', label: 'Week 4 · deload', hint: 'next' },
  ];
  const clients = [
    { value: 'mali', label: 'Mali P.', avatar: 'MP' },
    { value: 'nat', label: 'Nat K.', avatar: 'NK' },
    { value: 'arm', label: 'Arm T.', avatar: 'AT' },
  ];
</script>

<script lang="ts">
  let week = $state<string | undefined>('3');
  let client = $state<string | undefined>('mali');
  let open = $state(true);
</script>

<Story name="Week switcher" asChild>
  <div style="min-height: 240px">
    <SelectButtonPanel label="Week" title="Switch week" note="v2 · active" footer="Only changes the view. Nothing is edited." options={weeks} bind:value={week} bind:open />
  </div>
</Story>

<Story name="Client with avatar" asChild>
  <div style="min-height: 220px">
    <SelectButtonPanel label="Client" title="Switch client" options={clients} bind:value={client} />
  </div>
</Story>

<Story name="A count in place of the value (Programs 3)" asChild>
  <div style="min-height: 280px">
    <SelectButtonPanel
      label="Programs"
      display="3"
      mono
      title="Maya's programs"
      footer="Opens in the program panel beside the chat."
      options={[
        { value: 'p3', label: 'Strength Base B', description: 'no start date yet', group: 'Draft' },
        { value: 'p2', label: 'Strength Base A', description: 'Mon 3 Nov – Sun 14 Dec · 6 weeks', group: 'Live' },
        { value: 'p1', label: 'Foundations', description: 'Mon 22 Sep – Sun 2 Nov · 6 weeks', group: 'Archived' },
      ]}
    />
  </div>
</Story>

<Story name="Compact (a phone header)" asChild>
  <div style="min-height: 60px">
    <SelectButtonPanel label="Programs" display="3" mono compact title="Maya's programs" options={[{ value: 'p1', label: 'Foundations' }]} />
  </div>
</Story>
<!-- The plan chat's phone header: the layers icon alone, a 40px square; "Programs, 3" is read out. -->
<Story name="Compact, icon only" asChild>
  <div style="min-height: 60px">
    <SelectButtonPanel label="Programs" display="3" compact icon="layers" title="Maya's programs" options={[{ value: 'p1', label: 'Foundations' }]} />
  </div>
</Story>
<!-- The sidebar's team switcher: `block` fills its column (a long name ellipses), `fixed` puts the
     panel at the button in the viewport so a narrow, scrolling sidebar never clips it. -->
<Story name="Full width, fixed panel (the sidebar's team switcher)" asChild>
  <div style="min-height: 200px; width: 220px; overflow: hidden; border-right: 1px solid var(--line-soft); padding: 8px">
    <SelectButtonPanel
      label="Team"
      title="Switch team"
      footer="Opens that account's home page. Members, programs and libraries are the account's own."
      block
      fixed
      options={[
        { value: 'own', label: 'Your account' },
        { value: 'kai', label: "Kai's Strength & Conditioning Studio", hint: 'coach' },
      ]}
      value="kai"
    />
  </div>
</Story>
