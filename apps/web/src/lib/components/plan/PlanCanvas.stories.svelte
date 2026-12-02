<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import PlanCanvas from './PlanCanvas.svelte';
  import DraftEditStory from '../stories/DraftEditStory.svelte';

  const { Story } = defineMeta({
    title: 'Domain/Plan/PlanCanvas',
    component: PlanCanvas,
    parameters: {
      docs: {
        description: {
          component:
            "The draft beside the plan chat: the draft pane without its frame, named after the draft, with the version picker, the week tabs, hand edits (⋯ per row, Select) and Undo in its head, and a close button. Its foot says how ready the draft is, with Review & approve (which brings up the review card in the chat; the canvas stays on the weeks); once decided it says where the draft stands. Below 921px it opens as a full-screen sheet; Escape closes it there.",
        },
      },
    },
  });
</script>

<!-- Edits apply in memory: move a row, then Undo from the head or the toast. -->
<Story name="Editable" asChild>
  <DraftEditStory canvas checks={1} />
</Story>
<Story name="Approved, not live" asChild>
  <DraftEditStory canvas decision={{ status: 'approved', programHref: '/programs/p-story' }} />
</Story>
<Story name="Live" asChild>
  <DraftEditStory canvas decision={{ status: 'live', programHref: '/programs/p-story' }} />
</Story>
<Story name="Applied (a week draft)" asChild>
  <DraftEditStory canvas decision={{ status: 'applied', programHref: '/programs/p-story', written: 'Week 3 written into “Hypertrophy Block 2”' }} />
</Story>
<Story name="Building" asChild>
  <DraftEditStory canvas building />
</Story>
<Story name="Selecting" asChild>
  <DraftEditStory canvas selected={['1:5', '1:7']} />
</Story>
