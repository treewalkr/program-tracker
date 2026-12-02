<script lang="ts">
  import { tick } from "svelte";
  import { COACHING_RULE_CATEGORY_LABELS, COACHING_RULES_PROMPT_LIMIT } from "@pt/shared";
  import { api } from "$lib/api";
  import type { CoachingRuleDto } from "$lib/api/types";
  import { ruleOrigin } from "$lib/plan/rules";
  import Pill from "$lib/ui/Pill.svelte";
  import Button from "$lib/ui/Button.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import AddButton from "$lib/ui/AddButton.svelte";
  import InputNote from "$lib/ui/InputNote.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";

  /**
   * The coaching rules every draft for this member gets, in the prompt's order: the member's own
   * first, then all members', each with its kind, how often it was used and where it came from.
   * Only active rules reach a prompt, up to 30. With `onchange` (the plan chat's Read rules) each
   * rule has Edit, Retire and Delete, and "+ New rule" adds one for this member or all members,
   * through the same rules API the Coaching rules page uses; without it the list is read-only.
   */
  interface Props {
    /** The member's own active rules and every member's, as a draft gets them (`activeRulesFor`). */
    all: CoachingRuleDto[];
    member: CoachingRuleDto[];
    /** Active rules past the prompt's limit, which no draft gets. */
    left?: number;
    /** The member's first name, for their group. */
    name: string;
    /** The member, for a new rule kept for them only. */
    clientId?: string | null;
    /** A rule was added, edited or retired (`rule`), or deleted (`deleted`): the caller's list follows. */
    onchange?: (change: { rule: CoachingRuleDto } | { deleted: string }) => void;
  }

  let { all, member, left = 0, name, clientId = null, onchange }: Props = $props();
  const count = $derived(all.length + member.length);
  const uid = $props.id();

  let editing = $state<string | null>(null);
  let editText = $state("");
  let busy = $state<string | null>(null);
  let error = $state<{ id: string; message: string } | null>(null);
  let adding = $state(false);
  let newText = $state("");
  let newScope = $state<"member" | "all">("member");
  let root = $state<HTMLDivElement | null>(null);

  const focusIn = async (selector: string) => {
    await tick();
    root?.querySelector<HTMLElement>(selector)?.focus();
  };

  /** Where focus goes once a rule leaves the list (retired, deleted): the next rule's Edit, else New rule. Read before the list changes. */
  function afterLeaving(id: string): string {
    const ids = [...member, ...all].map((r) => r.id);
    const next = ids[ids.indexOf(id) + 1] ?? ids[ids.indexOf(id) - 1] ?? null;
    return next ? `[data-rule-edit="${next}"]` : "[data-rule-new] button";
  }

  /**
   * Runs a change; `fn` may return where focus goes next, moved once the buttons are enabled again.
   * On an error focus goes back to `back` (the button pressed), beside the error.
   */
  async function run(id: string, fn: () => Promise<string | void>, back?: string) {
    busy = id;
    error = null;
    let next: string | void = undefined;
    try {
      next = await fn();
    } catch (e) {
      error = { id, message: (e as Error).message || "Not saved" };
      next = back;
    } finally {
      busy = null;
    }
    if (next) await focusIn(next);
  }

  function startEdit(r: CoachingRuleDto) {
    editing = r.id;
    editText = r.text;
    void focusIn(`#${uid}-edit-${r.id}`);
  }

  const saveEdit = (r: CoachingRuleDto) =>
    run(r.id, async () => {
      const rule = await api.updateCoachingRule(r.id, { text: editText.trim() });
      editing = null;
      onchange?.({ rule });
      return `[data-rule-edit="${r.id}"]`;
    });

  const retire = (r: CoachingRuleDto) =>
    run(
      r.id,
      async () => {
        const next = afterLeaving(r.id);
        const rule = await api.updateCoachingRule(r.id, { status: "retired" });
        onchange?.({ rule });
        return next;
      },
      `[data-rule-retire="${r.id}"]`,
    );

  const remove = (r: CoachingRuleDto) =>
    run(
      r.id,
      async () => {
        const next = afterLeaving(r.id);
        await api.deleteCoachingRule(r.id);
        onchange?.({ deleted: r.id });
        return next;
      },
      `[data-rule="${r.id}"] .danger`,
    );

  const add = () =>
    run("new", async () => {
      const rule = await api.createCoachingRule({ text: newText.trim(), clientId: newScope === "member" ? clientId : null });
      newText = "";
      adding = false;
      onchange?.({ rule });
      return `[data-rule-edit="${rule.id}"]`;
    });
</script>

<div class="rules" role="region" aria-label="Active coaching rules" bind:this={root}>
  <h5>Active coaching rules <span class="cnt">{count}</span></h5>
  {#if count === 0}
    <p class="none">None yet. A rule you keep from the chat, or write on the Coaching rules page, shows here.</p>
  {/if}
  {#each [{ h: `${name} only`, list: member }, { h: "All members", list: all }] as g (g.h)}
    {#if g.list.length}
      <h6>{g.h} <span class="cnt">{g.list.length}</span></h6>
      <ul>
        {#each g.list as r (r.id)}
          <li class="rule" data-rule={r.id}>
            {#if editing === r.id}
              <form
                class="edit"
                onsubmit={(e) => {
                  e.preventDefault();
                  void saveEdit(r);
                }}
              >
                <InputNote id="{uid}-edit-{r.id}" label="Rule text" hideLabel rows={2} maxlength={400} bind:value={editText} disabled={busy === r.id} />
                <div class="acts">
                  <Button small variant="primary" type="submit" disabled={busy === r.id || editText.trim().length < 3}>{busy === r.id ? "Saving…" : "Save"}</Button>
                  <Button small variant="ghost" onclick={() => ((editing = null), void focusIn(`[data-rule-edit="${r.id}"]`))}>Cancel</Button>
                </div>
              </form>
            {:else}
              <span class="rt">{r.text}</span>
              <Pill>{COACHING_RULE_CATEGORY_LABELS[r.category] ?? r.category}</Pill>
              {#if r.violatedCount}<span class="hits">broken {r.violatedCount}×</span>{/if}
              <span class="meta">used {r.appliedCount}× · {ruleOrigin(r)}</span>
              {#if onchange}
                <span class="acts">
                  <Button small variant="ghost" data-rule-edit={r.id} disabled={busy === r.id} onclick={() => startEdit(r)}>Edit<span class="sr-only">: {r.text}</span></Button>
                  <!-- aria-disabled, not disabled: a running Retire or Delete keeps focus on its button until it lands. -->
                  <Button small variant="ghost" class={busy === r.id ? "rule-busy" : undefined} data-rule-retire={r.id} aria-disabled={busy === r.id || undefined} onclick={() => busy !== r.id && retire(r)}>Retire<span class="sr-only">: {r.text}</span></Button>
                  <ConfirmButton small variant="ghost" class="danger" label="Delete" confirmLabel="Really delete?" subject={r.text} busy={busy === r.id} onconfirm={() => remove(r)} />
                </span>
              {/if}
            {/if}
            {#if error?.id === r.id}<span class="err" role="alert">{error.message}</span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/each}
  {#if left}
    <p class="none">A draft gets up to {COACHING_RULES_PROMPT_LIMIT} rules, {name}'s own first. {left} more {left === 1 ? "isn't" : "aren't"} sent.</p>
  {/if}
  {#if onchange}
    {#if adding}
      <form
        class="new"
        onsubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <InputNote id="{uid}-new" label="New rule" rows={2} maxlength={400} placeholder="Never program barbell back squats for this member. Use belt squats." bind:value={newText} disabled={busy === "new"} />
        <div class="acts">
          {#if clientId}
            <Segmented
              label="Applies to"
              value={newScope}
              onchange={(v) => (newScope = v)}
              items={[
                { value: "member", label: `${name} only` },
                { value: "all", label: "All members" },
              ]}
            />
          {/if}
          <Button small variant="primary" type="submit" disabled={busy === "new" || newText.trim().length < 3}>{busy === "new" ? "Adding…" : "Add rule"}</Button>
          <Button small variant="ghost" onclick={() => ((adding = false), void focusIn("[data-rule-new] button"))}>Cancel</Button>
        </div>
        {#if error?.id === "new"}<span class="err" role="alert">{error.message}</span>{/if}
      </form>
    {:else}
      <div class="add" data-rule-new>
        <AddButton onclick={() => ((adding = true), void focusIn(`#${uid}-new`))}>New rule</AddButton>
      </div>
    {/if}
  {/if}
  <a class="manage" href="/rules">{onchange ? "All rules, and retired ones, on Coaching rules →" : "Edit or retire them on Coaching rules →"}</a>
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
  .acts {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  .rule > .acts {
    margin-left: auto;
  }
  .acts :global(.btn.rule-busy) {
    opacity: 0.55;
    cursor: progress;
  }
  .edit,
  .new {
    display: grid;
    gap: 6px;
    width: 100%;
  }
  .add {
    margin-top: 4px;
  }
  .err {
    font-size: 12px;
    color: var(--bad);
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
