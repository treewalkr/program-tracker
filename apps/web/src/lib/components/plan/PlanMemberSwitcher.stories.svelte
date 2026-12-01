<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import PlanMemberSwitcher from './PlanMemberSwitcher.svelte';
  import { STORY_NOW, storyThreads } from './storyThreads';

  const { Story } = defineMeta({
    title: 'Domain/Plan/PlanMemberSwitcher',
    component: PlanMemberSwitcher,
    parameters: {
      docs: {
        description: {
          component:
            'The chat header’s member switcher: the open member and where their block stands (the context hides on phones). Opens a “Plan for” list of every member, a tick on the open one; each row links to that member’s chat.',
        },
      },
    },
  });
</script>

<Story name="Member open" asChild>
  <div style="height: 420px;"><PlanMemberSwitcher threads={storyThreads} activeId="cl-jonas" now={STORY_NOW} /></div>
</Story>

<Story name="No member yet" asChild>
  <div style="height: 420px;"><PlanMemberSwitcher threads={storyThreads} activeId={null} now={STORY_NOW} /></div>
</Story>
