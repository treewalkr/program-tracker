<script lang="ts">
  import Icon from "$lib/ui/Icon.svelte";
  import "./planFig.css";

  /**
   * The plan chat at a glance: the member list, the chat and the draft canvas,
   * with numbered callouts and their legend (sample members and draft).
   */
  const members = [
    { name: "Maya Lim", line: "Block draft v2 · not approved", dot: "amber", on: true },
    { name: "Boon Chaiyaporn", line: "First block · not started", dot: "", on: false },
    { name: "Nok Saetang", line: "Strength II · week 3 of 6", dot: "green", on: false },
  ];
  const legend = [
    ["Members", "Needs a plan first. Each row says where that member stands."],
    ["The header", "The member, *Programs*, the Draft button and ⋯ (*Clear chat*)."],
    ["The pin", "Where things stand now: writing, ready to review, or live."],
    ["The conversation", "Your messages, answers, briefs, draft cards and decisions."],
    ["The message box", "With the model menu, and *Paste notes*."],
    ["The draft", "Versions, *Undo*, *Edit*, week tabs and *Review & approve*."],
  ];
  const em = (s: string) => s.split("*").map((part, i) => ({ part, em: i % 2 === 1 }));
</script>

<div class="gpf screen">
  <div class="app">
    <div class="col side">
      <span class="pf-badge n">1</span>
      <div class="side-h"><b>Plan</b><span class="pf-btn"><Icon name="pencil" />New chat</span></div>
      <div class="search"><Icon name="search" />Search chats</div>
      <p class="grp">Needs a plan</p>
      {#each members as m (m.name)}
        {#if m.dot === "green"}<p class="grp">On a live block</p>{/if}
        <div class="row" class:on={m.on}>
          <span class="av">{m.name.split(" ").map((w) => w[0]).join("")}</span>
          <span class="who"><b>{m.name}</b><span class="muted">{m.line}</span></span>
          {#if m.dot}<i class="dot {m.dot}"></i>{/if}
        </div>
      {/each}
    </div>

    <div class="col chat">
      <div class="head">
        <span class="pf-badge n">2</span>
        <b class="nm">Maya Lim</b>
        <span class="pf-btn ghost pk"><Icon name="layers" />3</span>
        <span class="grow"></span>
        <span class="pf-btn"><Icon name="sidebar" />Hide draft</span>
        <span class="pf-btn ghost">⋯</span>
      </div>
      <div class="pin-w">
        <span class="pf-badge n">3</span>
        <div class="pf-pin"><i class="pf-lamp"></i><b>Draft v2 ready</b><span class="grow"></span><span class="pf-btn">Review</span></div>
      </div>
      <div class="thread">
        <span class="pf-badge n">4</span>
        <div class="pf-you">Lighter squats in week 3, please</div>
        <div class="pf-ai">
          <span class="pf-mark"><Icon name="sparkle" /></span>
          <div class="ai">
            <p>Built v2: week 3 squats drop to 3 × 5 at RPE 7.</p>
            <span class="pf-btn"><Icon name="layers" />Open v2</span>
          </div>
        </div>
      </div>
      <div class="box">
        <span class="pf-badge n">5</span>
        <p class="muted">Ask about the draft, or describe a change</p>
        <div class="box-f"><span class="muted">DeepSeek Flash · Max</span><span class="grow"></span><span class="send"><Icon name="arrow-up" /></span></div>
      </div>
    </div>

    <div class="col canvas">
      <span class="pf-badge n">6</span>
      <div class="cv-h"><b>Strength III</b><span class="pf-btn">v2</span></div>
      <div class="cv-acts"><span class="pf-btn">Undo</span><span class="pf-btn"><Icon name="pencil" />Edit</span><span class="grow"></span><span class="x"><Icon name="x" /></span></div>
      <div class="ftabs"><span>Plan</span><span class="on">W1</span><span>W2</span><span>W3</span><span>W4</span></div>
      <div class="sess">
        <p class="sess-h">Session 1 · Lower</p>
        <p class="ex"><span class="k">A</span>Back squat<span class="grow"></span><span class="mono muted">4×6</span></p>
        <p class="ex"><span class="k">B</span>Romanian deadlift<span class="grow"></span><span class="mono muted">3×8</span></p>
      </div>
      <div class="cv-f"><span class="muted">All 6 weeks ready</span><span class="pf-btn primary">Review &amp; approve</span></div>
    </div>
  </div>

  <ol class="legend">
    {#each legend as [h, p], i (h)}
      <li><span class="pf-badge">{i + 1}</span><span><b>{h}.</b> {#each em(p) as s, j (j)}{#if s.em}<em>{s.part}</em>{:else}{s.part}{/if}{/each}</span></li>
    {/each}
  </ol>
</div>

<style>
  .screen { width: 100%; max-width: 680px; display: grid; gap: 12px; }
  .app { display: grid; grid-template-columns: 0.8fr 1.4fr 1fr; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); overflow: hidden; }
  .col { position: relative; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 10px 8px; }
  .col + .col { border-left: 1px solid var(--line); }
  .n { position: absolute; z-index: 1; }
  .side { background: var(--well); }
  .side > .n { top: 6px; right: 6px; }
  .side-h { display: flex; align-items: center; justify-content: space-between; gap: 4px; padding-right: 20px; }
  .search { display: flex; align-items: center; gap: 4px; color: var(--muted); font-size: 11px; }
  .search :global(svg) { width: 11px; height: 11px; }
  .grp { margin-top: 4px !important; font: 600 10.5px/1.2 var(--font-ui); color: var(--muted); }
  .row { display: flex; align-items: center; gap: 6px; padding: 5px 6px; border-radius: 6px; }
  .row.on { background: var(--active); }
  .av { flex: none; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--avatar-bg); font: 600 9px/1 var(--font-ui); color: var(--muted); }
  .who { display: grid; min-width: 0; }
  .who b { font-weight: 600; font-size: 11.5px; }
  .who span { font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { flex: none; width: 7px; height: 7px; border-radius: 50%; margin-left: auto; }
  .dot.amber { background: var(--lamp-amber); }
  .dot.green { background: var(--good); }

  .chat { padding-top: 6px; }
  .head { position: relative; display: flex; align-items: center; gap: 4px; padding: 0 0 6px 22px; border-bottom: 1px solid var(--line-soft); }
  .head > .n { left: 0; top: 2px; }
  .head :global(svg) { width: 11px; height: 11px; }
  .pin-w, .thread, .box { position: relative; padding-left: 22px; }
  .pin-w > .n, .thread > .n, .box > .n { left: 0; top: 4px; }
  .thread { display: flex; flex-direction: column; gap: 8px; flex: 1; }
  .ai { display: grid; gap: 6px; justify-items: start; }
  .box { margin-left: 22px; padding: 8px 8px 6px; border: 1px solid var(--line); border-radius: 10px; display: grid; gap: 10px; font-size: 11px; }
  .box > .n { left: -22px; }
  .box-f { display: flex; align-items: center; gap: 4px; font-size: 10.5px; }
  .send { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--hover-ink); color: var(--on-ink); }
  .send :global(svg) { width: 11px; height: 11px; }

  .canvas > .n { top: 6px; right: 6px; }
  .cv-h { display: flex; align-items: center; gap: 6px; padding-right: 22px; min-width: 0; }
  .cv-h b { white-space: nowrap; }
  .cv-acts { display: flex; align-items: center; gap: 4px; }
  .cv-acts :global(svg) { width: 11px; height: 11px; }
  .x { display: grid; place-items: center; color: var(--muted); }
  .nm { white-space: nowrap; }
  .pk { padding: 0 4px; }
  .head .pf-btn.ghost:last-child { padding: 0 3px; }
  .ftabs { display: flex; gap: 2px; border-bottom: 1px solid var(--line-soft); font: 500 10.5px/1 var(--font-mono); color: var(--muted); }
  .ftabs span { padding: 5px 5px 6px; }
  .ftabs .on { color: var(--ink); box-shadow: inset 0 -2px 0 var(--tab-on); }
  .sess { border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
  .sess-h { padding: 5px 7px; background: var(--well); border-bottom: 1px solid var(--line-soft); font-weight: 600; font-size: 11px; }
  .ex { display: flex; align-items: center; gap: 6px; padding: 5px 7px; font-size: 11px; }
  .ex + .ex { border-top: 1px solid var(--line-soft); }
  .k { display: grid; place-items: center; width: 16px; height: 16px; border: 1px solid var(--line); border-radius: 4px; font: 600 9.5px/1 var(--font-mono); }
  .cv-f { margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; padding-top: 6px; border-top: 1px solid var(--line-soft); font-size: 10.5px; }

  .legend { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 16px; font-size: 12.5px; line-height: 1.45; }
  .legend li { display: flex; gap: 8px; align-items: baseline; }
  .legend .pf-badge { transform: translateY(3px); }
  .legend em { font-style: normal; font-weight: 500; }

  /* Narrow: the three columns stack, as the screen itself folds the member list into a drawer. */
  @container (max-width: 560px) {
    .app { grid-template-columns: minmax(0, 1fr); }
    .col + .col { border-left: 0; border-top: 1px solid var(--line); }
    .side .row:not(.on), .side .grp, .search { display: none; }
    .legend { grid-template-columns: minmax(0, 1fr); }
  }
</style>
