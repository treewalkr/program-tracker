<script module lang="ts">
  import type { DraftEditOp, RoleRank } from "@pt/shared";
  import type { AiDraftDto, ExerciseDto } from "$lib/api/types";

  /** What every row of one draft week shares while it is edited. */
  export interface DraftRowContext {
    /** The latest version's draft (what refs point into). */
    draft: AiDraftDto;
    /** The draft week edited; null = the draft's only week. */
    week: number | null;
    labels?: readonly RoleRank[];
    keepOrder: boolean;
    /** "This week and later": structure edits (swap, remove) also go to the later weeks. */
    forward: boolean;
    busy: boolean;
    catalog: ExerciseDto[];
    /** Save the ops as the next version; resolves false when nothing was saved. */
    run: (ops: DraftEditOp[]) => Promise<boolean>;
  }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { canApplyDraftEdit, MOVEMENT_PATTERN_INFO, primaryPattern, type AiProgramDraft, type DraftExerciseRef, type MovementPattern } from "@pt/shared";
  import type { ExerciseRole, PrescribedSetDto, ProgramExerciseDto } from "$lib/api/types";
  import { groupSets } from "$lib/setChips";
  import { isUniform, loadCell, parseRange, patchAll, rpeCell, rpeIssue, setMode, withLoad, withRpe, withSetCount, repsLabel } from "$lib/programEdit";
  import { weightUnit } from "$lib/units.svelte";
  import { patternTitle } from "$lib/exerciseLibrary";
  import ExerciseEditor from "$lib/components/ExerciseEditor.svelte";
  import RoleChip from "$lib/components/RoleChip.svelte";
  import InputCell from "$lib/ui/InputCell.svelte";
  import SelectStepper from "$lib/ui/SelectStepper.svelte";
  import Icon from "$lib/ui/Icon.svelte";

  /**
   * One exercise row of an AI draft on the plan canvas. Read, it is the key (A, A1), role, name,
   * pattern tag and a framed prescription. Editing, the row carries a tick for select mode, the
   * figures in framed cells (− sets +, reps, load, RPE) and a Details fold that opens the
   * program builder's ExerciseEditor on a copy of the row. Whatever changes on that copy is sent
   * as draft-edit ops (sets, swap, role, cue), so every change is a version with Undo; a cue is
   * sent once typing pauses.
   */
  interface Props {
    /** The stored row, with its 1-based stored `slot`. */
    ex: DraftExerciseRef & { slot: number };
    day: number;
    /** Shown name (the catalogue's when the draft names only an id). */
    name: string;
    movementPatterns?: readonly string[] | null;
    /** "A", "B" or "A1" in a superset. */
    key: string;
    /** In a superset: the count is the group's rounds, set on the group. */
    grouped?: boolean;
    /** Change mark from the version before ("was …"). */
    mark?: { kind: "changed" | "unproposed"; was: string | null } | null;
    /** Editing on: null for a read-only row. */
    ctx?: DraftRowContext | null;
    selected?: boolean;
    ontoggle?: () => void;
    /** The row's Details fold. */
    open?: boolean;
  }

  let { ex, day, name, movementPatterns = null, key, grouped = false, mark = null, ctx = null, selected = false, ontoggle, open = $bindable(false) }: Props = $props();

  const ref = $derived({ day, slot: ex.slot });
  const inWeek = <T extends DraftEditOp>(op: T): T => (ctx?.week != null ? { ...op, week: ctx.week } : op);
  const fwd = <T extends DraftEditOp>(op: T): T => (ctx?.forward ? { ...op, forward: true } : op);
  const can = (op: DraftEditOp) =>
    !!ctx && canApplyDraftEdit(ctx.draft as AiProgramDraft, inWeek(op), ctx.labels, { keepOrder: ctx.keepOrder });

  const toLocal = (): ProgramExerciseDto => ({
    id: `slot-${ex.slot}`,
    exerciseId: ex.exerciseId ?? "",
    exerciseName: ex.exerciseName ?? name,
    order: ex.slot - 1,
    prescribedSets: JSON.parse(JSON.stringify(ex.prescribedSets)),
    ...(ex.role ? { role: ex.role as ExerciseRole } : {}),
    ...(ex.notes ? { notes: ex.notes } : {}),
    ...(ex.group ? { group: ex.group } : {}),
    ...(ex.block ? { block: ex.block } : {}),
  });

  /** The row as stored (JSON), and the copy the cells and the editor change. */
  let base = $state("");
  let local = $state<ProgramExerciseDto>(untrack(toLocal));
  $effect.pre(() => {
    const fresh = toLocal();
    const k = JSON.stringify(fresh);
    if (k === untrack(() => base)) return;
    base = k;
    local = fresh;
  });

  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

  /** The ops that turn the stored row into the copy. */
  function diff(from: ProgramExerciseDto, to: ProgramExerciseDto): { ops: DraftEditOp[]; typing: boolean } {
    const ops: DraftEditOp[] = [];
    if (to.exerciseId !== from.exerciseId || to.exerciseName !== from.exerciseName) {
      ops.push(fwd(inWeek({ op: "swap", ref, ...(to.exerciseId ? { exerciseId: to.exerciseId } : {}), ...(to.exerciseName ? { exerciseName: to.exerciseName } : {}) })));
    }
    if ((to.role ?? null) !== (from.role ?? null)) ops.push(inWeek({ op: "role", ref, role: to.role ?? null }));
    if (!same(to.prescribedSets, from.prescribedSets)) ops.push(inWeek({ op: "sets", ref, sets: to.prescribedSets }));
    const cue = (to.notes ?? "") !== (from.notes ?? "");
    if (cue) ops.push(inWeek({ op: "cue", ref, notes: to.notes ?? "" }));
    return { ops, typing: cue && ops.length === 1 };
  }

  async function commit(ops: DraftEditOp[]) {
    if (!ctx) return;
    const saved = await ctx.run(ops);
    // Refused or not sent: the cells go back to what is stored.
    if (!saved) local = JSON.parse(base);
  }

  // A change on the copy is saved: at once, or once a cue's typing pauses.
  $effect(() => {
    if (!ctx) return;
    const cur = $state.snapshot(local) as ProgramExerciseDto;
    const from = untrack(() => (base ? (JSON.parse(base) as ProgramExerciseDto) : null));
    if (!from) return;
    const { ops, typing } = diff(from, cur);
    if (ops.length === 0) return;
    if (!typing) {
      void untrack(() => commit(ops));
      return;
    }
    const t = setTimeout(() => void commit(ops), 900);
    return () => clearTimeout(t);
  });

  const sets = $derived(local.prescribedSets);
  const mode = $derived(setMode(sets[0]));
  const uniform = $derived(isUniform(sets));
  const SET_COUNTS = Array.from({ length: 20 }, (_, i) => i + 1);
  const setAll = (fn: (s: PrescribedSetDto) => PrescribedSetDto) => (local.prescribedSets = patchAll(sets, fn));
  function reps(s: PrescribedSetDto, raw: string): PrescribedSetDto {
    const r = parseRange(raw);
    if (!r) return s;
    const max = Math.min(100, Math.max(1, Math.round(r.max)));
    return { ...s, reps: max, repsMin: r.min != null ? Math.round(r.min) : undefined };
  }
  let badRpe = $state<string | null>(null);
  function rpe(raw: string) {
    if (rpeIssue(raw)) {
      badRpe = raw;
      return;
    }
    badRpe = null;
    setAll((s) => withRpe(s, raw, mode));
  }

  /** The framed prescription, one line per run of sets that read the same (top set, then back-offs). */
  const lines = $derived(
    groupSets(ex.prescribedSets).map((g) => ({
      vol: `${g.count}×${g.main}`,
      load: g.kg ?? g.pct ?? "",
      effort: g.rpe ? `@RPE ${g.rpe}` : g.stop != null ? `stop @${g.stop}` : g.rir != null ? `RIR ${g.rir}` : "",
      rest: g.rest ? `· ${g.rest}` : "",
    }))
  );
  const rxWords = $derived(lines.map((l) => [l.vol, l.load, l.effort, l.rest].filter(Boolean).join(" ")).join(", "));

  const pattern = $derived.by(() => {
    const p = primaryPattern({ movementPatterns });
    return p && p in MOVEMENT_PATTERN_INFO && p !== "no_pattern" ? MOVEMENT_PATTERN_INFO[p as MovementPattern].label : null;
  });
  const isNew = $derived(!ex.exerciseId);
  const label = $derived(name || "Unmapped exercise");

  const move = (dir: "up" | "down") => ({ op: "move" as const, refs: [ref], dir });
  const below = $derived({ op: "superset" as const, ref, with: "below" as const });
  const toBlock = $derived({ op: "block" as const, refs: [ref], to: (ex.block === "prep" ? "main" : "prep") as "main" | "prep" });
</script>

<div class="row" class:edit={!!ctx} class:sel={selected} class:changed={!!mark} class:unasked={mark?.kind === "unproposed"} data-slot={ex.slot}>
  <div class="line">
    {#if ctx}
      <label class="pick">
        <input type="checkbox" checked={selected} disabled={ctx.busy} aria-label="Select {label}" onchange={() => ontoggle?.()} />
      </label>
    {/if}
    <span class="key" aria-hidden="true">{key}</span>
    <span class="who">
      {#if ex.role}<RoleChip role={ex.role as ExerciseRole} />{/if}
      <span class="name">{label}</span>
      {#if pattern}<span class="mp" title={patternTitle(movementPatterns ?? [])}>{pattern}</span>{/if}
      {#if isNew && ctx}<span class="new" title="Added to the exercise library when you approve">new</span>{/if}
      {#if mark}<span class="was">{mark.kind === "unproposed" ? "not in proposal" : "changed"}{#if mark.was} · was {mark.was}{/if}</span>{/if}
    </span>
    {#if ctx}
      <span class="acts">
        <button type="button" class="icon" aria-expanded={open} aria-label="Details for {label}" title="Details" onclick={() => (open = !open)}>
          <Icon name="chevron" />
        </button>
        <button
          type="button"
          class="icon rm"
          aria-label="Remove {label}"
          title="Remove"
          disabled={ctx.busy || !can({ op: "remove", ref })}
          onclick={() => void ctx?.run([fwd(inWeek({ op: "remove", ref }))])}
        >
          <Icon name="x" />
        </button>
      </span>
    {:else}
      <span class="rx" aria-label={rxWords}>
        {#each lines as l, i (i)}
          <span class="rxl" aria-hidden="true"><b>{l.vol}</b><span>{l.load}</span><span>{l.effort}</span><span class="rest">{l.rest}</span></span>
        {/each}
      </span>
    {/if}
  </div>

  {#if ctx}
    <div class="quick" role="group" aria-label="Sets for {label}">
      {#if grouped}
        <span class="fixed" title="Rounds are set on the group">{sets.length}</span>
      {:else}
        <SelectStepper layout="count" values={SET_COUNTS} columns={5} label="Sets, {label}" value={sets.length} disabled={ctx.busy} onchange={(n) => (local.prescribedSets = withSetCount(sets, n))} />
      {/if}
      {#if uniform && mode !== "timed"}
        <span class="w">sets ×</span>
        <InputCell figure label="Reps, {label}" placeholder={mode === "max" ? "any" : "8"} value={mode === "max" ? String(sets[0].reps || "") : repsLabel(sets[0])} disabled={ctx.busy} oncommit={(v) => setAll((s) => reps(s, v || "0"))} />
        <span class="w">reps</span>
        <InputCell figure label="Load, {label}: {weightUnit()}, or % of 1RM like 75%" placeholder="—" value={loadCell(sets[0])} disabled={ctx.busy} oncommit={(v) => setAll((s) => withLoad(s, v))} />
        <span class="w">{weightUnit()} @ RPE</span>
        <InputCell figure label="RPE, {label}" placeholder="—" invalid={badRpe != null} value={badRpe ?? rpeCell(sets[0], mode)} disabled={ctx.busy} oncommit={rpe} />
      {:else}
        <span class="w">{uniform ? "timed sets" : "sets, each set separately"} · {rxWords}</span>
        <button type="button" class="link" onclick={() => (open = true)}>Edit sets</button>
      {/if}
    </div>
    {#if badRpe}<p class="issue" role="alert">{rpeIssue(badRpe)}</p>{/if}
    {#if open}
      <div class="details">
        <ExerciseEditor
          bind:exercise={local}
          catalog={ctx.catalog}
          tag={grouped ? key : null}
          canMoveUp={can(move("up"))}
          canMoveDown={can(move("down"))}
          onmoveup={() => void ctx?.run([inWeek(move("up"))])}
          onmovedown={() => void ctx?.run([inWeek(move("down"))])}
          onremove={() => void ctx?.run([fwd(inWeek({ op: "remove", ref }))])}
          onlink={can(below) ? () => void ctx?.run([inWeek(below)]) : undefined}
          onunlink={ex.group ? () => void ctx?.run([inWeek({ op: "leave", ref })]) : undefined}
          block={ex.block === "prep" ? "prep" : "main"}
          onblock={can(toBlock) ? () => void ctx?.run([inWeek(toBlock)]) : undefined}
        />
        {#if isNew}<p class="note">New: added to the library on approve.</p>{/if}
      </div>
    {/if}
  {/if}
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
  .row.sel {
    background: var(--pulse-now-bg);
  }
  /* Marked rows get a flat tint; the "changed" / "not in proposal" label says which. */
  .row.changed {
    background: color-mix(in srgb, var(--blue) 6%, transparent);
  }
  .row.unasked {
    background: var(--warn-bg);
  }
  .line {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .pick {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 20px;
    height: 20px;
  }
  .pick input {
    margin: 0;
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
  .mp,
  .new {
    font: 500 11px/1.5 var(--font-mono);
    padding: 0 5px;
    border-radius: 4px;
    background: var(--well);
    color: var(--muted);
  }
  .new {
    background: var(--pulse-now-bg);
    color: var(--blue);
  }
  .was {
    font-size: 11.5px;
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
    color: var(--ink-2, var(--ink));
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
  .icon:hover:not(:disabled) {
    background: var(--well);
    color: var(--ink);
  }
  .icon.rm:hover:not(:disabled) {
    color: var(--bad);
  }
  .icon:disabled {
    opacity: 0.35;
    cursor: default;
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
    margin: 6px 0 0 66px;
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
    margin: 4px 0 0 66px;
    font-size: 12px;
    color: var(--bad);
  }
  .details {
    margin: 10px 0 2px 36px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg);
  }
  .note {
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--muted);
  }
  @media (pointer: coarse) {
    .icon {
      width: 40px;
      height: 40px;
    }
    .pick {
      width: 40px;
      height: 40px;
      margin: -10px;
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
    .issue {
      margin-left: 0;
    }
    .details {
      margin-left: 0;
      padding: 10px;
    }
  }
</style>
