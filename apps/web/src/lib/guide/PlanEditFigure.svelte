<script lang="ts">
  import Icon from "$lib/ui/Icon.svelte";
  import "./planFig.css";

  /**
   * A draft session in Edit: each row's figures as framed cells (sets as − / +),
   * the row changed since the last version tinted, Undo in the head and the line
   * that says what the last edit did. Sample draft.
   */
  const rows = [
    { k: "A", name: "Back squat", sets: 4, reps: "6", kg: "100", rpe: "7", rest: "180", changed: null },
    { k: "B", name: "Romanian deadlift", sets: 3, reps: "8", kg: "80", rpe: "7", rest: "120", changed: "was 4 × 8" },
    { k: "C", name: "Walking lunge", sets: 3, reps: "10", kg: "16", rpe: "8", rest: "90", changed: null },
  ];
</script>

<div class="gpf edit pf-card">
  <div class="top">
    <b>Strength III</b>
    <span class="pf-btn">v3<Icon name="chevron" /></span>
    <span class="grow"></span>
    <span class="pf-btn mark"><Icon name="undo" />Undo</span>
    <span class="pf-btn dark"><Icon name="check" />Done</span>
  </div>
  <div class="ftabs"><span>Plan</span><span class="on">W1</span><span>W2</span><span>W3</span><span>W4</span><span>W5</span></div>
  <div class="tools">
    <span class="pf-btn">Edits apply to: This week only<Icon name="chevron" /></span>
    <span class="pf-btn">Copy this week to…</span>
    <span class="pf-btn">Deload this week</span>
    <span class="pf-btn">Auto-place</span>
  </div>
  <div class="sess">
    <div class="sess-h"><b>Session 1</b><span class="pf-cell name">Lower</span><span class="pf-cell">Mon</span></div>
    {#each rows as r (r.k)}
      <div class="row" class:tint-chg={r.changed}>
        <div class="line">
          <i class="tick"></i>
          <span class="k">{r.k}</span>
          <b class="nm">{r.name}</b>
          {#if r.changed}<span class="was">changed · {r.changed}</span>{/if}
          <span class="grow"></span>
          <span class="ic"><Icon name="chevron" /></span>
          <span class="ic"><Icon name="x" /></span>
        </div>
        <div class="cells">
          <span class="cu"><span class="pf-step"><span>−</span><b>{r.sets}</b><span>+</span></span><span class="w">sets ×</span></span>
          <span class="cu"><span class="pf-cell">{r.reps}</span><span class="w">reps</span></span>
          <span class="cu"><span class="pf-cell">{r.kg}</span><span class="w">kg</span></span>
          <span class="cu"><span class="w">@ RPE</span><span class="pf-cell">{r.rpe}</span></span>
          <span class="cu"><span class="pf-cell">{r.rest}</span><span class="w">s rest</span></span>
        </div>
      </div>
    {/each}
  </div>
  <div class="toast"><Icon name="pencil" /><span><b>v3</b> · Romanian deadlift: 4 → 3 sets</span></div>
</div>

<style>
  .edit { width: 100%; max-width: 520px; overflow: hidden; }
  .top { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 8px 10px; border-bottom: 1px solid var(--line); }
  .top > b { font-size: 13px; }
  .top :global(svg) { width: 11px; height: 11px; }
  .mark { box-shadow: 0 0 0 2px var(--blue); }
  .ftabs { display: flex; gap: 2px; padding: 0 8px; border-bottom: 1px solid var(--line-soft); font: 500 11px/1 var(--font-mono); color: var(--muted); overflow: hidden; }
  .ftabs span { padding: 7px 6px; }
  .ftabs .on { color: var(--ink); box-shadow: inset 0 -2px 0 var(--tab-on); }
  .tools { display: flex; flex-wrap: wrap; gap: 5px; padding: 8px 10px; }
  .tools :global(svg) { width: 10px; height: 10px; }

  .sess { margin: 0 10px 10px; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
  .sess-h { display: flex; align-items: center; gap: 6px; padding: 6px 8px; background: var(--well); border-bottom: 1px solid var(--line-soft); }
  .sess-h b { font-size: 11.5px; }
  .name { flex: 1; justify-items: start; place-items: center start; font-family: var(--font-ui); }
  .row { padding: 7px 8px; display: grid; gap: 6px; }
  .row + .row { border-top: 1px solid var(--line-soft); }
  .line { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .tick { flex: none; width: 12px; height: 12px; border: 1px solid var(--line-strong); border-radius: 3px; background: var(--surface); }
  .k { flex: none; display: grid; place-items: center; width: 17px; height: 17px; border: 1px solid var(--line); border-radius: 4px; font: 600 10px/1 var(--font-mono); }
  .nm { font-size: 12px; font-weight: 500; min-width: 0; }
  .was { font-size: 10.5px; color: var(--muted); white-space: nowrap; }
  .ic { display: grid; place-items: center; width: 18px; height: 18px; color: var(--muted); }
  .ic :global(svg) { width: 11px; height: 11px; }
  .cells { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; padding-left: 18px; }
  .cu { display: inline-flex; align-items: center; gap: 4px; }
  .w { font-size: 11px; color: var(--muted); white-space: nowrap; }

  .toast { display: flex; align-items: center; gap: 6px; margin: 0 10px 10px; padding: 6px 9px; border: 1px solid var(--line); border-radius: 6px; background: var(--well); font-size: 11.5px; }
  .toast :global(svg) { width: 11px; height: 11px; color: var(--muted); }
</style>
