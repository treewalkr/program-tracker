<script lang="ts">
  import Icon from "$lib/ui/Icon.svelte";
  import "./planFig.css";

  /**
   * The review card for a sample block draft (v3, after a hand edit): four figures against
   * the last week of the live block, what changed against it and since v2, the checks,
   * "Plans to start" and the three decisions.
   */
  const quad = [
    { label: "Kept", value: 11, tone: "" },
    { label: "Added", value: 1, tone: "add" },
    { label: "Removed", value: 1, tone: "del" },
    { label: "Changed", value: 1, tone: "chg" },
  ];
  const changes = [
    { sign: "~", kind: "chg", body: "Back squat", rx: ["4 × 6", "5 × 5"], where: "Lower" },
    { sign: "+", kind: "add", body: "Front squat", rx: [null, "new 3 × 6"], where: "Lower" },
    { sign: "−", kind: "del", body: "Leg press", rx: [null, "removed 3 × 10"], where: "Lower" },
  ];
  const checks = [
    { tone: "ok", text: "3 exercise sessions — matches the member's 3/week" },
    { tone: "warn", text: "Push 14 > pull 10 sets", go: "Go to week 1" },
    { tone: "info", text: "42 working sets / week" },
    { tone: "warn", text: "Week 3: 1 to look at", go: "Go to week 3" },
  ];
</script>

<div class="gpf review pf-card">
  <div class="pf-head"><h4>Strength III</h4><span class="vtag">v3</span><span class="grow"></span><span class="pill warn">Not live</span></div>
  <p class="meta">v3 · edited by you · drafted by DeepSeek V4 Pro · built on “Strength II” + 8 weeks of logs</p>
  <div class="quad">
    {#each quad as q (q.label)}<div class={q.tone}><b>{q.value}</b><span>{q.label}</span></div>{/each}
  </div>

  <section>
    <h5>Week 1 against the last week of “Strength II” <span class="cnt">3 changes</span></h5>
    {#each changes as c (c.body)}
      <div class="drow">
        <span class="sign {c.kind}">{c.sign}</span>
        <span class="what"><b>{c.body}</b> · {#if c.rx[0]}<s>{c.rx[0]}</s>{" → "}{/if}{c.rx[1]}</span>
        <span class="where">{c.where}</span>
      </div>
    {/each}
  </section>

  <section>
    <h5>Since v2 <span class="cnt">1 change</span></h5>
    <div class="drow">
      <span class="sign chg">~</span>
      <span class="what"><b>Romanian deadlift</b> · <s>4 × 8</s>{" → "}3 × 8</span>
      <span class="where">Lower</span>
    </div>
    <p class="src">Edited by hand — no AI call. <span class="pf-link">Show them in the draft</span> · <span class="pf-link">Compare</span></p>
  </section>

  <section>
    <h5>Checks <span class="cnt">2 to look at · week 1</span></h5>
    <ul class="chks">
      {#each checks as c (c.text)}
        <li class={c.tone}>
          {#if c.tone === "ok"}<span class="ic ok"><Icon name="check" /></span>{:else if c.tone === "warn"}<b class="ic bang">!</b>{:else}<span class="ic"><i class="dot"></i></span>{/if}
          <span>{c.text}</span>
          {#if c.go}<span class="pf-link">{c.go}</span>{/if}
        </li>
      {/each}
    </ul>
  </section>

  <section class="when">
    <span class="lbl">Plans to start</span>
    <span class="field">Mon 28 Dec</span>
    <p class="hint">Live as soon as you approve. Week 1 starts Mon 28 Dec. “Strength II” moves to the archive now.</p>
  </section>
  <div class="foot">
    <span class="pf-btn ghost danger">Reject</span>
    <span class="pf-btn ghost">Save as draft</span>
    <span class="pf-btn primary">Approve</span>
  </div>
</div>

<style>
  .review { width: 100%; max-width: 460px; overflow: hidden; }
  .vtag { padding: 1px 7px; border: 1px solid var(--line); border-radius: 99px; font: 500 11px/1.4 var(--font-mono); color: var(--muted); }
  .meta { padding: 7px 12px 9px !important; font-size: 11px; color: var(--muted); }
  .quad { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 1px solid var(--line-soft); border-bottom: 1px solid var(--line); }
  .quad div { display: grid; justify-items: center; gap: 1px; padding: 7px 4px; }
  .quad div + div { border-left: 1px solid var(--line-soft); }
  .quad b { font: 600 15px/1.1 var(--font-mono); }
  .quad span { font-size: 10.5px; color: var(--muted); }
  .quad .add b { color: var(--good); }
  .quad .del b { color: var(--bad); }
  .quad .chg b { color: var(--warn); }

  section { padding: 9px 12px; border-bottom: 1px solid var(--line-soft); display: grid; gap: 5px; }
  h5 { margin: 0 0 2px; font: 600 11.5px/1.35 var(--font-ui); }
  .cnt { font-weight: 400; color: var(--muted); }
  .drow { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; gap: 6px; align-items: baseline; font-size: 11.5px; }
  .sign { display: grid; place-items: center; width: 16px; height: 16px; border-radius: 4px; font: 700 11px/1 var(--font-mono); }
  .sign.add { color: var(--good); background: var(--good-bg); }
  .sign.del { color: var(--bad); background: var(--bad-bg); }
  .sign.chg { color: var(--warn); background: var(--warn-bg); }
  .what s { color: var(--muted); }
  .where { font-size: 10.5px; color: var(--muted); }
  .src { font-size: 11px; color: var(--muted); }

  .chks { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
  .chks li { display: grid; grid-template-columns: 14px minmax(0, 1fr); align-items: start; gap: 2px 6px; font-size: 11.5px; line-height: 1.35; }
  .chks li .pf-link { grid-column: 2; justify-self: start; }
  .chks li .ic { margin-top: 1px; }
  .ic { flex: none; display: grid; place-items: center; width: 14px; height: 14px; }
  .ic :global(svg) { width: 12px; height: 12px; }
  .ic.ok { color: var(--good); }
  .bang { border-radius: 50%; background: var(--warn-bg); color: var(--warn); font: 700 10px/1 var(--font-mono); }
  .dot { width: 5px; height: 5px; border-radius: 50%; background: var(--line-strong); }
  .chks li.warn { padding: 3px 6px; margin: 0 -6px; border-radius: 5px; background: var(--warn-bg); }

  .when { justify-items: start; }
  .lbl { font: 500 11.5px/1.2 var(--font-ui); }
  .field { min-height: 26px; padding: 4px 9px; border: 1px solid var(--line); border-radius: 6px; font-size: 11.5px; }
  .hint { font-size: 11px; color: var(--muted); }
  .foot { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 6px; padding: 9px 12px; background: var(--well); }
  .foot .pf-btn { height: 26px; font-size: 12px; padding: 0 10px; }
</style>
