<script lang="ts">
  import Icon from "$lib/ui/Icon.svelte";
  import "./planFig.css";

  /**
   * A live program open in the program panel beside the chat (sample member):
   * the Programs picker that opened it, the week tabs with dates and logs, the
   * block's direction, Fill remaining weeks with AI, the ⋯ menu and the save bar.
   */
  const programs = [
    { name: "Strength II", sub: "Live · W3 of 6", on: true },
    { name: "Strength III", sub: "Draft · not active", on: false },
    { name: "Accumulation", sub: "Archived · 14 Sep–25 Oct", on: false },
  ];
  const tabs = [
    { w: "W1", d: "16–22 Nov", logged: 3, state: "past" },
    { w: "W2", d: "23–29 Nov", logged: 3, state: "past" },
    { w: "W3", d: "30 Nov–6 Dec", logged: 1, state: "now" },
    { w: "W4", d: "7–13 Dec", logged: 0, state: "" },
  ];
  const menu = ["Add a week", "Remove week 3", "Mark as an example…", "Delete program…"];
</script>

<div class="gpf panelfig">
  <div class="chat">
    <div class="head">
      <b>Maya Lim</b>
      <span class="pick"><Icon name="layers" />Programs <span class="mono">3</span><Icon name="chevron" /></span>
    </div>
    <ul class="list">
      {#each programs as p (p.name)}
        <li class:on={p.on}><b>{p.name}</b><span class="muted">{p.sub}</span>{#if p.on}<Icon name="check" />{/if}</li>
      {/each}
      <li class="foot muted">Opens in the program panel beside the chat.</li>
    </ul>
    <p class="menu-h"><span class="dots">⋯</span>Program options</p>
    <ul class="menu">
      {#each menu as m (m)}<li class:danger={m.startsWith("Delete") || m.startsWith("Remove")}>{m}</li>{/each}
    </ul>
  </div>

  <div class="pnl pf-card">
    <div class="top">
      <b>Strength II</b><span class="pill good">Live</span>
      <span class="grow"></span>
      <span class="pf-btn ghost more">⋯</span>
      <span class="pf-btn"><Icon name="pencil" />Edit</span>
      <span class="ic"><Icon name="x" /></span>
    </div>
    <p class="psub">v3 · Week 1 started Mon 16 Nov · now W3 <span class="pf-link">Change</span></p>
    <div class="ftabs">
      {#each tabs as t (t.w)}
        <span class="tab {t.state}"><b>{t.w}</b><small>{t.d}</small>{#if t.logged}<i><Icon name="check" />{t.logged}</i>{/if}{#if t.state === "now"}<em>now</em>{/if}</span>
      {/each}
    </div>
    <div class="body">
      <div class="pdir">
        <span class="lbl">Direction</span>
        <span class="field">Squat focus, double progression on the accessories</span>
        <span class="hint">Every weekly draft follows this direction until you change it.</span>
      </div>
      <div class="tools">
        <span class="seg"><span class="on">Same every week</span><span>A/B weeks</span></span>
        <span class="pf-btn ghost">Fill remaining weeks with AI</span>
      </div>
    </div>
    <div class="dock">
      <span><b>2 unsaved edits</b> <span class="muted">Saving makes v4 and updates Maya's portal.</span></span>
      <span class="acts"><span class="pf-btn ghost">Discard</span><span class="pf-btn primary">Save changes</span></span>
    </div>
    <div class="foot2"><span class="muted">Live · Maya sees it in the portal</span><span class="pf-link">More on the program page</span></div>
  </div>
</div>

<style>
  .panelfig { width: 100%; max-width: 640px; display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.4fr); gap: 12px; align-items: start; }
  .chat { display: grid; gap: 6px; }
  .head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-bottom: 6px; border-bottom: 1px solid var(--line-soft); }
  .pick { display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; border: 1px solid var(--blue); border-radius: 6px; background: var(--surface); font-size: 11px; box-shadow: 0 0 0 2px var(--focus-ring); }
  .pick :global(svg) { width: 11px; height: 11px; }
  .list { list-style: none; margin: 0; padding: 4px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow-overlay); }
  .list li { position: relative; display: grid; padding: 5px 22px 5px 7px; border-radius: 5px; font-size: 11.5px; }
  .list li span { font-size: 10.5px; }
  .list li.on { background: var(--active); }
  .list li :global(svg) { position: absolute; right: 6px; top: 9px; width: 11px; height: 11px; }
  .list .foot { padding-right: 7px; border-top: 1px solid var(--line-soft); border-radius: 0; margin-top: 3px; padding-top: 6px; }

  .pnl { overflow: hidden; }
  .top { position: relative; display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--line-soft); }
  .top > b { font-size: 13px; }
  .top :global(svg) { width: 11px; height: 11px; }
  .ic { display: grid; place-items: center; width: 18px; height: 18px; color: var(--muted); }
  .more { box-shadow: 0 0 0 2px var(--focus-ring); border: 1px solid var(--blue); }
  .menu-h { display: flex; align-items: center; gap: 6px; margin-top: 6px !important; font: 600 11px/1.2 var(--font-ui); color: var(--muted); }
  .dots { display: grid; place-items: center; width: 22px; height: 20px; border: 1px solid var(--blue); border-radius: 5px; color: var(--ink); box-shadow: 0 0 0 2px var(--focus-ring); }
  .menu { list-style: none; margin: 0; padding: 4px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
  .menu li { padding: 5px 8px; font-size: 11.5px; border-radius: 4px; }
  .menu li.danger { color: var(--bad); }
  .psub { padding: 6px 10px 0 !important; font-size: 11px; color: var(--muted); }
  .ftabs { display: flex; gap: 2px; padding: 6px 8px 0; border-bottom: 1px solid var(--line-soft); overflow: hidden; }
  .tab { display: grid; justify-items: start; gap: 1px; padding: 4px 6px 6px; font-size: 10px; color: var(--muted); }
  .tab b { font: 600 11px/1 var(--font-mono); color: var(--ink); }
  .tab small { font-size: 9.5px; white-space: nowrap; }
  .tab i { display: inline-flex; align-items: center; gap: 2px; font-style: normal; color: var(--good); }
  .tab i :global(svg) { width: 9px; height: 9px; }
  .tab em { font-style: normal; font-weight: 600; color: var(--blue); }
  .tab.past b, .tab.past small { color: var(--faint); }
  .tab.now { box-shadow: inset 0 -2px 0 var(--tab-on); }
  .body { display: grid; gap: 8px; padding: 10px; }
  .pdir { display: grid; gap: 4px; }
  .lbl { font: 500 11.5px/1.2 var(--font-ui); }
  .field { padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; font-size: 11.5px; }
  .hint { font-size: 10.5px; color: var(--muted); }
  .tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
  .seg { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; font-size: 10.5px; }
  .seg span { padding: 3px 7px; }
  .seg span + span { border-left: 1px solid var(--line); }
  .seg .on { background: var(--hover-ink); color: var(--on-ink); }
  .dock { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; margin: 0 10px 8px; padding: 7px 9px; border: 1px solid var(--line); border-radius: 6px; background: var(--well); font-size: 11px; }
  .acts { display: inline-flex; gap: 4px; }
  .foot2 { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; padding: 7px 10px; border-top: 1px solid var(--line-soft); font-size: 11px; }

  @container (max-width: 560px) {
    .panelfig { grid-template-columns: minmax(0, 1fr); }
  }
</style>
