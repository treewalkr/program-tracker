<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import Composer from './Composer.svelte';
  import Icon from './Icon.svelte';
  import Button from './Button.svelte';

  const { Story } = defineMeta({
    title: 'UI/Composer',
    component: Composer,
    parameters: {
      docs: {
        description: {
          component:
            'Chat composer (the plan chat): a framed box, message on top, tools row under it, round ink Send. Return adds a line; ⌘/Ctrl+Return or Send sends. Grows with the text up to `maxHeight`. 16px type and a 40px Send on phones and touch screens.',
        },
      },
    },
  });
</script>

<script lang="ts">
  let text = $state('');
  let sent = $state<string[]>([]);
</script>

<Story name="Empty" asChild>
  <div style="max-width: 680px;">
    <Composer placeholder="Ask about Ada, or say what to plan" onsend={() => {}} />
  </div>
</Story>

<Story name="Raised, on a landing" asChild>
  <div style="max-width: 680px;">
    <Composer raised placeholder="Ask about Ada, or say what to plan" onsend={() => {}} />
  </div>
</Story>

<Story name="With tools and sending" asChild>
  <div style="max-width: 680px; display: grid; gap: 10px;">
    <Composer
      bind:value={text}
      placeholder="Type, then ⌘ Return"
      onsend={(t) => {
        sent = [...sent, t];
        text = '';
      }}
    >
      {#snippet attach()}
        <Button small variant="ghost" aria-label="Attach">{#snippet icon()}<Icon name="plus" />{/snippet}</Button>
      {/snippet}
      {#snippet tools()}
        <span style="font-size: 13px; color: var(--muted); padding: 0 8px;">deepseek-flash · High</span>
      {/snippet}
    </Composer>
    {#each sent as s, i (i)}<p style="margin: 0; font-size: 13px;">Sent: {s}</p>{/each}
  </div>
</Story>

<Story name="Busy (reply on its way)" asChild>
  <div style="max-width: 680px;">
    <Composer value="Which sessions did Ada miss?" busy onsend={() => {}} />
  </div>
</Story>

<Story name="Long text grows, then scrolls" asChild>
  <div style="max-width: 420px;">
    <Composer
      value={'Week 1: squat 3×5 @ RPE 7, bench 3×8, row 3×10.\nWeek 2: add a set to squat.\nWeek 3: heavy singles.\nWeek 4: deload, half the sets.\nKeep the Friday session short, she has to leave by 7.\nNo overhead pressing (shoulder).\nAdd a 20 minute zone 2 ride after the Wednesday session.'}
      maxHeight={160}
      onsend={() => {}}
    />
  </div>
</Story>
