<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import SuggestChips, { type SuggestChip } from './SuggestChips.svelte';

  const { Story } = defineMeta({
    title: 'UI/SuggestChips',
    component: SuggestChips,
    parameters: {
      docs: {
        description: {
          component:
            'Action chips under a chat landing’s composer. A chip with example prompts opens them in a panel (one at a time, the chip shown pressed); a chip without prompts is the action itself, and a chip with `href` is a link. Under a chat reply the row starts at the left as follow-ups, with the main next step filled in ink (`go`). 40px chips on phones and touch screens.',
        },
      },
    },
  });

  const chips: SuggestChip[] = [
    {
      key: 'plan',
      label: 'Plan next block',
      icon: 'sparkle',
      items: [
        { title: "Plan Ada's next block", sub: '3 sessions a week · from the logged block', pill: 'Suggested' },
        { title: 'Compare periodization schemes', sub: 'Every scheme you can start from, best fit for Ada first' },
        { title: 'Start from a blank draft', sub: 'Empty weeks, 3 sessions a week' },
      ],
    },
    { key: 'reuse', label: 'Reuse a block', icon: 'swap', items: [{ title: 'Copy Accumulation and move the loads up', sub: 'Same sessions · working weights up a step' }] },
    { key: 'paste', label: 'Paste notes', icon: 'file' },
    { key: 'ask', label: 'Ask about Ada', icon: 'comment', items: [{ title: "How has Ada's squat moved this block?" }, { title: 'Which sessions did Ada miss?' }] },
  ];

  const follow: SuggestChip[] = [
    { key: 'f0', label: 'Make week 5 lighter' },
    { key: 'f1', label: 'Why 4×2 in week 4?' },
    { key: 'review', label: 'Review & approve', icon: 'check', href: '#review', go: true },
  ];
</script>

<script lang="ts">
  let picked = $state('');
  let open = $state<string | null>('plan');
</script>

<Story name="Closed" asChild>
  <div style="max-width: 680px;">
    <SuggestChips {chips} onpick={(c, i) => (picked = i === null ? c.label : c.items![i].title)} />
    <p style="font-size: 13px; color: var(--muted);">Picked: {picked || '—'}</p>
  </div>
</Story>

<Story name="One chip open" asChild>
  <div style="max-width: 680px;">
    <SuggestChips {chips} bind:open onpick={(c, i) => (picked = i === null ? c.label : c.items![i].title)} />
  </div>
</Story>

<Story name="Narrow (phone)" asChild>
  <div style="max-width: 320px;">
    <SuggestChips {chips} open="ask" onpick={() => {}} />
  </div>
</Story>

<!-- Under the AI's draft message: follow-ups from the left, then the review link. -->
<Story name="Follow-ups under a draft" asChild>
  <div style="max-width: 560px;">
    <SuggestChips chips={follow} align="start" label="Next steps" onpick={(c) => (picked = c.label)} />
    <p style="font-size: 13px; color: var(--muted);">Picked: {picked || '—'}</p>
  </div>
</Story>
