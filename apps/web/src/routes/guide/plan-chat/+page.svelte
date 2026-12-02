<script lang="ts">
  import type { Component } from "svelte";
  import GuideBlocks from "$lib/guide/GuideBlocks.svelte";
  import GuideDoc from "$lib/guide/GuideDoc.svelte";
  import GuideSearchTrigger from "$lib/guide/GuideSearchTrigger.svelte";
  import PlanApproveFigure from "$lib/guide/PlanApproveFigure.svelte";
  import PlanBriefFigure from "$lib/guide/PlanBriefFigure.svelte";
  import PlanEditFigure from "$lib/guide/PlanEditFigure.svelte";
  import PlanFlowFigure from "$lib/guide/PlanFlowFigure.svelte";
  import PlanPanelFigure from "$lib/guide/PlanPanelFigure.svelte";
  import PlanPhoneFigure from "$lib/guide/PlanPhoneFigure.svelte";
  import PlanReviewFigure from "$lib/guide/PlanReviewFigure.svelte";
  import PlanScreenFigure from "$lib/guide/PlanScreenFigure.svelte";
  import { PLAN_CHAT_GUIDE, type PlanChatFig } from "$lib/guide/planChat";
  import { rich } from "$lib/guide/rich";
  import { i18n } from "$lib/portal/i18n.svelte";
  import LangToggle from "$lib/portal/LangToggle.svelte";
  import PageHead from "$lib/ui/PageHead.svelte";

  /** The drawn diagram for each `fig` block. */
  const FIGS: Record<PlanChatFig, Component> = {
    "plan-screen": PlanScreenFigure,
    "plan-flow": PlanFlowFigure,
    "plan-brief": PlanBriefFigure,
    "plan-edit": PlanEditFigure,
    "plan-review": PlanReviewFigure,
    "plan-approve": PlanApproveFigure,
    "plan-panel": PlanPanelFigure,
    "plan-phone": PlanPhoneFigure,
  };

  const g = $derived(PLAN_CHAT_GUIDE[i18n.locale]);
  const toc = $derived(g.sections.map((s) => [s.id, s.h] as const));
</script>

<svelte:head><title>{g.title} guide · Program Tracker</title></svelte:head>

<PageHead title={g.title} sub={g.sub} crumbs={[{ href: "/guide", label: g.crumbs[0] }, { label: g.crumbs[1] }]}>
  {#snippet actions()}<GuideSearchTrigger variant="button" /><LangToggle compact />{/snippet}
</PageHead>

<GuideDoc {toc} onThisPage={g.onThisPage} lang={i18n.locale}>
  <p class="intro">{@html rich(g.intro)}</p>

  {#each g.sections as section (section.id)}
    <section id={section.id}>
      <h2>{section.h}</h2>
      <GuideBlocks blocks={section.blocks} figs={FIGS} />
    </section>
  {/each}
</GuideDoc>
