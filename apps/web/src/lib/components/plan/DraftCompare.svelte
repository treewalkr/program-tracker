<script lang="ts">
  import { diffDrafts, type SlotChange } from "@pt/shared";
  import type { GenerationDto } from "$lib/api/types";
  import type { VersionRow } from "$lib/chatRefine";
  import { draftSessionTags } from "$lib/draftReview";
  import SelectButtonPanel from "$lib/ui/SelectButtonPanel.svelte";
  import LinkButton from "$lib/ui/LinkButton.svelte";

  /**
   * Compare two versions of a draft on the canvas (the mock's Compare tab): "Compare v2 with v4",
   * the count ("5 changes · 1 added · 1 removed · 3 changed · 1 in the plan") and what each version
   * was, then the block plan's changes and each week's +/−/~ rows with the session they're in. Read
   * from the drafts with the shared diff, never from the AI's description.
   */
  interface Props {
    /** The chain, oldest first (v1 = chain[0]). */
    chain: GenerationDto[];
    rows: VersionRow[];
    a: number;
    b: number;
    onpick: (a: number, b: number) => void;
    onclose: () => void;
  }

  let { chain, rows, a, b, onpick, onclose }: Props = $props();

  const options = $derived(rows.map((r) => ({ value: String(r.version), label: `v${r.version}`, description: `${r.by === "you" ? "You" : "AI"} · ${r.label}` })));
  const A = $derived(chain[a - 1]?.draft ?? null);
  const B = $derived(chain[b - 1]?.draft ?? null);
  const all = $derived(A && B ? diffDrafts(A, B) : []);
  const plan = $derived(all.filter((c) => c.kind === "plan"));
  const slots = $derived(all.filter((c) => c.kind !== "plan"));
  const multi = $derived((B?.weeks.length ?? 0) > 1 || (A?.weeks.length ?? 0) > 1);
  const byWeek = $derived.by(() => {
    const out = new Map<number, SlotChange[]>();
    for (const c of slots) {
      const w = c.week ?? B?.weeks[0]?.week ?? 1;
      out.set(w, [...(out.get(w) ?? []), c]);
    }
    return [...out].sort(([x], [y]) => x - y);
  });
  const count = (k: "added" | "removed") => slots.filter((c) => c.kind === k).length;
  const changed = $derived(slots.length - count("added") - count("removed"));
  const total = $derived(all.length);
  const label = (v: number) => rows[v - 1]?.label ?? "";
  const tagsOf = (w: number) => draftSessionTags((B?.weeks.find((x) => x.week === w) ?? A?.weeks.find((x) => x.week === w))?.sessions ?? []);
  const sign = (c: SlotChange) => (c.kind === "added" ? "add" : c.kind === "removed" ? "del" : "chg");
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
</script>

<section class="cmp" aria-labelledby="cmp-h">
  <div class="cmp-h">
    <h3 id="cmp-h">Compare</h3>
    <SelectButtonPanel label="From" title="Compare from" mono {options} value={String(a)} onchange={(v) => onpick(Number(v), b)} footer="The version the changes are measured from." />
    <span class="with">with</span>
    <SelectButtonPanel label="With" title="Compare with" mono {options} value={String(b)} onchange={(v) => onpick(a, Number(v))} footer="The version whose changes are listed." />
    <span class="grow"></span>
    <LinkButton onclick={onclose}>Close compare</LinkButton>
  </div>
  <p class="sum" role="status">
    {#if a === b}
      Pick two different versions.
    {:else}
      <b>{plural(total, "change")}</b>{#if total} · {count("added")} added · {count("removed")} removed · {changed} changed{#if plan.length} · {plan.length} in the plan{/if}{/if}
      <span class="lbls">v{a}: {label(a)}. v{b}: {label(b)}.</span>
    {/if}
  </p>

  {#if a !== b}
    {#if plan.length}
      <section class="wk" aria-label="Block plan">
        <h4>Plan</h4>
        <div class="diff">
          {#each plan as c, i (i)}
            <div class="drow"><span class="sign chg" aria-hidden="true">~</span><span><b>{c.exercise}</b> · {#if c.from}<s>{c.from}</s> → {/if}{c.to}</span><span class="where">plan</span></div>
          {/each}
        </div>
      </section>
    {/if}
    {#each byWeek as [w, list] (w)}
      {@const tags = tagsOf(w)}
      <section class="wk" aria-label={multi ? `Week ${w}` : "The week"}>
        <h4>{multi ? `Week ${w}` : "The week"}</h4>
        <div class="diff">
          {#each list as c, i (i)}
            <div class="drow">
              <span class="sign {sign(c)}" aria-hidden="true">{c.kind === "added" ? "+" : c.kind === "removed" ? "−" : "~"}</span>
              <span>
                <span class="sr">{c.kind === "added" ? "Added: " : c.kind === "removed" ? "Removed: " : "Changed: "}</span>
                {#if c.kind === "swap"}<s>{c.from}</s> → <b>{c.to}</b>
                {:else if c.kind === "rx"}<b>{c.exercise}</b> · <span class="rx"><s>{c.from}</s> → {c.to}</span>
                {:else if c.kind === "session" || c.kind === "cardio"}<b>{c.kind === "cardio" ? `${c.exercise} cardio` : c.exercise}</b> · <span class="rx">{#if c.from}<s>{c.from}</s> → {/if}{c.to}</span>
                {:else if c.kind === "added"}<b>{c.exercise}</b> · new <span class="rx">{c.to}</span>
                {:else}<b>{c.exercise}</b> · removed <span class="rx">{c.from}</span>{/if}
              </span>
              <span class="where">{tags[c.day - 1] ?? `Session ${c.day}`}</span>
            </div>
          {/each}
        </div>
      </section>
    {/each}
    {#if total === 0}<p class="none">No differences between v{a} and v{b}.</p>{/if}
  {/if}
</section>

<style>
  .cmp {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .cmp-h {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .cmp-h h3 {
    margin: 0;
    font: 600 14px/1.3 var(--font-ui);
  }
  .with {
    font-size: 12.5px;
    color: var(--muted);
  }
  .grow {
    flex: 1;
  }
  .sum {
    margin: 0;
    font-size: 12.5px;
    color: var(--muted);
  }
  .sum b {
    color: var(--ink);
  }
  .lbls {
    display: block;
    margin-top: 2px;
    overflow-wrap: anywhere;
  }
  .wk h4 {
    margin: 0 0 6px;
    font: 600 12.5px/1.3 var(--font-ui);
  }
  .diff {
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
  }
  .drow {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr) auto;
    gap: 8px;
    align-items: baseline;
    padding: 7px 10px;
    font-size: 12.5px;
    border-top: 1px solid var(--line-soft);
    overflow-wrap: anywhere;
  }
  .drow:first-child {
    border-top: 0;
  }
  .sign {
    font: 600 13px/1 var(--font-mono);
    text-align: center;
  }
  .sign.add {
    color: var(--good);
  }
  .sign.del {
    color: var(--bad);
  }
  .sign.chg {
    color: var(--warn-ink);
  }
  .rx {
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .where {
    font: 500 11px/1.3 var(--font-mono);
    color: var(--muted);
    white-space: nowrap;
  }
  .none {
    margin: 0;
    font-size: 12.5px;
    color: var(--muted);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  @media (max-width: 480px) {
    .drow {
      grid-template-columns: 16px minmax(0, 1fr);
    }
    .where {
      grid-column: 2;
    }
  }
</style>
