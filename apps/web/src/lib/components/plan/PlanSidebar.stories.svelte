<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import PlanSidebar from './PlanSidebar.svelte';
  import { STORY_NOW, storyThreads } from './storyThreads';

  const { Story } = defineMeta({
    title: 'Domain/Plan/PlanSidebar',
    component: PlanSidebar,
    parameters: {
      docs: {
        description: {
          component:
            'The plan chat’s thread column: one row per member, “Needs a plan” first, then members on a live block. A dot marks writing (pulsing), draft and live. New chat clears the open member’s conversation after a confirm. Below 1280px the column is a drawer with a close button.',
        },
      },
    },
  });
</script>

<script lang="ts">
  let cleared = $state(0);
</script>

<Story name="Loaded" asChild>
  <div style="height: 640px; width: 264px;">
    <PlanSidebar threads={storyThreads} activeId="cl-maya" now={STORY_NOW} canClear onnew={() => cleared++} />
  </div>
  <p style="font-size: 13px; color: var(--muted);">Cleared: {cleared}</p>
</Story>

<Story name="Drawer (phone)" asChild>
  <div style="height: 640px; width: 300px;">
    <PlanSidebar threads={storyThreads} activeId="cl-ploy" now={STORY_NOW} onclose={() => {}} />
  </div>
</Story>

<Story name="Loading" asChild>
  <div style="height: 480px; width: 264px;"><PlanSidebar threads={null} /></div>
</Story>

<Story name="No members" asChild>
  <div style="height: 320px; width: 264px;"><PlanSidebar threads={[]} /></div>
</Story>

<Story name="Failed to load" asChild>
  <div style="height: 320px; width: 264px;"><PlanSidebar threads={null} error="Couldn't load the members. Reload to try again." /></div>
</Story>
