<script lang="ts">
  import FeedbackDock from "$lib/feedback/FeedbackDock.svelte";
  import type { Snippet } from "svelte";
  import type { PlanChip, PlanIntent } from "@pt/shared";
  import SuggestChips from "$lib/ui/SuggestChips.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import { liftFeedback } from "$lib/feedback/lift";

  /**
   * A member's empty conversation, as a chat app opens one: a centred greeting, the composer, action
   * chips that open example prompts, and three starter questions. No cards: the plan's details show
   * up in the conversation once it starts. Picking an example prompt sends it; a starter only fills
   * the composer, as Draft chat's do.
   */
  interface Props {
    greeting: string;
    chips: PlanChip[];
    starters: string[];
    /** The member's first name, for the footer line. */
    firstName: string;
    /** An example prompt (or a chip without prompts) was picked. */
    onprompt: (prompt: string, intent: PlanIntent) => void;
    /** A starter was picked: fill the composer. */
    onstarter: (text: string) => void;
    composer: Snippet;
    /** Shown above the composer (the live banner, a send error). */
    notice?: Snippet;
    /** Shown under the chips, before the starters (the member's training signals). */
    below?: Snippet;
  }

  let { greeting, chips, starters, firstName, onprompt, onstarter, composer, notice, below }: Props = $props();

  let open = $state<string | null>(null);

  function pick(key: string, item: number | null) {
    const chip = chips.find((c) => c.key === key);
    if (!chip) return;
    const it = item === null ? null : chip.items?.[item];
    const prompt = it?.prompt ?? chip.prompt;
    const intent = it?.intent ?? chip.intent ?? "ask";
    open = null;
    if (prompt) onprompt(prompt, intent);
  }
</script>

<div class="land">
  <div class="in">
    <h1 class="greet">{greeting}</h1>
    {@render notice?.()}
    {@render composer()}
    <div class="chips">
      <SuggestChips {chips} bind:open label="Suggestions" onpick={(c, i) => pick(c.key, i)} />
    </div>
    {@render below?.()}
    <div class="starters" role="group" aria-label="Starter prompts">
      {#each starters as s (s)}
        <button type="button" class="starter" onclick={() => onstarter(s)}>{s}</button>
      {/each}
    </div>
  </div>
  <p class="fine" {@attach liftFeedback}><span class="fine-t"><Icon name="lock" />Nothing reaches {firstName} until you approve a draft.</span><FeedbackDock /></p>
</div>

<style>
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
    margin: 0 0 22px;
    text-align: center;
    font: 600 30px/1.2 var(--font-ui);
    letter-spacing: -0.025em;
    text-wrap: balance;
  }
  .chips {
    margin-top: 14px;
  }
  .starters {
    display: grid;
    gap: 6px;
    margin-top: 14px;
  }
  .starter {
    appearance: none;
    display: block;
    width: 100%;
    min-height: 32px;
    padding: 6px 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg);
    color: var(--ink);
    font: 400 13px/1.4 var(--font-ui);
    text-align: left;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .starter:hover {
    background: var(--well);
  }
  .starter:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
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
    text-align: center;
  }
  .fine-t {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .fine :global(svg) {
    flex: none;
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
      margin-bottom: 16px;
    }
  }
  @media (max-width: 720px), (pointer: coarse) {
    .starter {
      min-height: 40px;
    }
  }
</style>
