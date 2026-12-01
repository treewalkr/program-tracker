<script lang="ts">
  import { page } from "$app/state";
  import { planChatOn } from "$lib/api/auth";
  import PageHead from "$lib/ui/PageHead.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";

  /** The plan chat lives behind the plan_chat flag (Settings › Features). */
  const on = $derived(planChatOn(page.data.session));
</script>

<svelte:head><title>Plan · Program Tracker</title></svelte:head>

{#if on}
  <PageHead title="Plan" sub="Plan a member's training in a chat." />
{:else}
  <PageHead title="Plan" />
  <EmptyState>Plan chat isn't switched on.</EmptyState>
{/if}
