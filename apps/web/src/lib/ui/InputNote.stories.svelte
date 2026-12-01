<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import InputNote from './InputNote.svelte';

  const { Story } = defineMeta({
    title: 'UI/Input/05 Note box',
    component: InputNote,
    parameters: {
      docs: {
        description: {
          component:
            'Several lines: notes, limitations, a reject reason. A Primer comment box: the textarea grows with the text from `rows` (3) up to `maxRows` (10), then scrolls; a foot strip under a hairline carries the hint on the left and a mono `n / max` count on the right. Focus rings the whole box. Enter adds a line; Tab leaves.',
        },
      },
    },
  });
</script>

<script lang="ts">
  let limits = $state('Left knee: no deep flexion under load since the 2024 meniscus repair.');
  let reason = $state(
    'Week 3 jumps from 4 to 6 working sets on squat and adds a second heavy day. She is coming back from a two-week break and her sleep has been poor, so keep week 3 at 4 sets and move the heavy single to week 4.',
  );
  let blank = $state('');
  let triage = $state('Yes — show warm-up sets as muted chips.');
  let reply = $state('');
  let near = $state('');
  let body = $state('Rules:\n- Cap main lifts at RPE 8.\n- Progress by 2.5 kg when all sets hit target reps.');
</script>

<Story name="Limitations with hint" asChild>
  <div style="max-width: 480px"><InputNote label="Limitations" bind:value={limits} hint="The AI avoids anything listed here." /></div>
</Story>

<Story name="Near the limit" asChild>
  <div style="max-width: 480px"><InputNote label="Reason for changes" bind:value={reason} maxlength={240} hint="Sent to the AI with the redraft." /></div>
</Story>

<!-- The count stays hidden until the note nears the limit (here from 200 of 240). -->
<Story name="Count near the limit only" asChild>
  <div style="max-width: 480px"><InputNote label="Anything else" bind:value={near} maxlength={240} countFrom={200} placeholder="Type past 200 characters to see the count" /></div>
</Story>

<Story name="Error" asChild>
  <div style="max-width: 480px"><InputNote label="Reason for changes" bind:value={blank} placeholder="What should change, and why?" error="Say what to change so the redraft can fix it." /></div>
</Story>

<Story name="Read-only" asChild>
  <div style="max-width: 480px"><InputNote label="Client's note" value="Felt strong today. Hips tight on the last two sets of RDLs." readonly hint="Written by the client in the portal." /></div>
</Story>

<Story name="Disabled" asChild>
  <div style="max-width: 480px"><InputNote label="Limitations" value="None known." disabled /></div>
</Story>

<Story name="Status beside the label" asChild>
  <div style="max-width: 480px">
    <InputNote label="Triage note" bind:value={triage} rows={2} hint="Private, read by the agent.">
      {#snippet meta()}<span style="font-family: var(--font-ui)">Saved</span>{/snippet}
    </InputNote>
  </div>
</Story>

<Story name="Hidden label (inline reply)" asChild>
  <div style="max-width: 480px">
    <InputNote label="Reply to FB-012" hideLabel bind:value={reply} rows={1} maxRows={8} placeholder="Reply…" />
  </div>
</Story>

<Story name="Mono body (prompt text)" asChild>
  <div style="max-width: 480px">
    <InputNote label="Body" mono bind:value={body} rows={6} maxRows={16} maxlength={4000} />
  </div>
</Story>
