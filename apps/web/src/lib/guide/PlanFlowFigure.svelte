<script lang="ts">
  import Icon from "$lib/ui/Icon.svelte";
  import "./planFig.css";

  /**
   * The life of a draft: ask or brief → writing → draft → edit (Undo) → review,
   * then one of three decisions. Steps run across on a wide screen and down on
   * a narrow one.
   */
  const steps = [
    { h: "Ask", p: "“Plan Maya's next block”", sub: "a brief opens", icon: "comment" },
    { h: "Brief", p: "Weeks, start, focus, scheme, rules", sub: "press Draft 6 weeks", icon: "list-check" },
    { h: "Writing", p: "The pin shows it, with Cancel", sub: "you can leave", icon: "timer" },
    { h: "Draft v1", p: "Opens beside the chat", sub: "ask for changes: v2, v3…", icon: "layers" },
    { h: "Edit", p: "By hand, cell by cell", sub: "every change has Undo", icon: "pencil" },
    { h: "Review", p: "Figures, changes, checks", sub: "then decide", icon: "check" },
  ] as const;
  const ends = [
    { h: "Approve", p: "Live now. Week 1 on the start date.", tone: "good" },
    { h: "Save as draft", p: "Approved, not live. Activate later.", tone: "neutral" },
    { h: "Reject", p: "Say why. Draft again reopens the brief.", tone: "bad" },
  ] as const;
</script>

<div class="gpf flow">
  <ol class="flowsteps">
    {#each steps as s, i (s.h)}
      {#if i === 3}<li class="turn" aria-hidden="true"><i></i></li>{/if}
      <li class="step" class:last={i === steps.length - 1}>
        <span class="ico"><Icon name={s.icon} /></span>
        <span class="txt"><b>{s.h}</b><span>{s.p}</span><small>{s.sub}</small></span>
        {#if i !== 2 && i < steps.length - 1}<span class="arrow" aria-hidden="true"></span>{/if}
        {#if i === 2}<span class="arrow down" aria-hidden="true"></span>{/if}
      </li>
    {/each}
  </ol>
  <div class="fork" aria-hidden="true"><i class="stem"></i><i class="bar"></i><i class="drop a"></i><i class="drop b"></i><i class="drop c"></i></div>
  <ul class="ends">
    {#each ends as e (e.h)}
      <li class="end {e.tone}"><b>{e.h}</b><span>{e.p}</span></li>
    {/each}
  </ul>
</div>

<style>
  .flow { width: 100%; max-width: 620px; display: grid; }
  .flowsteps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); column-gap: 22px; }
  .step { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; column-gap: 8px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
  .step.last { border: 2px solid var(--blue); }
  .ico { display: grid; place-items: center; width: 22px; height: 22px; border: 1px solid var(--line); border-radius: 6px; background: var(--well); color: var(--muted); }
  .ico :global(svg) { width: 12px; height: 12px; }
  .txt { display: grid; gap: 2px; min-width: 0; }
  .txt b { font-size: 12.5px; }
  .txt span { font-size: 11.5px; overflow-wrap: anywhere; }
  .txt small { font-size: 11px; color: var(--muted); }

  /* An arrow to the next step: a line and a head (no glyphs, so nothing wraps). */
  .arrow { position: absolute; top: 18px; right: -22px; width: 22px; height: 2px; background: var(--line-strong); }
  .arrow::after { content: ""; position: absolute; right: 0; top: -4px; border: 5px solid transparent; border-left: 6px solid var(--line-strong); border-right: 0; }
  .arrow.down { display: none; }
  /* Row one ends at Writing: the flow turns back to Draft v1 under Ask. */
  .turn { grid-column: 1 / -1; position: relative; height: 26px; }
  .turn i { position: absolute; top: 0; bottom: 7px; left: calc(100% / 6); right: calc(100% / 6); border: 2px solid var(--line-strong); border-top: 0; border-left: 0; border-radius: 0 0 6px 0; }
  .turn::before { content: ""; position: absolute; top: 17px; left: calc(100% / 6 - 1px); width: 2px; height: 9px; background: var(--line-strong); }
  .turn::after { content: ""; position: absolute; bottom: -2px; left: calc(100% / 6 - 4px); border: 5px solid transparent; border-top: 6px solid var(--line-strong); border-bottom: 0; }
  .turn i::after { content: ""; position: absolute; bottom: -2px; left: -2px; width: 8px; height: 2px; background: var(--line-strong); }

  /* Review forks into the three decisions. */
  .fork { position: relative; height: 24px; }
  .fork i { position: absolute; background: var(--line-strong); }
  .stem { right: calc(100% / 6 - 1px); top: 0; width: 2px; height: 10px; }
  .bar { left: calc(100% / 6); right: calc(100% / 6 - 1px); top: 10px; height: 2px; }
  .drop { top: 10px; width: 2px; height: 14px; }
  .drop.a { left: calc(100% / 6 - 1px); }
  .drop.b { left: calc(50% - 1px); }
  .drop.c { left: calc(100% * 5 / 6 - 1px); }
  .ends { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); column-gap: 22px; }
  .end { display: grid; gap: 2px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; font-size: 11.5px; background: var(--surface); }
  .end b { font-size: 12.5px; }
  .end.good { border-color: var(--good-line); background: var(--good-bg); }
  .end.good b { color: var(--good); }
  .end.bad { border-color: var(--bad-line); background: var(--bad-bg); }
  .end.bad b { color: var(--bad); }

  /* Narrow: one step per row, the arrows run down. */
  @container (max-width: 520px) {
    .flowsteps { grid-template-columns: minmax(0, 1fr); row-gap: 14px; }
    .turn { display: none; }
    .arrow, .arrow.down { display: block; top: auto; bottom: -15px; right: auto; left: 20px; width: 2px; height: 14px; }
    .arrow::after { right: auto; left: -4px; top: auto; bottom: -1px; border: 5px solid transparent; border-top: 6px solid var(--line-strong); border-bottom: 0; }
    .fork { height: 14px; }
    .stem { left: 20px; right: auto; height: 14px; }
    .bar, .drop { display: none; }
    .ends { grid-template-columns: minmax(0, 1fr); row-gap: 6px; }
  }
</style>
