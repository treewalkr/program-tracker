<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import GeneratingState from './GeneratingState.svelte';

  const { Story } = defineMeta({
    title: 'UI/GeneratingState',
    component: GeneratingState,
    parameters: {
      docs: {
        description: {
          component:
            'Loading state during AI draft generation. Displays a spinner, provider meta, elapsed timer, and server survival reassurance.',
        },
      },
    },
  });
</script>

{#snippet template(args: Record<string, any>)}
  <div style="max-width: 560px;">
    <div class="panel" style="padding: 22px 18px;">
      <GeneratingState
        startedAt={args.startedAt ?? new Date(Date.now() - 3 * 60_000).toISOString()}
        providerLabel={args.providerLabel ?? 'DeepSeek'}
        model={args.model ?? 'deepseek-flash'}
        {...args}
      />
    </div>
  </div>
{/snippet}

<Story
  name="Default (3 min elapsed)"
  {template}
  args={{
    startedAt: new Date(Date.now() - 3 * 60_000).toISOString(),
    providerLabel: 'DeepSeek',
    model: 'deepseek-flash',
  }}
/>

<Story
  name="Plan chat wording (a week draft)"
  {template}
  args={{
    startedAt: new Date(Date.now() - 40_000).toISOString(),
    providerLabel: 'DeepSeek',
    model: 'deepseek-flash',
    title: 'Writing week 4…',
    note: 'You can leave this chat. The draft is written on the server and waits here for your review.',
  }}
/>
