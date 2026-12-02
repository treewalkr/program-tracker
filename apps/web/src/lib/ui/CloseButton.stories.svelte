<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import CloseButton from './CloseButton.svelte';

  const { Story } = defineMeta({
    title: 'UI/CloseButton',
    component: CloseButton,
    parameters: {
      docs: {
        description: {
          component:
            'An × icon button. Default: a canvas or panel close (32px; 40px on touch screens and under 981px, where the canvas is a sheet). `small`: a notice’s dismiss (24px; 40px on touch). Quiet until hovered; always give it a `label`.',
        },
      },
    },
  });
</script>

<Story name="Canvas close" asChild>
  <div style="display: flex; align-items: center; gap: 8px; max-width: 480px; padding: 8px 12px 8px 18px; border: 1px solid var(--line); border-radius: 6px;">
    <b style="font: 600 15px var(--font-ui);">Ploy's first block</b>
    <span style="flex: 1;"></span>
    <CloseButton label="Close draft" onclick={() => {}} />
  </div>
</Story>

<Story name="Notice dismiss (small)" asChild>
  <p style="display: flex; align-items: center; gap: 10px; max-width: 480px; margin: 0; padding: 8px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--well); font-size: 12px;">
    <span style="flex: 1;">Week B now has the same sessions as Week A.</span>
    <CloseButton small label="Dismiss" onclick={() => {}} />
  </p>
</Story>
