<script lang="ts">
  import type { ProgramPhasingDto, WeekDirective, WeekMetric } from "$lib/api/types";
  import { DEFAULT_DELOAD, WEEK_DIRECTIVES, type DeloadSettings, type ProgressionKind } from "@pt/shared";
  import { normalizePlan, planChanges, setProgression, validatePlanWeek, PROGRESSION_STEP, type PlanWeek } from "$lib/draftReview";
  import BlockPlanStrip from "./BlockPlanStrip.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Button from "$lib/ui/Button.svelte";
  import InputCell from "$lib/ui/InputCell.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import SelectCell from "$lib/ui/SelectCell.svelte";
  import SelectStepper from "$lib/ui/SelectStepper.svelte";
  import { tick } from "svelte";
  import type { SelectOption } from "$lib/ui/select/options";

  /**
   * Edit a draft's block plan by hand: per-week directive, % target, progression rule and note;
   * add or remove weeks; rename the phase. The strip above previews the result.
   * Out-of-range targets block Save; softer issues show as warnings.
   *
   * `stacked` is for narrow panels (the plan chat's canvas): one card per week — directive, then
   * Target and Rule, then the note — and a − N + stepper for the week count. Without it, a table.
   */
  interface Props {
    /** The plan being edited (left untouched — the editor works on a copy). */
    phasing: ProgramPhasingDto;
    /** Version number the save will create, e.g. 5. */
    nextVersion: number;
    saving?: boolean;
    error?: string | null;
    onsave: (phasing: ProgramPhasingDto) => void;
    oncancel: () => void;
    /** The client's deload rule, for the preview strip. */
    deload?: DeloadSettings;
    /** One card per week instead of the table, for narrow panels. */
    stacked?: boolean;
  }

  let { phasing, nextVersion, saving = false, error = null, onsave, oncancel, deload = DEFAULT_DELOAD, stacked = false }: Props = $props();

  // svelte-ignore state_referenced_locally
  let edit = $state<ProgramPhasingDto>(normalizePlan(structuredClone($state.snapshot(phasing))));
  let selected = $state(1);

  const DIRECTIVES: SelectOption<WeekDirective>[] = WEEK_DIRECTIVES.map((d) => ({ value: d as WeekDirective, label: d }));
  const METRICS: SelectOption<WeekMetric | "">[] = [
    { value: "", label: "No target" },
    { value: "overall_volume", label: "Volume" },
    { value: "rep_volume", label: "Rep volume" },
    { value: "intensity", label: "Load" },
  ];

  const weeks = $derived(edit.weeks ?? []);
  const normalized = $derived(normalizePlan(edit));
  const changes = $derived(planChanges(phasing, normalized));
  const changedWeeks = $derived(new Set(changes.map((c) => c.week).filter((w): w is number => w !== null)));
  const blocked = $derived(weeks.some((w) => validatePlanWeek(w)?.kind === "err"));

  function setMetric(w: PlanWeek, metric: WeekMetric | "") {
    w.target = metric ? { metric, deltaPercent: w.target?.deltaPercent ?? (metric === "intensity" ? 2.5 : 5) } : undefined;
  }

  const PROGRESSIONS: SelectOption<ProgressionKind | "">[] = [
    { value: "", label: "None" },
    { value: "kg", label: "+kg" },
    { value: "percent", label: "+% 1RM" },
    { value: "sets", label: "+sets" },
  ];
  const figText = (n: number) => (Number.isFinite(n) ? String(n) : "");

  function setProgAmount(w: PlanWeek, value: string) {
    if (w.progression) w.progression.amount = value === "" ? Number.NaN : Number(value);
  }

  function setPct(w: PlanWeek, value: string) {
    if (w.target) w.target.deltaPercent = value === "" ? Number.NaN : Number(value);
  }

  function addWeek() {
    edit.weeks = [...weeks, { week: weeks.length + 1, directive: "+volume", target: { metric: "overall_volume", deltaPercent: 5 } }];
  }

  function removeLast() {
    setLength(weeks.length - 1);
  }

  const MAX_WEEKS = 26;
  const WEEK_COUNTS = Array.from({ length: MAX_WEEKS }, (_, i) => i + 1);

  /** The stepper's count: grow by new weeks at the end, or drop weeks from the end. */
  function setLength(n: number) {
    while (weeks.length < n) addWeek();
    if (weeks.length > n) {
      edit.weeks = weeks.slice(0, n);
      selected = Math.min(selected, n);
      for (const k of Object.keys(notesOpen)) if (+k >= n) delete notesOpen[+k];
    }
  }

  // Stacked cards keep the note field closed until it has text or + Note opens it.
  let notesOpen = $state<Record<number, boolean>>({});
  let cards = $state<HTMLElement>();
  async function openNote(i: number) {
    notesOpen[i] = true;
    await tick();
    cards?.querySelector<HTMLInputElement>(`[data-note="${i}"] input`)?.focus();
  }

</script>

{#snippet targetFields(w: PlanWeek, i: number)}
  <div class="tgt">
    <SelectCell label="Week {i + 1} target metric" options={METRICS} value={w.target?.metric ?? ""} onchange={(m) => setMetric(w, m)} />
    {#if w.target}
      <InputCell
        figure
        step={0.5}
        signed
        label="Week {i + 1} target percent"
        value={figText(w.target.deltaPercent)}
        oncommit={(v) => setPct(w, v)}
      />
      <span class="vs">% vs {i === 0 ? "start" : `W${i}`}</span>
    {/if}
  </div>
{/snippet}

{#snippet ruleFields(w: PlanWeek, i: number)}
  {#if i === 0}
    <span class="vs base" title="Week 1 is the base the later weeks progress from">base</span>
  {:else}
    <div class="tgt">
      <SelectCell label="Week {i + 1} progression vs W{i}" options={PROGRESSIONS} value={w.progression?.kind ?? ""} onchange={(k) => setProgression(w, k)} />
      {#if w.progression}
        <InputCell
          figure
          step={PROGRESSION_STEP[w.progression.kind]}
          signed
          label="Week {i + 1} progression amount"
          value={figText(w.progression.amount)}
          oncommit={(v) => setProgAmount(w, v)}
        />
        <span class="vs">{w.progression.kind === "kg" ? "kg" : w.progression.kind === "percent" ? "pts" : "sets"}</span>
      {/if}
    </div>
  {/if}
{/snippet}

<div class="editor">
  <BlockPlanStrip phasing={normalized} bind:selected changed={changedWeeks} {deload} />

  <div class="top">
    <div class="f"><InputField label="Phase" maxlength={120} bind:value={edit.phase} /></div>
    <div class="f"><InputField label="Next block" maxlength={120} placeholder="optional" bind:value={() => edit.nextPhase ?? "", (v) => (edit.nextPhase = v)} /></div>
    <span class="subtle">{stacked ? "Sessions" : `${weeks.length} weeks · sessions`} repeat every week · after approval, Block phasing → Preview progression writes weeks 2+ from these rules</span>
  </div>

  {#if stacked}
    <section class="wks" aria-label="Weeks">
      <div class="wks-h">
        <h4>Weeks</h4>
        <span class="grow"></span>
        <SelectStepper layout="count" label="Weeks in the block" values={WEEK_COUNTS} columns={6} value={weeks.length} onchange={setLength} />
        <span class="vs">weeks</span>
      </div>
      <div class="cards" bind:this={cards}>
        {#each weeks as w, i (i)}
          {@const v = validatePlanWeek(w)}
          <div class="wk" class:changed={changedWeeks.has(i + 1)}>
            <div class="wk-h">
              <span class="w">W{i + 1}</span>
              <SelectCell label="Week {i + 1} directive" options={DIRECTIVES} bind:value={w.directive} />
              <span class="grow"></span>
              {#if !(w.note || notesOpen[i])}
                <button type="button" class="lnk" onclick={() => openNote(i)}>+ Note</button>
              {/if}
              {#if i === weeks.length - 1 && weeks.length > 1}
                <button type="button" class="rm" aria-label="Remove week {i + 1}" onclick={removeLast}><Icon name="x" /></button>
              {/if}
            </div>
            <div class="wk-f">
              <span class="wf"><span class="wl">Target</span>{@render targetFields(w, i)}</span>
              <span class="wf"><span class="wl">Rule</span>{@render ruleFields(w, i)}</span>
            </div>
            {#if w.note || notesOpen[i]}
              <div class="note" data-note={i}>
                <InputCell maxlength={500} placeholder="What this week should do" label="Week {i + 1} note" bind:value={() => w.note ?? "", (v) => (w.note = v)} />
              </div>
            {/if}
            {#if v}<div class="msg {v.kind}">{v.text}</div>{/if}
          </div>
        {/each}
      </div>
    </section>
  {:else}
  <table class="ed">
    <thead><tr><th>Week</th><th>Directive</th><th>Target</th><th>Progression</th><th>Note</th><th><span class="sr">Remove</span></th></tr></thead>
    <tbody>
      {#each weeks as w, i (i)}
        {@const v = validatePlanWeek(w)}
        <tr class:changed={changedWeeks.has(i + 1)}>
          <td class="w">W{i + 1}</td>
          <td>
            <SelectCell label="Week {i + 1} directive" options={DIRECTIVES} bind:value={w.directive} />
          </td>
          <td class="tgt-cell">
            {@render targetFields(w, i)}
            {#if v}<div class="msg {v.kind}">{v.text}</div>{/if}
          </td>
          <td class="prog-cell">
            {@render ruleFields(w, i)}
          </td>
          <td class="note-cell">
            <InputCell maxlength={500} placeholder="What this week should do" label="Week {i + 1} note" bind:value={() => w.note ?? "", (v) => (w.note = v)} />
          </td>
          <td>
            {#if i === weeks.length - 1 && weeks.length > 1}
              <button type="button" class="rm" aria-label="Remove week {i + 1}" onclick={removeLast}><Icon name="x" /></button>
            {/if}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
  {/if}

  {#if error}<p class="err" role="alert">{error}</p>{/if}

  <div class="foot">
    {#if !stacked}
      <Button small onclick={addWeek} disabled={weeks.length >= MAX_WEEKS}>{#snippet icon()}<Icon name="plus" />{/snippet}Add week</Button>
    {/if}
    <Button variant="primary" disabled={!changes.length || blocked || saving} onclick={() => onsave($state.snapshot(normalized))}>
      {saving ? "Saving…" : `Save as v${nextVersion}`}
    </Button>
    <Button variant="ghost" onclick={oncancel} disabled={saving}>Cancel</Button>
    <span class="hint"><Icon name="lock" />{changes.length ? `${changes.length} change${changes.length === 1 ? "" : "s"} · no AI involved · v${nextVersion - 1} stays in history` : "No changes yet"}</span>
  </div>
</div>

<style>
  .top {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
    align-items: flex-end;
    margin: 14px 0 10px;
  }
  .top .f {
    width: 200px;
  }
  .sr {
    position: absolute;
    left: -9999px;
  }
  table.ed {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  table.ed th {
    font: 600 12px/1.2 var(--font-ui);
    color: var(--muted);
    text-align: left;
    padding: 6px 8px;
    border-bottom: 1px solid var(--line);
  }
  table.ed td {
    padding: 6px 8px;
    border-bottom: 1px solid var(--line-soft);
    vertical-align: top;
  }
  .w {
    font: 600 12px/var(--field-h, 28px) var(--font-mono);
    color: var(--muted);
    width: 44px;
  }
  tr.changed .w {
    color: var(--blue);
  }
  .tgt {
    display: flex;
    gap: 6px;
    align-items: center;
    white-space: nowrap;
  }
  .vs {
    color: var(--muted);
    font-size: 12px;
  }
  /* "base" sits on the cells' line */
  .base {
    line-height: var(--field-h, 28px);
  }
  .msg {
    font-size: 12px;
    margin-top: 4px;
  }
  .msg.warn {
    color: var(--warn);
  }
  .msg.err,
  .err {
    color: var(--bad);
  }
  .err {
    font-size: 13px;
    margin: 10px 0 0;
  }
  .rm {
    background: none;
    border: 0;
    color: var(--muted);
    cursor: pointer;
    padding: 6px;
    border-radius: 6px;
  }
  .rm:hover {
    background: var(--well);
    color: var(--bad);
  }
  .rm :global(svg),
  .hint :global(svg),
  .foot :global(.btn svg) {
    width: 13px;
    height: 13px;
  }
  .foot {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-top: 12px;
    flex-wrap: wrap;
  }
  .hint {
    margin-left: auto;
    font-size: 12px;
    color: var(--muted);
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  /* Stacked: the mock's week cards */
  .wks-h {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 4px 0 8px;
  }
  .wks-h h4 {
    margin: 0;
    font: 600 13px/1.2 var(--font-ui);
  }
  .grow {
    flex: 1;
  }
  .cards {
    display: grid;
    gap: 8px;
  }
  .wk {
    display: grid;
    gap: 8px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg);
  }
  .wk-h {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .wk .w {
    width: auto;
    min-width: 30px;
  }
  .wk.changed .w {
    color: var(--blue);
  }
  .wk-f {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 18px;
  }
  /* Each field group keeps its own width; the row wraps between groups first. */
  .wf {
    display: inline-flex;
    flex: none;
    max-width: 100%;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .wf .tgt {
    flex-wrap: wrap;
  }
  .wf .wl {
    font: 600 11px/1 var(--font-ui);
    color: var(--muted);
  }
  .wk .msg {
    margin: 0;
  }
  .lnk {
    background: none;
    border: 0;
    padding: 4px 6px;
    color: var(--blue);
    font: 500 12px/1 var(--font-ui);
    cursor: pointer;
    border-radius: 6px;
  }
  .lnk:hover {
    background: var(--well);
  }
  @media (pointer: coarse) {
    .lnk,
    .wk .rm {
      min-height: 40px;
      min-width: 40px;
    }
  }
  @media (max-width: 1000px) {
    table.ed thead {
      display: none;
    }
    table.ed tr {
      display: grid;
      grid-template-columns: 44px 1fr auto;
      gap: 6px;
      padding: 8px 0;
      border-bottom: 1px solid var(--line-soft);
    }
    table.ed td {
      border: 0;
      padding: 0 4px;
    }
    .tgt-cell,
    .prog-cell,
    .note-cell {
      grid-column: 2 / 4;
    }
    .hint {
      margin-left: 0;
      width: 100%;
    }
  }
</style>
