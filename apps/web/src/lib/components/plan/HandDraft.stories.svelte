<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import HandDraft from './HandDraft.svelte';

  const { Story } = defineMeta({
    title: 'Domain/Plan/HandDraft',
    component: HandDraft,
    parameters: {
      layout: 'fullscreen',
      docs: {
        description: {
          component:
            "A block built by hand beside the plan chat (`?hand=blank|paste`), on the demo data: the name (renamed in place) and Not saved; the scheme, sessions a week as − / + and the days; the Plan tab (periodization, scheme, phases, length, Same or A/B weeks, description) and the week's sessions in the program panel's cards. The foot names what still blocks a save by its weeks (\"Weeks 1–6 · Session 2 needs a main exercise\"), then Discard, Save & fill with AI and Save as draft. It stays on this device until it's saved. Paste notes opens the notes import first; Use this fills the draft. Below 921px it opens as a full-screen sheet.",
        },
      },
    },
  });
</script>

<script lang="ts">
  import { api } from '$lib/api';
  import { GoalList } from '$lib/goalList.svelte';

  const goals = new GoalList(api);
</script>

<!-- A blank start for Maya: her sessions a week on her training days, the trainer's first scheme. -->
<Story name="Blank" asChild>
  <div style="height: 860px; display: grid; grid-template-columns: minmax(0, 1fr) min(640px, 100%);">
    <div></div>
    <HandDraft {goals} clientId="cl-maya" member="Maya" first={false} start="blank" onclose={() => {}} onsaved={() => {}} />
  </div>
</Story>

<!-- Paste notes: paste or load the sample, read it, check it, then Use this. -->
<Story name="Paste notes" asChild>
  <div style="height: 860px; display: grid; grid-template-columns: minmax(0, 1fr) min(640px, 100%);">
    <div></div>
    <HandDraft {goals} clientId="cl-maya" member="Maya" first={false} start="paste" onclose={() => {}} onsaved={() => {}} />
  </div>
</Story>
