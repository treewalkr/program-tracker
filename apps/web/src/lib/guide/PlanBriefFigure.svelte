<script lang="ts">
  import Icon from "$lib/ui/Icon.svelte";
  import "./planFig.css";

  /** A block brief for a sample member: the figures from the logs, the read-only schedule, and the button that sends it. */
  const evidence = [
    { label: "Back squat e1RM", value: "+6 kg", src: "118 → 124 kg", tone: "good" },
    { label: "Sessions", value: "17 / 18", src: "through week 6", tone: "" },
    { label: "Avg RPE", value: "7.6", src: "6 weeks logged", tone: "" },
  ];
  const focus = [
    { t: "Squat", on: true },
    { t: "Bench", on: false },
    { t: "Deadlift", on: true },
    { t: "Conditioning", on: false },
  ];
  const rules = [
    { t: "Weekly volume", on: true },
    { t: "Double progression", on: true },
    { t: "Short on time (45 min)", on: false },
  ];
</script>

<div class="gpf brief pf-card">
  <div class="pf-head"><h4>Brief</h4><span class="grow"></span><span class="muted">from the logs</span></div>
  <div class="body">
    <dl class="evi">
      {#each evidence as f (f.label)}
        <div><dt>{f.label}</dt><dd class={f.tone}>{f.value}<small>{f.src}</small></dd></div>
      {/each}
    </dl>

    <section>
      <h5>Weeks</h5>
      <div class="line">
        <span class="lbl">Block length</span>
        <span class="pf-step"><span>−</span><b>6</b><span>+</span></span>
        <span class="muted">weeks · 2–12</span>
      </div>
      <div class="seg"><span class="on">Same every week</span><span>A/B weeks</span></div>
      <div class="sched">
        <div class="sched-h"><span>From Maya's profile</span><span class="pf-link">Edit profile</span></div>
        <dl>
          <div><dt>Sessions a week</dt><dd>3</dd></div>
          <div><dt>Training days</dt><dd>Mon · Wed · Fri</dd></div>
        </dl>
      </div>
      <div class="two">
        <div class="fl"><span class="lbl">Starts</span><span class="field">Mon 28 Dec</span></div>
        <div class="fl"><span class="lbl">Progression scheme</span><span class="field">Linear strength 3:1<Icon name="chevron" /></span></div>
      </div>
    </section>

    <section>
      <h5>Focus and direction</h5>
      <div class="chips">
        {#each focus as c (c.t)}<span class="chip" class:on={c.on}>{#if c.on}<Icon name="check" />{/if}{c.t}</span>{/each}
      </div>
      <span class="lbl">Anything else</span>
      <span class="field area">No barbell on Fridays; she travels in week 3</span>
      <span class="check"><i></i>Keep this as the block's direction for later changes</span>
      <span class="lbl">Rules to follow</span>
      <div class="chips">
        {#each rules as c (c.t)}<span class="chip" class:on={c.on}>{#if c.on}<Icon name="check" />{/if}{c.t}</span>{/each}
        <span class="pf-link">Read rules</span>
        <span class="pf-link">Manage templates</span>
      </div>
    </section>

    <footer>
      <span class="muted"><Icon name="timer" />about 4 min · every week arrives at once</span>
      <span class="pf-btn primary go"><Icon name="sparkle" />Draft 6 weeks</span>
    </footer>
  </div>
</div>

<style>
  .brief { width: 100%; max-width: 440px; }
  .body { padding: 10px 12px 12px; display: grid; gap: 12px; }
  h5 { margin: 0 0 6px; font: 600 11px/1.2 var(--font-ui); color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
  section { display: grid; gap: 7px; justify-items: start; padding-top: 10px; border-top: 1px solid var(--line-soft); }
  section > * { max-width: 100%; }
  .lbl { font: 500 11.5px/1.2 var(--font-ui); }
  .line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

  .evi { margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
  .evi div { padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--well); min-width: 0; }
  .evi dt { font-size: 10.5px; color: var(--muted); }
  .evi dd { margin: 2px 0 0; display: grid; font: 600 13px/1.2 var(--font-mono); }
  .evi dd.good { color: var(--good); }
  .evi small { font: 400 10px/1.3 var(--font-ui); color: var(--muted); }

  .seg { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; font-size: 11px; }
  .seg span { padding: 4px 9px; }
  .seg span + span { border-left: 1px solid var(--line); }
  .seg .on { background: var(--hover-ink); color: var(--on-ink); font-weight: 500; }

  /* the read-only schedule: a quiet well, no controls in it */
  .sched { justify-self: stretch; padding: 7px 9px; border: 1px solid var(--line); border-radius: 6px; background: var(--well); }
  .sched-h { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--muted); }
  .sched-h span:first-child { display: inline-flex; align-items: center; gap: 4px; }
  .sched-h :global(svg) { width: 11px; height: 11px; }
  .sched dl { margin: 6px 0 0; display: flex; gap: 18px; flex-wrap: wrap; }
  .sched dt { font-size: 10.5px; color: var(--muted); }
  .sched dd { margin: 0; font: 600 12px/1.3 var(--font-ui); }

  .two { justify-self: stretch; display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr); gap: 8px; }
  .two .fl { display: grid; gap: 4px; min-width: 0; }
  .field { display: flex; align-items: center; justify-content: space-between; gap: 4px; min-height: 26px; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); font-size: 11.5px; white-space: nowrap; overflow: hidden; }
  .field :global(svg) { width: 11px; height: 11px; color: var(--muted); flex: none; }
  .field.area { justify-self: stretch; white-space: normal; min-height: 40px; align-items: flex-start; }

  .chips { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 6px; }
  .chip { display: inline-flex; align-items: center; gap: 3px; padding: 3px 9px; border: 1px solid var(--line); border-radius: 99px; font-size: 11px; background: var(--surface); }
  .chip.on { border-color: var(--hover-ink); background: var(--hover-ink); color: var(--on-ink); }
  .chip :global(svg) { width: 10px; height: 10px; }
  .check { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; }
  .check i { width: 12px; height: 12px; border: 1px solid var(--line-strong); border-radius: 3px; background: var(--surface); }

  footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--line-soft); font-size: 11px; }
  footer .muted { display: inline-flex; align-items: center; gap: 4px; }
  footer :global(svg) { width: 11px; height: 11px; }
  .go { height: 26px; padding: 0 10px; font-size: 12px; }
</style>
