<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import DraftBanner from './DraftBanner.svelte';
  import Button from '$lib/ui/Button.svelte';

  const { Story } = defineMeta({
    title: 'Domain/DraftBanner',
    component: DraftBanner,
    tags: ['autodocs'],
    parameters: {
      docs: {
        description: {
          component:
            "Where a member's AI draft stands, on the member page, the generate form and the plan chat. `spread` makes the actions fill the banner's width on phones (the plan chat's one Review); `compact` is one slim row, the title and its actions (the plan chat's live pin once the chat has messages). Versions are the draft's revision number (v2 = the second draft), not the program's.",
        },
      },
    },
  });
</script>

<Story name="Draft ready" asChild>
  <DraftBanner title="Draft v2 ready" text="Maya's next block is waiting for your review.">
    {#snippet actions()}<Button small href="#review">Review</Button>{/snippet}
  </DraftBanner>
</Story>

<Story name="Approved, not active" asChild>
  <DraftBanner title="v2 approved, not active" text="“Strength Base B” — Maya can't see it yet, and new drafts can't build on it until you activate it.">
    {#snippet actions()}
      <Button small href="#program">Open</Button>
      <Button small type="button">Activate</Button>
    {/snippet}
  </DraftBanner>
</Story>

<Story name="Live" asChild>
  <DraftBanner tone="done" title="v2 is live." text="Maya can see it now. New drafts build on it." />
</Story>

<Story name="Live, compact (a busy chat)" asChild>
  <DraftBanner tone="done" compact title="“Strength Base B” is live">
    {#snippet actions()}<Button small>Open program</Button>{/snippet}
  </DraftBanner>
</Story>

<Story name="Cancelled" asChild>
  <DraftBanner tone="quiet" title="Generation cancelled." text="Nothing was drafted — your brief is kept below." />
</Story>

<Story name="Phone width, one action spread" asChild parameters={{ viewport: { defaultViewport: 'mobile1' } }}>
  <div style="max-width: 358px">
    <DraftBanner title="Draft v1 ready" text="Maya's next block is waiting for your review." spread>
      {#snippet actions()}<Button small variant="primary">Review</Button>{/snippet}
    </DraftBanner>
  </div>
</Story>

<Story name="Phone width" asChild parameters={{ viewport: { defaultViewport: 'mobile1' } }}>
  <div style="max-width: 343px">
    <DraftBanner title="v2 approved, not active" text="“Strength Base B” — Maya can't see it yet.">
      {#snippet actions()}
        <Button small href="#program">Open</Button>
        <Button small type="button">Activate</Button>
      {/snippet}
    </DraftBanner>
  </div>
</Story>
