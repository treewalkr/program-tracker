<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import ProgramPanel from './ProgramPanel.svelte';

  const { Story } = defineMeta({
    title: 'Domain/Plan/ProgramPanel',
    component: ProgramPanel,
    parameters: {
      layout: 'fullscreen',
      docs: {
        description: {
          component:
            "A saved program beside the plan chat (`?program=<id>`), on the demo data: the name and status, Undo, Edit / Done and close; the sub-line with Change for a live program's start date; week tabs with their dates, the member's \"now\" and a logged count; the week's tools in Edit (Edits apply to, Copy this week to…, Deload this week, Auto-place), the sessions in framed cells, what was logged under each exercise, the save dock and the foot. Below 921px it opens as a full-screen sheet.",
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

<!-- Nok's live 8-week block: W1 logged, W2 is now. Edit, change something, then Undo or Discard. -->
<Story name="Live program" asChild>
  <div style="height: 860px; display: grid; grid-template-columns: minmax(0, 1fr) min(640px, 100%);">
    <div></div>
    <ProgramPanel {goals} clientId="cl-nok" programId="pg-nok-a" member="Nok" onclose={() => {}} />
  </div>
</Story>

<!-- Priya's program, built but not active yet: Activate in the foot. -->
<Story name="Not active yet" asChild>
  <div style="height: 860px; display: grid; grid-template-columns: minmax(0, 1fr) min(640px, 100%);">
    <div></div>
    <ProgramPanel {goals} clientId="cl-priya" programId="pg-priya-a" member="Priya" onclose={() => {}} />
  </div>
</Story>
