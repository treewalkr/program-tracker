<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import ModelMenu from './ModelMenu.svelte';
  import type { ProviderDto } from '$lib/api/types';

  const { Story } = defineMeta({
    title: 'Domain/Plan/ModelMenu',
    component: ModelMenu,
    parameters: {
      docs: {
        description: {
          component:
            'The plan chat’s model menu: a quiet text trigger, a tick-only model list, and “Thinking effort ›” opening the effort levels in the same menu. Same providers, models and defaults as Draft chat’s picker; an empty model or effort means the provider’s default.',
        },
      },
    },
  });

  const providers: ProviderDto[] = [
    { id: 'deepseek', label: 'DeepSeek', model: 'deepseek-flash', models: ['deepseek-flash', 'deepseek-v4-pro'], configured: true, effortLevels: ['none', 'low', 'high', 'max'], defaultEffort: 'max' },
    { id: 'mock', label: 'Mock (canned draft)', model: 'mock-draft-v1', models: ['mock-draft-v1'], configured: true },
  ];
</script>

<script lang="ts">
  let providerId = $state('deepseek');
  let model = $state('');
  let effort = $state('');
  let upProvider = $state('deepseek');
  let upModel = $state('deepseek-v4-pro');
  let upEffort = $state('high');
</script>

<Story name="Opens down" asChild>
  <div style="height: 360px;">
    <ModelMenu {providers} bind:providerId bind:model bind:effort />
    <p style="font-size: 13px; color: var(--muted);">{providerId} · {model || 'default model'} · {effort || 'default effort'}</p>
  </div>
</Story>

<Story name="Opens up (docked composer)" asChild>
  <div style="height: 360px; display: flex; align-items: flex-end;">
    <ModelMenu {providers} bind:providerId={upProvider} bind:model={upModel} bind:effort={upEffort} up />
  </div>
</Story>
