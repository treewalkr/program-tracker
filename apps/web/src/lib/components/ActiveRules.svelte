<script lang="ts">
  import { COACHING_RULE_CATEGORY_LABELS, COACHING_RULES_PROMPT_LIMIT } from "@pt/shared";
  import type { CoachingRuleDto } from "$lib/api/types";
  import { ruleOrigin } from "$lib/plan/rules";
  import Pill from "$lib/ui/Pill.svelte";

  /**
   * The coaching rules every draft for this member gets, read-only, in the prompt's order: the
   * member's own first, then all members', each with its kind, how often it was used and where it
   * came from. Only active rules reach a prompt, up to 30; editing, retiring and deleting stay on
   * the Coaching rules page.
   */
  interface Props {
    /** The member's own active rules and every member's, as a draft gets them (`activeRulesFor`). */
    all: CoachingRuleDto[];
    member: CoachingRuleDto[];
    /** Active rules past the prompt's limit, which no draft gets. */
    left?: number;
    /** The member's first name, for their group. */
    name: string;
  }

  let { all, member, left = 0, name }: Props = $props();
  const count = $derived(all.length + member.length);
</script>

<div class="rules" role="region" aria-label="Active coaching rules">
  <h5>Active coaching rules <span class="cnt">{count}</span></h5>
  {#if count === 0}
    <p class="none">None yet. A rule you keep from the chat, or write on the Coaching rules page, shows here.</p>
  {/if}
  {#each [{ h: `${name} only`, list: member }, { h: "All members", list: all }] as g (g.h)}
    {#if g.list.length}
      <h6>{g.h} <span class="cnt">{g.list.length}</span></h6>
      <ul>
        {#each g.list as r (r.id)}
          <li class="rule">
            <span class="rt">{r.text}</span>
            <Pill>{COACHING_RULE_CATEGORY_LABELS[r.category] ?? r.category}</Pill>
            {#if r.violatedCount}<span class="hits">broken {r.violatedCount}×</span>{/if}
            <span class="meta">used {r.appliedCount}× · {ruleOrigin(r)}</span>
          </li>
        {/each}
      </ul>
    {/if}
  {/each}
  {#if left}
    <p class="none">A draft gets up to {COACHING_RULES_PROMPT_LIMIT} rules, {name}'s own first. {left} more {left === 1 ? "isn't" : "aren't"} sent.</p>
  {/if}
  <a class="manage" href="/rules">Edit or retire them on Coaching rules →</a>
</div>

<style>
  .rules {
    display: grid;
    gap: 6px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--well);
    min-width: 0;
  }
  h5 {
    margin: 0 0 2px;
    font: 600 12px/1.4 var(--font-ui);
    color: var(--ink);
  }
  h6 {
    margin: 6px 0 0;
    font: 600 12px/1.4 var(--font-ui);
    color: var(--muted);
  }
  .cnt {
    font-weight: 400;
    color: var(--muted);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .rule {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    padding: 6px 0;
    border-top: 1px solid var(--line-soft);
    font-size: 13px;
  }
  .rule:first-child {
    border-top: 0;
  }
  .rt {
    flex: 1 1 220px;
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink);
  }
  .hits {
    font-size: 12px;
    color: var(--warn);
  }
  .meta,
  .none {
    font-size: 12px;
    color: var(--muted);
  }
  .none {
    margin: 0;
  }
  .manage {
    justify-self: start;
    font-size: 12px;
  }
  @media (max-width: 720px), (pointer: coarse) {
    .manage {
      min-height: 40px;
      display: inline-flex;
      align-items: center;
    }
  }
</style>
