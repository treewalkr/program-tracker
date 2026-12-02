<script lang="ts">
  import Icon from "$lib/ui/Icon.svelte";
  import { i18n } from "$lib/portal/i18n.svelte";
  import PhoneFrame from "./PhoneFrame.svelte";
  import "./planFig.css";

  /**
   * The plan chat on a phone, in three screens (sample member): the chat with the
   * Draft button in the header, the draft as a sheet over it with Hide draft, and
   * the header's ⋯ menu, where Programs moves while the Draft button shows.
   * Only the captions are the guide's own words; the screens copy the app, so they stay English.
   */
  const t = {
    en: { chat: "The chat", sheet: "The draft, as a sheet", menu: "The ⋯ menu" },
    th: { chat: "แชท", sheet: "ร่างที่เปิดทับแชท", menu: "เมนู ⋯" },
  } as const;
  const l = $derived(t[i18n.locale]);
</script>

{#snippet bar(open = false)}
  <div class="bar">
    <span class="ib"><Icon name="comment" /></span>
    <b>Maya</b><Icon name="chevron" />
    <span class="grow"></span>
    <span class="pf-btn"><Icon name="sidebar" />v2</span>
    <span class="ib" class:on={open}>⋯</span>
  </div>
{/snippet}

<div class="gpf phones">
  <div class="shot">
    <p class="cap"><span class="pf-badge">1</span>{l.chat}</p>
    <PhoneFrame height={430}>
      {@render bar()}
      <div class="pf-pin"><i class="pf-lamp"></i><span class="pt"><b>Draft v2 ready</b><small>Maya's next block is waiting for your review.</small></span><span class="pf-btn">Review</span></div>
      <div class="thread">
        <div class="pf-you">Plan Maya's next block</div>
        <div class="pf-ai">
          <span class="pf-mark"><Icon name="sparkle" /></span>
          <div class="dcard">
            <b>Strength III</b><span class="muted">6 weeks · 3 sessions · v2</span>
            <div class="pf-weeks">{#each [1, 2, 3, 4, 5, 6] as w (w)}<span class="pf-wk"><i></i>W{w}</span>{/each}</div>
            <span class="pf-link">Open <Icon name="arrow-right" /></span>
          </div>
        </div>
      </div>
      <div class="box"><span class="muted">Ask about the draft, or describe a change</span><span class="send"><Icon name="arrow-up" /></span></div>
    </PhoneFrame>
  </div>

  <div class="shot">
    <p class="cap"><span class="pf-badge">2</span>{l.sheet}</p>
    <PhoneFrame height={430}>
      <div class="sheet-h"><b>Strength III</b><span class="pf-btn">v2</span><span class="grow"></span><span class="pf-btn">Edit</span><span class="pf-btn hide"><Icon name="sidebar" />Hide draft</span></div>
      <div class="ftabs"><span>Plan</span><span class="on">W1</span><span>W2</span><span>W3</span><span>W4</span></div>
      <div class="sess">
        <p class="sess-h">Session 1 · Lower</p>
        <p class="ex"><span class="k">A</span>Back squat<span class="grow"></span><span class="pf-cell">5×5</span></p>
        <p class="ex"><span class="k">B</span>Front squat<span class="grow"></span><span class="pf-cell">3×6</span></p>
        <p class="ex"><span class="k">C</span>Romanian deadlift<span class="grow"></span><span class="pf-cell">4×8</span></p>
      </div>
      <div class="sess">
        <p class="sess-h">Session 2 · Upper</p>
        <p class="ex"><span class="k">A</span>Bench press<span class="grow"></span><span class="pf-cell">4×6</span></p>
      </div>
      <div class="sheet-f"><span class="muted">All 6 weeks ready</span><span class="pf-btn primary">Review &amp; approve</span></div>
    </PhoneFrame>
  </div>

  <div class="shot">
    <p class="cap"><span class="pf-badge">3</span>{l.menu}</p>
    <PhoneFrame height={430}>
      {@render bar(true)}
      <ul class="menu">
        <li><Icon name="layers" /><span>Programs (3)…</span></li>
        <li><span class="sp"></span><span>Clear chat<small>Removes the messages. The draft, programs and rules stay.</small></span></li>
      </ul>
      <div class="thread dim">
        <div class="pf-you">Plan Maya's next block</div>
      </div>
    </PhoneFrame>
  </div>
</div>

<style>
  .phones { width: 100%; display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
  .shot { display: grid; justify-items: center; gap: 6px; }
  .cap { display: flex; align-items: center; gap: 6px; font: 600 12px/1.3 var(--font-ui); }
  /* From 442px the phones show at 0.8 (two or three to a row); below that they stack at full size.
     The frame's own shrink is turned off here so the zooms don't multiply. Every text in a phone
     is 11.5px or more, so nothing renders under 9px at 0.8. */
  @container (min-width: 442px) { .shot { zoom: 0.8; } .shot :global(.phone) { zoom: 1; } .cap { font-size: 15px; } }

  .bar { display: flex; align-items: center; gap: 5px; padding-bottom: 8px; margin-bottom: 8px; border-bottom: 1px solid var(--line-soft); font-size: 13px; }
  .bar :global(svg) { width: 12px; height: 12px; }
  .ib { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 6px; color: var(--muted); }
  .ib.on { background: var(--active); color: var(--ink); box-shadow: 0 0 0 2px var(--blue); }
  .pf-pin { margin-bottom: 10px; align-items: flex-start; }
  .pf-pin .pf-lamp { margin-top: 4px; }
  .pt { display: grid; gap: 1px; min-width: 0; }
  .pt small { font-size: 11.5px; color: var(--muted); }
  .thread { display: flex; flex-direction: column; gap: 10px; }
  /* the chat behind the open menu, dimmed with colour (not opacity) so it still reads at 4.5:1 */
  .thread.dim { margin-top: 10px; }
  .thread.dim .pf-you { color: var(--muted); background: var(--surface); border-color: var(--line-soft); }
  .dcard { display: grid; gap: 5px; justify-items: start; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; }
  .dcard .muted { font-size: 11.5px; }
  .dcard .pf-wk { font-size: 11.5px; }
  .pf-link { display: inline-flex; align-items: center; gap: 3px; }
  .pf-link :global(svg) { width: 11px; height: 11px; }
  .box { position: absolute; left: 12px; right: 12px; bottom: 12px; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 9px 9px 9px 11px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); font-size: 11.5px; }
  .send { flex: none; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: var(--hover-ink); color: var(--on-ink); }
  .send :global(svg) { width: 11px; height: 11px; }

  .sheet-h { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; padding-bottom: 8px; }
  .sheet-h b { font-size: 13px; }
  .hide { box-shadow: 0 0 0 2px var(--blue); }
  .sheet-h :global(svg) { width: 11px; height: 11px; }
  .ftabs { display: flex; gap: 2px; margin-bottom: 8px; border-bottom: 1px solid var(--line-soft); font: 500 11.5px/1 var(--font-mono); color: var(--muted); }
  .ftabs span { padding: 6px 6px 7px; }
  .ftabs .on { color: var(--ink); box-shadow: inset 0 -2px 0 var(--tab-on); }
  .sess { margin-bottom: 8px; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
  .sess-h { padding: 5px 8px; background: var(--well); border-bottom: 1px solid var(--line-soft); font-weight: 600; font-size: 11.5px; }
  .ex { display: flex; align-items: center; gap: 6px; padding: 5px 8px; font-size: 11.5px; }
  .ex + .ex { border-top: 1px solid var(--line-soft); }
  .k { display: grid; place-items: center; width: 18px; height: 18px; border: 1px solid var(--line); border-radius: 4px; font: 600 11.5px/1 var(--font-mono); }
  .sheet-f { position: absolute; left: 0; right: 0; bottom: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 9px 12px 12px; border-top: 1px solid var(--line); background: var(--surface); font-size: 11.5px; }

  .menu { position: relative; z-index: 1; list-style: none; margin: -4px 0 0 auto; padding: 4px; width: 88%; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow-overlay); }
  .menu li { display: flex; gap: 8px; align-items: flex-start; padding: 7px 8px; border-radius: 5px; font-size: 12.5px; }
  .menu li:first-child { background: var(--active); }
  .menu li + li { border-top: 1px solid var(--line-soft); }
  .menu li span:last-child { display: grid; gap: 2px; }
  .menu small { font-size: 11.5px; color: var(--muted); }
  .menu :global(svg) { width: 13px; height: 13px; margin-top: 1px; color: var(--muted); }
  .sp { width: 13px; flex: none; }
  .phones :global(.pf-btn) { font-size: 11.5px; }
  .phones :global(.pf-cell) { font-size: 11.5px; }
  .cap .pf-badge { width: 20px; height: 20px; font-size: 12px; }
</style>
