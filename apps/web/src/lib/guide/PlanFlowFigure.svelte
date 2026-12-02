<script lang="ts">
  import Icon, { type IconName } from "$lib/ui/Icon.svelte";
  import { i18n } from "$lib/portal/i18n.svelte";
  import "./planFig.css";

  /**
   * The life of a draft: ask → brief → writing → draft → review, then one of three
   * decisions. Changing the draft is an optional loop beside it: ask in the chat or
   * edit by hand, and each change comes back as the next version. Steps run across
   * on a wide screen and down on a narrow one.
   */
  // Box text is the guide's own words; button and menu names in it (Approve, Draft 6 weeks,
  // Cancel, Build, Edit, Undo, Activate now, Draft again) and the member's message stay English.
  // \u2060 / \u00a0 keep "ผลเช็ก" and "v2, v3…" on one line.
  // A line with an app name is split into parts: odd parts are the app's words, set in bold.
  const t = {
    en: {
      ask: ["Ask", "a brief opens"],
      brief: ["Brief", "Weeks, start, focus, scheme, rules", "press Draft 6 weeks"],
      writing: ["Writing", "The pin shows it, with Cancel", "a few minutes · you can leave"],
      draft: ["Draft v1", "Opens beside the chat", "read it week by week"],
      review: ["Review", "Figures, changes, checks", "then decide"],
      change: "Change it",
      optional: "optional",
      viaChat: ["Ask in the chat: ", "Build", " makes v2, v3…"],
      byHand: ["Or ", "Edit", " by hand, with ", "Undo", ""],
      ends: [
        "Live now. The old block is archived.",
        "Not live yet. Activate now when the old block ends.",
        "Say why. Draft again reopens the brief.",
      ],
    },
    th: {
      ask: ["ถาม", "บรีฟจะเปิดขึ้นมา"],
      brief: ["บรีฟ", "จำนวนสัปดาห์ วันเริ่ม โฟกัส progression และกฎ", "กด Draft 6 weeks"],
      writing: ["กำลังเขียน", "แถบปักหมุดบอกสถานะ มีปุ่ม Cancel", "ไม่กี่นาที · ออกจากหน้านี้ได้"],
      draft: ["ร่าง v1", "เปิดอยู่ข้างแชท", "อ่านทีละสัปดาห์"],
      review: ["ตรวจ", "ตัวเลข ส่วนที่เปลี่ยน และผล\u2060เช็ก", "แล้วค่อยตัดสินใจ"],
      change: "แก้ร่าง",
      optional: "ไม่บังคับ",
      viaChat: ["สั่งในแชท กด ", "Build", " แล้วได้ v2,\u00a0v3…"],
      byHand: ["หรือกด ", "Edit", " แก้เอง ย้อนได้ด้วย ", "Undo", ""],
      ends: [
        "ใช้งานทันที บล็อกเดิมเก็บเข้าคลัง",
        "ยังไม่ใช้งาน พอบล็อกเดิมจบค่อยกด Activate now",
        "ใส่เหตุผล กด Draft again แล้วบรีฟจะเปิดอีกรอบ",
      ],
    },
  } as const;
  const l = $derived(t[i18n.locale]);
  const ends = $derived([
    { h: "Approve", p: l.ends[0], tone: "good" },
    { h: "Save as draft", p: l.ends[1], tone: "neutral" },
    { h: "Reject", p: l.ends[2], tone: "bad" },
  ] as const);
</script>

{#snippet parts(p: readonly string[])}{#each p as bit, i (i)}{#if i % 2}<em>{bit}</em>{:else}{bit}{/if}{/each}{/snippet}

{#snippet step(h: string, p: string, sub: string, icon: IconName, cls: string, arrow: "" | "right" | "down")}
  <div class="step {cls}">
    <span class="ico"><Icon name={icon} /></span>
    <span class="txt"><b>{h}</b><span>{p}</span><small>{sub}</small></span>
    {#if arrow}<span class="arrow {arrow}" aria-hidden="true"></span>{/if}
  </div>
{/snippet}

<div class="gpf flow">
  {@render step(l.ask[0], "“Plan Maya's next block”", l.ask[1], "comment", "s-ask", "right")}
  {@render step(l.brief[0], l.brief[1], l.brief[2], "list-check", "s-brief", "right")}
  {@render step(l.writing[0], l.writing[1], l.writing[2], "timer", "s-writing", "down")}
  <div class="turn" aria-hidden="true"><i></i></div>
  {@render step(l.draft[0], l.draft[1], l.draft[2], "layers", "s-draft", "right")}

  <div class="loopar" aria-hidden="true"><i class="dn"></i><i class="up"></i></div>
  <div class="loop">
    <b>{l.change} <span class="opt">{l.optional}</span></b>
    <span>{@render parts(l.viaChat)}</span>
    <span>{@render parts(l.byHand)}</span>
  </div>

  {@render step(l.review[0], l.review[1], l.review[2], "check", "s-review", "")}
  <div class="stem" aria-hidden="true"></div>
  <div class="fork" aria-hidden="true"><i class="bar"></i><i class="drop a"></i><i class="drop b"></i><i class="drop c"></i></div>
  <ul class="ends">
    {#each ends as e (e.h)}
      <li class="end {e.tone}"><b>{e.h}</b><span>{e.p}</span></li>
    {/each}
  </ul>
</div>

<style>
  .flow { width: 100%; max-width: 620px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); column-gap: 22px; }
  .step { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; column-gap: 8px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
  .s-ask { grid-area: 1 / 1; }
  .s-brief { grid-area: 1 / 2; }
  .s-writing { grid-area: 1 / 3; }
  .s-draft { grid-area: 3 / 1; }
  .s-review { grid-area: 3 / 2; border: 2px solid var(--blue); }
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
  /* Row one ends at Writing: the flow turns back to the draft under Ask. */
  .turn { grid-area: 2 / 1 / 3 / -1; position: relative; height: 26px; }
  .turn i { position: absolute; top: 0; bottom: 7px; left: calc(100% / 6); right: calc(100% / 6); border: 2px solid var(--line-strong); border-top: 0; border-left: 0; border-radius: 0 0 6px 0; }
  .turn::before { content: ""; position: absolute; top: 17px; left: calc(100% / 6 - 1px); width: 2px; height: 9px; background: var(--line-strong); }
  .turn::after { content: ""; position: absolute; bottom: -2px; left: calc(100% / 6 - 4px); border: 5px solid transparent; border-top: 6px solid var(--line-strong); border-bottom: 0; }
  .turn i::after { content: ""; position: absolute; bottom: -2px; left: -2px; width: 8px; height: 2px; background: var(--line-strong); }

  /* The optional loop under the draft: down into "Change it", back up as the next version. */
  .loopar { grid-area: 4 / 1; position: relative; height: 26px; }
  .loopar i { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--blue); }
  .loopar .dn { left: 30%; }
  .loopar .up { left: 70%; }
  .loopar .dn::after, .loopar .up::after { content: ""; position: absolute; left: -4px; border: 5px solid transparent; }
  .loopar .dn::after { bottom: -1px; border-top: 6px solid var(--blue); border-bottom: 0; }
  .loopar .up::after { top: -1px; border-bottom: 6px solid var(--blue); border-top: 0; }
  .loop { grid-area: 5 / 1; display: grid; gap: 2px; padding: 7px 10px; border: 1px dashed var(--blue); border-radius: 8px; background: color-mix(in srgb, var(--blue) 6%, var(--surface)); font-size: 11.5px; }
  .loop b { font-size: 12.5px; }
  .loop em { font-style: normal; font-weight: 600; }
  .opt { margin-left: 4px; font: 500 11px/1 var(--font-ui); color: var(--muted); }

  /* Review forks into the three decisions; its stem runs down beside the loop. */
  .stem { grid-area: 4 / 2 / 6 / 3; justify-self: center; width: 2px; background: var(--line-strong); }
  .fork { grid-area: 6 / 1 / 7 / -1; position: relative; height: 24px; }
  .fork i { position: absolute; background: var(--line-strong); }
  .bar { left: calc(100% / 6); right: calc(100% / 6 - 1px); top: 10px; height: 2px; }
  .bar::before { content: ""; position: absolute; left: calc(50% - 1px); top: -10px; width: 2px; height: 10px; background: var(--line-strong); }
  .drop { top: 10px; width: 2px; height: 14px; }
  .drop.a { left: calc(100% / 6 - 1px); }
  .drop.b { left: calc(50% - 1px); }
  .drop.c { left: calc(100% * 5 / 6 - 1px); }
  .ends { grid-area: 7 / 1 / 8 / -1; list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); column-gap: 22px; }
  .end { display: grid; gap: 2px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; font-size: 11.5px; background: var(--surface); }
  .end b { font-size: 12.5px; }
  .end.good { border-color: var(--good-line); background: var(--good-bg); }
  .end.good b { color: var(--good); }
  .end.bad { border-color: var(--bad-line); background: var(--bad-bg); }
  .end.bad b { color: var(--bad); }

  /* Narrow: one step per row, the arrows run down; the loop sits indented beside the line to Review. */
  @container (max-width: 520px) {
    .flow { grid-template-columns: minmax(0, 1fr); }
    .flow > * { grid-area: auto; }
    .step { margin-bottom: 14px; }
    .turn, .fork .drop { display: none; }
    .arrow, .arrow.down { display: block; top: auto; bottom: -15px; right: auto; left: 20px; width: 2px; height: 14px; }
    .arrow::after { right: auto; left: -4px; top: auto; bottom: -1px; border: 5px solid transparent; border-top: 6px solid var(--line-strong); border-bottom: 0; }
    /* Draft → Review runs down the left; the loop hangs off it to the right. */
    .s-draft { margin-bottom: 0; }
    .s-draft .arrow { display: none; }
    .loopar, .loop { position: relative; margin-left: 44px; }
    .loopar::before, .loop::before { content: ""; position: absolute; left: -25px; top: 0; bottom: 0; width: 2px; background: var(--line-strong); }
    .loop { margin-bottom: 14px; }
    .loop::before { bottom: -15px; }
    .loop::after { content: ""; position: absolute; left: -29px; bottom: -15px; width: 10px; height: 6px; background: var(--line-strong); clip-path: polygon(0 0, 100% 0, 50% 100%); }
    .loopar .dn { left: 25%; }
    .loopar .up { left: 55%; }
    .s-review { margin-bottom: 0; }
    .stem { justify-self: start; margin-left: 20px; height: 14px; }
    .fork { height: 0; }
    .bar { display: none; }
    .ends { grid-template-columns: minmax(0, 1fr); row-gap: 6px; }
  }
</style>
