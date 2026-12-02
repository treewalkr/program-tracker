<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import LinkButton from './LinkButton.svelte';

  const { Story } = defineMeta({
    title: 'UI/LinkButton',
    component: LinkButton,
    parameters: {
      docs: {
        description: {
          component:
            'A button that reads as a link, for a quiet step inside a line or a row ("Go to week 3", "1 check to look at"). 40px tall on a touch screen.',
        },
      },
    },
  });
</script>

<Story name="Default">Go to week 3</Story>
<Story name="In a line">
  <p style="font-size: 12px; color: var(--muted)">All 6 weeks ready · <LinkButton>1 check to look at</LinkButton></p>
</Story>
<Story name="Disabled" args={{ disabled: true }}>1 check to look at</Story>
