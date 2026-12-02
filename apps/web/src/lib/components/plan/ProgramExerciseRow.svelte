<script lang="ts">
  import { MOVEMENT_PATTERN_INFO, primaryPattern, type MovementPattern } from "@pt/shared";
  import type { ExerciseDto, ExerciseInput, PrescribedSetDto, ProgramExerciseDto } from "$lib/api/types";
  import { describeGroup, groupSets } from "$lib/setChips";
  import { isUniform, loadCell, parseRange, patchAll, repsLabel, restIssue, rpeCell, rpeIssue, setMode, withLoad, withRpe, withSetCount } from "$lib/programEdit";
  import { weightUnit } from "$lib/units.svelte";
  import { patternTitle } from "$lib/exerciseLibrary";
  import ExerciseEditor from "$lib/components/ExerciseEditor.svelte";
  import RoleChip from "$lib/components/RoleChip.svelte";
  import InputCell from "$lib/ui/InputCell.svelte";
  import SelectStepper from "$lib/ui/SelectStepper.svelte";
  import Icon from "$lib/ui/Icon.svelte";

  /**
   * One exercise of a saved program in the plan chat's program panel, in the draft canvas's row
   * look: the key (A, A1), role, name, pattern tag and a framed prescription, then what was logged
   * against it ("Fri 27 Nov · 80 kg × 8"). Editing, the figures turn into framed cells (− sets +,
   * reps, load, RPE) that change the program in place, with remove and a Details fold that opens
   * the program page's ExerciseEditor (swap, role, set mode, per-set rows, cue, order, superset).
   */
  interface Props {
    exercise: ProgramExerciseDto;
    /** "A", "B" or "A1" in a superset. */
    key: string;
    /** In a superset: the count is the group's rounds, set on the group. */
    grouped?: boolean;
    movementPatterns?: readonly string[] | null;
    oneRepMaxKg?: number | null;
    /** Logged sets against this exercise, one line per log. */
    logged?: { id: string; date: string; sets: string[] }[];
    editing?: boolean;
    catalog?: ExerciseDto[];
    /** The session's exercises (for the editor's role suggestion). */
    session?: ProgramExerciseDto[];
    canMoveUp?: boolean;
    canMoveDown?: boolean;
    onmoveup?: () => void;
    onmovedown?: () => void;
    onremove?: () => void;
    onlink?: () => void;
    onunlink?: () => void;
    block?: "prep" | "main";
    onblock?: () => void;
    oncreate?: (input: ExerciseInput) => Promise<ExerciseDto>;
    oninvalid?: (message: string | null) => void;
  }

  let {
    exercise = $bindable(),
    key,
    grouped = false,
    movementPatterns = null,
    oneRepMaxKg = null,
    logged = [],
    editing = false,
    catalog = [],
    session = [],
    canMoveUp = false,
    canMoveDown = false,
    onmoveup = () => {},
    onmovedown = () => {},
    onremove = () => {},
    onlink,
    onunlink,
    block = "main",
    onblock,
    oncreate,
    oninvalid,
  }: Props = $props();

  let open = $state(false);
  const label = $derived(exercise.exerciseName || "Exercise");
  const sets = $derived(exercise.prescribedSets);
  const mode = $derived(setMode(sets[0]));
  const uniform = $derived(isUniform(sets));
  const SET_COUNTS = Array.from({ length: 20 }, (_, i) => i + 1);
  const setAll = (fn: (s: PrescribedSetDto) => PrescribedSetDto) => (exercise.prescribedSets = patchAll(sets, fn));
  function reps(s: PrescribedSetDto, raw: string): PrescribedSetDto {
    const r = parseRange(raw);
    if (!r) return s;
    if (mode === "max") return { ...s, reps: Math.round(r.max) };
    const max = Math.min(100, Math.max(1, Math.round(r.max)));
    return { ...s, reps: max, repsMin: r.min != null ? Math.round(r.min) : undefined };
  }
  let badRpe = $state<string | null>(null);
  function rpe(raw: string) {
    if (rpeIssue(raw)) {
      badRpe = raw;
      oninvalid?.(rpeIssue(raw));
      return;
    }
    badRpe = null;
    oninvalid?.(badRest ? REST_ISSUE : null);
    setAll((s) => withRpe(s, raw, mode));
  }
  /** Rest in the row (seconds, every set): blank clears it; a bad figure stays in the cell and holds Save. */
  const REST_ISSUE = "Rest is whole seconds, 0–600";
  let badRest = $state<string | null>(null);
  /** One rest for every set (the cell sets them all); sets resting apart are edited in Details. */
  const restSame = $derived(sets.every((s) => (s.restSeconds ?? null) === (sets[0].restSeconds ?? null)));
  function rest(raw: string) {
    const t = raw.trim().replace(/\s*s(ec)?$/i, "");
    const sec = t === "" ? null : Number(t);
    if (sec !== null && (!Number.isFinite(sec) || restIssue(sec))) {
      badRest = raw;
      oninvalid?.(REST_ISSUE);
      return;
    }
    badRest = null;
    oninvalid?.(badRpe ? rpeIssue(badRpe) : null);
    setAll((s) => ({ ...s, restSeconds: sec ?? undefined }));
  }
  $effect(() => () => {
    if (badRpe || badRest) oninvalid?.(null);
  });

  /** The framed prescription, one line per run of sets that read the same (top set, then back-offs). */
  const lines = $derived(
    groupSets(sets, oneRepMaxKg).map((g) => ({
      vol: `${g.count}×${g.main}`,
      load: g.kg ?? g.pct ?? "",
      effort: g.rpe ? `@RPE ${g.rpe}` : g.stop != null ? `stop @${g.stop}` : g.rir != null ? `RIR ${g.rir}` : "",
      rest: g.rest ? `· ${g.rest}` : "",
    })),
  );
  const rxWords = $derived(lines.map((l) => [l.vol, l.load, l.effort, l.rest].filter(Boolean).join(" ")).join(", "));
  /** The plain words for each line ("4 sets × 5 reps at 100 kg · RPE 8"); a tap on the frame shows them. */
  const words = $derived(groupSets(sets, oneRepMaxKg).map(describeGroup));
  let wordsOpen = $state(false);
  const pattern = $derived.by(() => {
    const p = primaryPattern({ movementPatterns });
    return p && p in MOVEMENT_PATTERN_INFO && p !== "no_pattern" ? MOVEMENT_PATTERN_INFO[p as MovementPattern].label : null;
  });
</script>

<div class="row" class:edit={editing} data-exercise={exercise.id}>
  <div class="line">
    <span class="key" aria-hidden="true">{key}</span>
    <span class="who">
      {#if exercise.role}<RoleChip role={exercise.role} />{/if}
      <span class="name">{label}</span>
      {#if pattern}<span class="mp" title={patternTitle(movementPatterns ?? [])}>{pattern}</span>{/if}
    </span>
    {#if editing}
      <span class="acts">
        <button type="button" class="icon" aria-expanded={open} aria-label="Details for {label}" title="Details" onclick={() => (open = !open)}>
          <Icon name="chevron" />
        </button>
        <button type="button" class="icon rm" aria-label="Remove {label}" title="Remove" onclick={onremove}><Icon name="x" /></button>
      </span>
    {:else}
<!-- The words are read out from the hidden line; a tap, Enter or Space shows them in place of
           the notation, as the session card's chips do. -->
      <button type="button" class="rx tap" class:open={wordsOpen} aria-pressed={wordsOpen} title={wordsOpen ? "Show notation" : "Show in words"} onclick={() => (wordsOpen = !wordsOpen)}>
        <span class="sr">{words.join("; ")}</span>
        {#if wordsOpen}
          {#each words as w, i (i)}<span class="words" aria-hidden="true">{w}</span>{/each}
        {:else}
          {#each lines as l, i (i)}
            <span class="rxl" aria-hidden="true"><b>{l.vol}</b><span>{l.load}</span><span>{l.effort}</span><span class="rest">{l.rest}</span></span>
          {/each}
        {/if}
      </button>
    {/if}
  </div>
  {#if exercise.notes && !editing}<p class="cue">{exercise.notes}</p>{/if}

  {#if editing}
    <div class="quick" role="group" aria-label="Sets for {label}">
      {#if grouped}
        <span class="fixed" title="Rounds are set on the group">{sets.length}</span>
      {:else}
        <SelectStepper layout="count" values={SET_COUNTS} columns={5} label="Sets, {label}" value={sets.length} onchange={(n) => (exercise.prescribedSets = withSetCount(sets, n))} />
      {/if}
      {#if uniform && mode !== "timed"}
        <span class="w">sets ×</span>
        <InputCell figure label="Reps, {label}" placeholder={mode === "max" ? "any" : "8"} value={mode === "max" ? String(sets[0].reps || "") : repsLabel(sets[0])} oncommit={(v) => setAll((s) => reps(s, v || "0"))} />
        <span class="w">reps</span>
        <InputCell figure label="Load, {label}: {weightUnit()}, or % of 1RM like 75%" placeholder="—" value={loadCell(sets[0])} oncommit={(v) => setAll((s) => withLoad(s, v))} />
        <span class="w">{weightUnit()} @ RPE</span>
        <InputCell figure label="RPE, {label}" placeholder="—" invalid={badRpe != null} value={badRpe ?? rpeCell(sets[0], mode)} oncommit={rpe} />
      {:else}
        <span class="w">{uniform ? "timed sets" : "sets, each set separately"} · {rxWords}</span>
        <button type="button" class="link" onclick={() => (open = true)}>Edit sets</button>
      {/if}
      {#if restSame}
        <InputCell figure label="Rest, {label}: seconds" placeholder="—" invalid={badRest != null} value={badRest ?? String(sets[0].restSeconds ?? "")} oncommit={rest} />
        <span class="w">s rest</span>
      {/if}
    </div>
    {#if badRpe}<p class="issue" role="alert">{rpeIssue(badRpe)}</p>{/if}
    {#if badRest}<p class="issue" role="alert">{REST_ISSUE}</p>{/if}
    {#if open}
      <div class="details">
        <ExerciseEditor
          bind:exercise
          {session}
          {catalog}
          {oneRepMaxKg}
          {oncreate}
          tag={grouped ? key : null}
          {canMoveUp}
          {canMoveDown}
          {onmoveup}
          {onmovedown}
          {onremove}
          {onlink}
          {onunlink}
          {block}
          {onblock}
          {oninvalid}
          onclose={() => (open = false)}
        />
      </div>
    {/if}
  {/if}

  {#each logged as l (l.id)}
    <div class="logline">
      <span class="ld">{l.date}</span>
      {#each l.sets as s, i (i)}<span class="lc">{s}</span>{/each}
    </div>
  {/each}
</div>

<style>
  .row {
    padding: 8px 12px;
    border-top: 1px solid var(--line);
    min-width: 0;
  }
  .row:first-child {
    border-top: 0;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .key {
    flex: none;
    min-width: 26px;
    height: 20px;
    padding-inline: 4px;
    display: inline-grid;
    place-items: center;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--well);
    font: 600 11px/1 var(--font-mono);
    color: var(--muted);
  }
  .who {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
  .name {
    font-size: 13.5px;
    font-weight: 500;
    color: var(--ink);
  }
  .mp {
    font: 500 11px/1.5 var(--font-mono);
    padding: 0 5px;
    border-radius: 4px;
    background: var(--well);
    color: var(--muted);
  }
  .cue {
    margin: 4px 0 0 36px;
    font-size: 12px;
    color: var(--muted);
  }
  /* The read prescription: one framed cell, its figures lined up in columns. */
  .rx {
    flex: none;
    display: grid;
    gap: 2px;
    min-width: 0;
    padding: 4px 8px;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--surface);
  }
  .rx.tap {
    appearance: none;
    margin: 0;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .rx.tap:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 1px;
  }
  .rx.open {
    outline: 2px solid var(--blue);
    outline-offset: 1px;
  }
  .words {
    display: block;
    max-width: 46ch;
    font: 400 12px/1.4 var(--font-ui);
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .rxl {
    display: grid;
    grid-template-columns: minmax(44px, auto) minmax(52px, auto) minmax(58px, auto) minmax(40px, auto);
    column-gap: 10px;
    font: 500 12px/1.5 var(--font-mono);
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    white-space: nowrap;
  }
  .rxl b {
    font-weight: 700;
  }
  .rxl span {
    text-align: right;
  }
  .rxl .rest {
    color: var(--muted);
  }
  .acts {
    flex: none;
    display: inline-flex;
    gap: 2px;
  }
  .icon {
    appearance: none;
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }
  .icon :global(svg) {
    width: 14px;
    height: 14px;
  }
  .icon[aria-expanded="true"] :global(svg) {
    transform: rotate(180deg);
  }
  .icon:hover {
    background: var(--well);
    color: var(--ink);
  }
  .icon.rm:hover {
    color: var(--bad);
  }
  .icon:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .quick {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin: 6px 0 0 36px;
    min-width: 0;
  }
  .w {
    font-size: 12px;
    color: var(--muted);
  }
  .fixed {
    display: inline-block;
    min-width: 36px;
    text-align: center;
    font: 500 12px var(--font-mono);
    color: var(--muted);
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    font-size: 12px;
    color: var(--blue);
    cursor: pointer;
  }
  .issue {
    margin: 4px 0 0 36px;
    font-size: 12px;
    color: var(--bad);
  }
  .details {
    margin: 10px 0 2px 36px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg);
    min-width: 0;
  }
  /* What was logged, under what was planned. */
  .logline {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 6px;
    margin: 6px 0 0 36px;
  }
  .ld {
    font: 500 11px var(--font-ui);
    color: var(--good);
    min-width: 72px;
  }
  .lc {
    font: 500 11.5px/1.5 var(--font-mono);
    padding: 0 6px;
    border-radius: 4px;
    background: var(--good-bg);
    color: var(--ink);
  }
  @media (pointer: coarse) {
    .icon {
      width: 40px;
      height: 40px;
    }
    .link {
      min-height: 40px;
    }
  }
  /* Narrow: the read prescription drops under the name, the cells start under the key. */
  @media (max-width: 560px) {
    .line {
      flex-wrap: wrap;
    }
    .rx {
      margin-left: 36px;
    }
    .quick,
    .issue,
    .logline,
    .cue {
      margin-left: 0;
    }
    .details {
      margin-left: 0;
      padding: 10px;
    }
  }
  /* A small phone: the prescription takes the row's full width, its columns closer. */
  @media (max-width: 400px) {
    .rx {
      margin-left: 0;
      max-width: 100%;
    }
    .rxl {
      grid-template-columns: repeat(4, auto);
      column-gap: 6px;
    }
  }
</style>
