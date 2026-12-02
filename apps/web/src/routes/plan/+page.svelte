<script lang="ts">
  import FeedbackDock from "$lib/feedback/FeedbackDock.svelte";
  import { goto } from "$app/navigation";
  import { planThreadState } from "@pt/shared";
  import { planShell } from "$lib/plan/shell.svelte";
  import PlanMemberSwitcher from "$lib/components/plan/PlanMemberSwitcher.svelte";
  import SuggestChips, { type SuggestChip } from "$lib/ui/SuggestChips.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import { liftFeedback } from "$lib/feedback/lift";
  import { anchorToast } from "$lib/toastAnchor";

  /** `/plan` with no member open: who to plan for, members needing a plan first. */
  const shell = planShell();
  const MAX = 8;

  const chips = $derived.by<SuggestChip[]>(() => {
    const rows = (shell.threads ?? []).map((t) => ({ t, s: planThreadState(t) }));
    const ordered = [...rows.filter((r) => r.s.needsPlan), ...rows.filter((r) => !r.s.needsPlan)];
    return ordered.slice(0, MAX).map(({ t }) => ({ key: t.client.id, label: t.client.name.split(/\s+/)[0] ?? t.client.name, icon: "users" }));
  });
</script>

<header class="plan-head" {@attach anchorToast}>
  {@render shell.lead()}
  <PlanMemberSwitcher threads={shell.threads ?? []} activeId={null} />
</header>

<div class="land">
  <div class="in">
    <h1 class="greet">Who are we planning for?</h1>
    {#if shell.threads && shell.threads.length === 0}
      <p class="sub">No members yet. <a href="/clients/new">Add a member</a> to plan for them.</p>
    {:else if shell.threads}
      <p class="sub">Pick a member to ask about their training or plan their next block.</p>
      <SuggestChips {chips} label="Members" onpick={(c) => goto(`/plan/${c.key}`)} />
    {/if}
  </div>
  <p class="fine" {@attach liftFeedback}><span class="fine-t"><Icon name="lock" />Nothing reaches a member until you approve a draft.</span><FeedbackDock /></p>
</div>

<style>
  .plan-head {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 56px;
    padding: 0 12px;
    flex: none;
    min-width: 0;
  }
  .land {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    padding: 0 28px 20px;
  }
  .in {
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
    padding-top: clamp(12px, 14vh, 150px);
  }
  .greet {
    margin: 0 0 10px;
    text-align: center;
    font: 600 30px/1.2 var(--font-ui);
    letter-spacing: -0.025em;
    text-wrap: balance;
  }
  .sub {
    margin: 0 0 18px;
    text-align: center;
    color: var(--muted);
  }
  .fine {
    margin: auto 0 0;
    padding-top: 24px;
    display: flex;
    justify-content: center;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px 14px;
    font-size: 12px;
    color: var(--faint);
  }
  .fine-t {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .fine :global(svg) {
    width: 12px;
    height: 12px;
  }
  @media (max-width: 720px) {
    .land {
      padding: 0 16px 16px;
    }
    .in {
      padding-top: clamp(8px, 8vh, 64px);
    }
    .greet {
      font-size: 24px;
    }
  }
</style>
