<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import WorkspaceSwitcher from './WorkspaceSwitcher.svelte';

  const workspaces = [
    { id: 'me', name: 'Mia Wong', own: true, role: 'owner' as const },
    { id: 'kai', name: "Kai's Studio", own: false, role: 'coach' as const },
    { id: 'bo', name: "Bo's Gym", own: false, role: 'coach' as const },
  ];

  const { Story } = defineMeta({
    title: 'Domain/WorkspaceSwitcher',
    component: WorkspaceSwitcher,
    tags: ['autodocs'],
    args: { workspaces, current: workspaces[1], onswitch: () => {} },
    parameters: {
      docs: {
        description: {
          component:
            "The sidebar's team switcher, on Select 02 (Button panel): page-level scope for the whole app. Shown only with two or more places to work; the panel hangs off the screen because the sidebar clips.",
        },
      },
    },
  });
</script>

<!-- The frame mimics the sidebar's 220px column. -->
<Story name="In a team">
  {#snippet template(args)}
    <div style="width: 220px; min-height: 260px; padding: 8px; background: var(--well)">
      <WorkspaceSwitcher {...args} />
    </div>
  {/snippet}
</Story>

<Story name="Open" args={{ open: true }}>
  {#snippet template(args)}
    <div style="width: 220px; min-height: 260px; padding: 8px; background: var(--well)">
      <WorkspaceSwitcher {...args} />
    </div>
  {/snippet}
</Story>

<Story name="Your own account" args={{ current: workspaces[0] }}>
  {#snippet template(args)}
    <div style="width: 220px; min-height: 260px; padding: 8px; background: var(--well)">
      <WorkspaceSwitcher {...args} />
    </div>
  {/snippet}
</Story>

<Story name="Icon rail (compact)" args={{ compact: true }}>
  {#snippet template(args)}
    <div style="width: 40px; min-height: 260px; padding: 8px; background: var(--well)">
      <WorkspaceSwitcher {...args} />
    </div>
  {/snippet}
</Story>
