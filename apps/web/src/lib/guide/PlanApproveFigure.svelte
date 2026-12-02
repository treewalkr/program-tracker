<script lang="ts">
  import "./planFig.css";

  /**
   * What Approve does to the calendar (sample dates: “Strength II” runs Mon 16 Nov – Sun 27 Dec):
   * the live block moves to the archive at once and the new Week 1 starts on the
   * "Plans to start" date. Approving on the old block's last day cuts nothing;
   * approving mid-week cuts it short and leaves a gap, and the card warns first.
   */
  const weeks = [
    { at: 1, label: "W5", date: "14 Dec" },
    { at: 8, label: "W6", date: "21 Dec" },
    { at: 15, label: "W1", date: "28 Dec" },
    { at: 22, label: "W2", date: "4 Jan" },
  ];
  const cases = [
    {
      h: "Approve on Sun 27 Dec, the old block's last day",
      today: 14,
      kept: [1, 15],
      cut: null as [number, number] | null,
      note: "Nothing is cut short, so there's no warning.",
      warn: false,
    },
    {
      h: "Approve on Thu 24 Dec",
      today: 11,
      kept: [1, 11],
      cut: [11, 15] as [number, number] | null,
      note: "“Strength II” still has 4 days left. Approving ends it now, and Maya has no sessions until Mon 28 Dec. To approve without going live, use Save as draft.",
      warn: true,
    },
  ];
</script>

<div class="gpf approve">
  <div class="track head">
    {#each weeks as w (w.at)}
      <span class="wk" style:grid-column="{w.at} / span 7"><b>{w.label}</b> {w.date}</span>
    {/each}
  </div>
  {#each cases as c (c.h)}
    <div class="case">
      <p class="h">{c.h}</p>
      <div class="track lane">
        <span class="bar old" style:grid-column="{c.kept[0]} / {c.kept[1]}">Strength II</span>
        {#if c.cut}<span class="bar cut" style:grid-column="{c.cut[0]} / {c.cut[1]}">cut</span>{/if}
        <span class="bar new" style:grid-column="15 / 29">Strength III</span>
        <span class="today" style:grid-column="{c.today} / span 1"><i>Approve</i></span>
      </div>
      <p class="msg" class:warn={c.warn}>{c.note}</p>
    </div>
  {/each}
  <ul class="key">
    <li><i class="sw old"></i>Archived, logs kept</li>
    <li><i class="sw cut"></i>Cut short</li>
    <li><i class="sw new"></i>Live, Week 1 on the start date</li>
  </ul>
</div>

<style>
  .approve { width: 100%; max-width: 560px; display: grid; gap: 12px; }
  .track { display: grid; grid-template-columns: repeat(28, minmax(0, 1fr)); }
  .head { border-bottom: 1px solid var(--line); padding-bottom: 4px; }
  .wk { padding-left: 4px; border-left: 1px solid var(--line); font: 400 10.5px/1.2 var(--font-mono); color: var(--muted); white-space: nowrap; overflow: hidden; }
  .wk b { color: var(--ink); }
  .case { display: grid; gap: 6px; }
  .h { font: 600 12px/1.35 var(--font-ui); }
  .lane { position: relative; row-gap: 0; padding-top: 16px; }
  .bar { grid-row: 1; display: flex; align-items: center; min-width: 0; height: 26px; padding: 0 6px; border-radius: 5px; font: 500 10.5px/1.2 var(--font-ui); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar.old { background: var(--well); border: 1px solid var(--line); color: var(--muted); }
  .bar.cut { justify-content: center; background: var(--warn-bg); border: 1px dashed var(--warn-line); color: var(--warn); margin-left: 2px; }
  .bar.new { background: var(--good-bg); border: 1px solid var(--good-line); color: var(--good); margin-left: 2px; }
  /* the day Approve is pressed: a line down the lane, labelled above it */
  .today { grid-row: 1; position: relative; align-self: stretch; border-left: 2px solid var(--blue); margin-top: -16px; pointer-events: none; }
  .today i { position: absolute; top: -1px; left: 3px; font: 600 10px/1 var(--font-ui); font-style: normal; color: var(--blue); white-space: nowrap; }
  .msg { font-size: 11.5px; color: var(--muted); }
  .msg.warn { padding: 6px 9px; border: 1px solid var(--warn-line); border-radius: 6px; background: var(--warn-bg); color: var(--warn-ink); }
  .key { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 11px; color: var(--muted); }
  .key li { display: inline-flex; align-items: center; gap: 5px; }
  .sw { width: 14px; height: 10px; border-radius: 3px; }
  .sw.old { background: var(--well); border: 1px solid var(--line); }
  .sw.cut { background: var(--warn-bg); border: 1px dashed var(--warn-line); }
  .sw.new { background: var(--good-bg); border: 1px solid var(--good-line); }
</style>
