<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import BriefCard from './BriefCard.svelte';
  import BriefCardStory from '../stories/BriefCardStory.svelte';
  import type { PlanBrief } from '$lib/plan/brief';

  const { Story } = defineMeta({
    title: 'Domain/Plan/BriefCard',
    component: BriefCard,
    parameters: {
      docs: {
        description: {
          component:
            'The brief an AI draft is written from, in the plan chat. Block mode: weeks and Same / A/B; week mode: the upcoming week (the only one the API drafts); fill mode: the weeks kept and the weeks written. Block mode shows the member’s sessions a week and training days read-only, from the profile (the server holds a draft to them; Edit profile changes them), and sets the start date, focus tags and a progression scheme (told to the AI in the instructions), and picks the block’s training goal; a week or fill reads its program’s. Evidence figures from the logs sit under the lead; starter lines fill an empty note, or go on a new line under a typed one. Then the note, the rules, the size meter, what the AI reads, and the button. Sent or replaced, it locks to one line.',
        },
      },
    },
  });

  const setup = { startsOn: '2026-12-07', focus: [] as string[], scheme: null, goalId: 'max_strength' };
  const block: PlanBrief = { mode: 'block', weeks: 6, choice: 'same', note: 'Deload this week, then an intensification block.', keep: false, selected: ['builtin:weekly-volume'], targetWeek: null, ...setup };
  const ab: PlanBrief = { ...block, choice: 'alternate', weeks: 5 };
  const week: PlanBrief = { mode: 'week', weeks: 6, choice: 'same', note: '', keep: false, selected: [], targetWeek: 3, ...setup };
  const fill: PlanBrief = { mode: 'fill', weeks: 6, choice: 'same', note: '', keep: false, selected: [], targetWeek: null, ...setup };
  const long: PlanBrief = { ...block, note: 'Hold loads flat. '.repeat(130) };
</script>

<Story name="Next block" asChild>
  <BriefCardStory start={block} lead="Strength Base A ends this week. 6 weeks, 4 sessions a week, from what Maya logged." />
</Story>
<!-- An odd block length with A/B weeks: the hint says the last week is an A week. -->
<!-- Save note as template (the note becomes a ticked rule), and Read rules lists the member's coaching rules too. -->
<Story name="Rules and templates" asChild>
  <BriefCardStory start={block} rules />
</Story>
<!-- A profile with no sessions a week or training days: the brief says Not set and links to the profile. -->
<Story name="Profile has no schedule" asChild>
  <BriefCardStory start={block} schedule={{ sessionsPerWeek: null, trainingDays: [] }} />
</Story>
<Story name="A/B weeks, odd length" asChild>
  <BriefCardStory start={ab} />
</Story>
<Story name="One week" asChild>
  <BriefCardStory start={week} source="adds to Hypertrophy Block 2 · live" standing="Build squat volume; keep upper body at maintenance." programWeeks={6} />
</Story>
<!-- The trainer typed "Draft week 5" in week 2: only the upcoming week can be drafted, so the card says so. -->
<Story name="One week, another asked" asChild>
  <BriefCardStory start={week} source="adds to Hypertrophy Block 2 · live" programWeeks={6} askedWeek={5} />
</Story>
<Story name="Fill the rest" asChild>
  <BriefCardStory start={fill} source="adds to Hypertrophy Block 2 · live" kept={[1, 2]} writes={[3, 4, 5, 6]} />
</Story>
<!-- Over the size limit: the meter turns red and the button waits. -->
<Story name="Too long" asChild>
  <BriefCardStory start={long} />
</Story>
<Story name="Inputs loading" asChild>
  <BriefCardStory start={block} loading />
</Story>
<Story name="Sending" asChild>
  <BriefCardStory start={block} status="sending" />
</Story>
<Story name="Sent" asChild>
  <BriefCardStory start={block} status="sent" />
</Story>
<Story name="Replaced" asChild>
  <BriefCardStory start={block} status="superseded" />
</Story>
