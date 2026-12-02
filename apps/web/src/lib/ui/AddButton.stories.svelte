<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import AddButton from './AddButton.svelte';

  const { Story } = defineMeta({
    title: 'UI/AddButton',
    component: AddButton,
    parameters: {
      docs: {
        description: {
          component:
            'A dashed + button that adds something in place (a session to a week). Blue label on a dashed hairline, 40px tall, 44px on touch screens. `wide` fills its cell, for two side by side. Disabled when the limit is reached; say why beside it.',
        },
      },
    },
  });
</script>

<Story name="Two in a row (wide)" asChild>
  <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; max-width: 480px;">
    <AddButton wide onclick={() => {}}>Exercise session</AddButton>
    <AddButton wide onclick={() => {}}>Cardio session</AddButton>
  </div>
</Story>

<Story name="Inline" asChild>
  <div style="display: flex; flex-wrap: wrap; gap: 8px;">
    <AddButton onclick={() => {}}>Exercise session</AddButton>
    <AddButton onclick={() => {}}>Cardio session</AddButton>
  </div>
</Story>

<Story name="At the limit (disabled)" asChild>
  <div style="display: grid; gap: 6px; max-width: 480px;">
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
      <AddButton wide disabled onclick={() => {}}>Exercise session</AddButton>
      <AddButton wide disabled onclick={() => {}}>Cardio session</AddButton>
    </div>
    <p style="margin: 0; font-size: 12px; color: var(--muted);">14 sessions is the weekly limit.</p>
  </div>
</Story>
