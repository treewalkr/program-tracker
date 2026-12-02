<script module lang="ts">
  import type { DraftEditOp, RoleRank } from "@pt/shared";
  import type { AiDraftDto, ExerciseDto } from "$lib/api/types";
  import type { DraftEditOps } from "$lib/draftEditor.svelte";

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
    /** An edit is saving: structure edits (remove, move) wait; cell edits queue behind it. */
    busy: boolean;
    catalog: ExerciseDto[];
    /** Save the ops as the next version, after any edit saving; resolves false when it was refused. */
    run: (ops: DraftEditOps) => Promise<boolean>;
  }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { canApplyDraftEdit, MOVEMENT_PATTERN_INFO, primaryPattern, type AiProgramDraft, type DraftExerciseRef, type MovementPattern } from "@pt/shared";
  import type { ExerciseRole, PrescribedSetDto, ProgramExerciseDto } from "$lib/api/types";
  import { describeGroup, groupSets } from "$lib/setChips";
  import { isUniform, loadCell, parseRange, patchAll, restIssue, rpeCell, rpeIssue, setMode, withLoad, withRpe, withSetCount, repsLabel } from "$lib/programEdit";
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
   *
   * The cells stay live while an edit saves: a change waits its turn and works out its ops when
   * it goes (against the row as then stored), and a save landing never puts back a value the
   * trainer has changed since. Only a refused edit puts its own fields back.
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

  /** Key order and undefined keys don't count: a cell's copy ("repsMin: undefined") and the stored row compare equal. */
  const stable = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(stable)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v as object)
              .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
              .sort()
              .map((k) => [k, stable((v as Record<string, unknown>)[k])])
          )
        : v;
  const same = (a: unknown, b: unknown) => JSON.stringify(stable(a ?? null)) === JSON.stringify(stable(b ?? null));
  /** The fields an edit can change, by the op that sends them. */
  const FIELDS = ["exerciseId", "exerciseName", "role", "prescribedSets", "notes"] as const;
  const OP_FIELDS: Record<string, readonly (typeof FIELDS)[number][]> = { swap: ["exerciseId", "exerciseName"], role: ["role"], sets: ["prescribedSets"], cue: ["notes"] };
  const who = (e: Pick<ProgramExerciseDto, "exerciseId" | "exerciseName">) => `${e.exerciseId ?? ""}|${e.exerciseName ?? ""}`;
  const withFields = (to: ProgramExerciseDto, from: ProgramExerciseDto, fields: readonly (typeof FIELDS)[number][]) => {
    const out = { ...to } as Record<string, unknown>;
    for (const f of fields) {
      if (from[f] === undefined) delete out[f];
      else out[f] = JSON.parse(JSON.stringify(from[f]));
    }
    return out as unknown as ProgramExerciseDto;
  };

  /** The row as stored (JSON), and the copy the cells and the editor change. */
  let base = $state("");
  let local = $state<ProgramExerciseDto>(untrack(toLocal));
  /** The copy as last sent (what the store holds once the queue lands); null when nothing is out. */
  let sent: ProgramExerciseDto | null = null;
  let out = 0;
  /** Bumped when another exercise takes this slot: an edit queued before then is dropped. */
  let resets = 0;
  $effect.pre(() => {
    const fresh = toLocal();
    const k = JSON.stringify(fresh);
    const old = untrack(() => base);
    if (k === old) return;
    base = k;
    const cur = untrack(() => $state.snapshot(local)) as ProgramExerciseDto;
    const prev = old ? (JSON.parse(old) as ProgramExerciseDto) : null;
    // Another exercise now sits in this slot (a remove or move above): start from it.
    if (!prev || (who(fresh) !== who(prev) && who(cur) !== who(fresh))) {
      resets++;
      sent = null;
      local = fresh;
      return;
    }
    // A save landed: keep what the trainer changed and hasn't saved yet, so no value flashes back.
    const pending = FIELDS.filter((f) => !same(cur[f], prev[f]));
    const next = withFields(fresh, cur, pending);
    if (!same(next, cur)) local = next;
  });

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

  /**
   * Queue the copy's changes on `run`. The copy is taken now and the ops are worked out when its
   * turn comes (the row as stored then, against this copy), so two quick edits are two versions
   * and two Undo steps, never one.
   */
  async function commit(run: DraftRowContext["run"]) {
    out++;
    let tried: DraftEditOp[] = [];
    const at = $state.snapshot(local) as ProgramExerciseDto;
    const r = resets;
    const saved = await run(() => {
      if (r !== resets) return (tried = []);
      tried = diff(toLocal(), at).ops;
      sent = at;
      return tried;
    });
    out--;
    if (out === 0) sent = null;
    if (saved) return;
    // Refused (or editing went off): only the refused fields go back to what is stored.
    sent = null;
    const fields = [...new Set(tried.flatMap((op) => OP_FIELDS[op.op] ?? []))];
    local = withFields($state.snapshot(local) as ProgramExerciseDto, toLocal(), fields.length ? fields : FIELDS);
  }

  // A change on the copy is saved: at once, or once a cue's typing pauses. Only the copy is
  // tracked here, so a save starting or landing (`ctx` changing) never re-sends or resets it.
  $effect(() => {
    const cur = $state.snapshot(local) as ProgramExerciseDto;
    const plan = untrack(() => {
      if (!ctx || !base) return null;
      const { ops, typing } = diff(sent ?? (JSON.parse(base) as ProgramExerciseDto), cur);
      return ops.length ? { run: ctx.run, typing } : null;
    });
    if (!plan) return;
    if (!plan.typing) {
      untrack(() => void commit(plan.run));
      return;
    }
    const t = setTimeout(() => void commit(plan.run), 900);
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
  /** Rest in the row (seconds, every set): blank clears it; a bad figure stays in the cell, unsaved. */
  let badRest = $state<string | null>(null);
  /** One rest for every set (the cell sets them all); sets resting apart are edited in Details. */
  const restSame = $derived(sets.every((s) => (s.restSeconds ?? null) === (sets[0].restSeconds ?? null)));
  function rest(raw: string) {
    const t = raw.trim().replace(/\s*s(ec)?$/i, "");
    const sec = t === "" ? null : Number(t);
    if (sec !== null && (!Number.isFinite(sec) || restIssue(sec))) {
      badRest = raw;
      return;
    }
    badRest = null;
    setAll((s) => ({ ...s, restSeconds: sec ?? undefined }));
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
  /** The plain words for each line; a tap on the frame shows them in place of the notation. */
  const words = $derived(groupSets(ex.prescribedSets).map(describeGroup));
  let wordsOpen = $state(false);

  const pattern = $derived.by(() => {
    const p = primaryPattern({ movementPatterns });
    return p && p in MOVEMENT_PATTERN_INFO && p !== "no_pattern" ? MOVEMENT_PATTERN_INFO[p as MovementPattern].label : null;
  });
  const isNew = $derived(!ex.exerciseId);
  const label = $derived(name || "Unmapped exercise");

  const move = (dir: "up" | "down") => ({ op: "move" as const, refs: [ref], dir });
  const below = $derived({ op: "superset" as const, ref, with: "below" as const });
  const toBlock = $derived({ op: "block" as const, refs: [ref], to: (ex.block === "prep" ? "main" : "prep") as "main" | "prep" });
  /** A structure edit (remove, move, superset) waits for no queue: its refs are the row as shown, so it is off while an edit saves. */
  function structure(op: DraftEditOp) {
    if (!ctx || ctx.busy) return;
    void ctx.run([op]);
  }
  function remove() {
    if (!ctx || ctx.busy) return;
    open = false;
    structure(fwd(inWeek({ op: "remove", ref })));
  }
</script>

<div class="row" class:edit={!!ctx} class:sel={selected} class:changed={!!mark} class:unasked={mark?.kind === "unproposed"} data-slot={ex.slot}>
  <div class="line">
    {#if ctx}
      <label class="pick">
        <input type="checkbox" checked={selected} aria-label="Select {label}" onchange={() => ontoggle?.()} />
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
          disabled={!can({ op: "remove", ref })}
          aria-disabled={ctx.busy || undefined}
          onclick={remove}
        >
          <Icon name="x" />
        </button>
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

  {#if ctx}
    <div class="quick" role="group" aria-label="Sets for {label}">
      <!-- Each cell keeps its unit beside it: a narrow row wraps between cells, never inside one. -->
      <span class="cu">
        {#if grouped}
          <span class="fixed" title="Rounds are set on the group">{sets.length}</span>
        {:else}
          <SelectStepper layout="count" values={SET_COUNTS} columns={5} label="Sets, {label}" value={sets.length} onchange={(n) => (local.prescribedSets = withSetCount(sets, n))} />
        {/if}
        {#if uniform && mode !== "timed"}<span class="w">sets ×</span>{/if}
      </span>
      {#if uniform && mode !== "timed"}
        <span class="cu">
          <InputCell figure label="Reps, {label}" placeholder={mode === "max" ? "any" : "8"} value={mode === "max" ? String(sets[0].reps || "") : repsLabel(sets[0])} oncommit={(v) => setAll((s) => reps(s, v || "0"))} />
          <span class="w">reps</span>
        </span>
        <span class="cu">
          <InputCell figure label="Load, {label}: {weightUnit()}, or % of 1RM like 75%" placeholder="—" value={loadCell(sets[0])} oncommit={(v) => setAll((s) => withLoad(s, v))} />
          <span class="w">{weightUnit()}</span>
        </span>
        <span class="cu">
          <span class="w">@ RPE</span>
          <InputCell figure label="RPE, {label}" placeholder="—" invalid={badRpe != null} value={badRpe ?? rpeCell(sets[0], mode)} oncommit={rpe} />
        </span>
      {:else}
        <span class="w">{uniform ? "timed sets" : "sets, each set separately"} · {rxWords}</span>
        <button type="button" class="link" onclick={() => (open = true)}>Edit sets</button>
      {/if}
      {#if restSame}
        <span class="cu">
          <InputCell figure label="Rest, {label}: seconds" placeholder="—" invalid={badRest != null} value={badRest ?? String(sets[0].restSeconds ?? "")} oncommit={rest} />
          <span class="w">s rest</span>
        </span>
      {/if}
    </div>
    {#if badRpe}<p class="issue" role="alert">{rpeIssue(badRpe)}</p>{/if}
    {#if badRest}<p class="issue" role="alert">Rest is whole seconds, 0–600</p>{/if}
    {#if open}
      <div class="details">
        <ExerciseEditor
          bind:exercise={local}
          catalog={ctx.catalog}
          tag={grouped ? key : null}
          canMoveUp={can(move("up"))}
          canMoveDown={can(move("down"))}
          onmoveup={() => structure(inWeek(move("up")))}
          onmovedown={() => structure(inWeek(move("down")))}
          onremove={remove}
          onlink={can(below) ? () => structure(inWeek(below)) : undefined}
          onunlink={ex.group ? () => structure(inWeek({ op: "leave", ref })) : undefined}
          block={ex.block === "prep" ? "prep" : "main"}
          onblock={can(toBlock) ? () => structure(fwd(inWeek(toBlock))) : undefined}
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
  /* The read prescription: one framed cell, its figures lined up in columns. It may shrink; a
     narrow card puts it under the name (below). */
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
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
  .rx {
    flex: 0 1 auto;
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
    /* --rx-card: the card's columns (DraftSessionCard), so every frame in it is one width */
    grid-template-columns: var(--rx-card, minmax(44px, auto) minmax(52px, auto) minmax(58px, auto) minmax(40px, auto));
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
  .icon:disabled,
  .icon[aria-disabled="true"] {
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
  .cu {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: none;
    white-space: nowrap;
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
  /* A narrow card (as the mock's, under 460px): the name row keeps the full width (key, role,
     name, tag) and the framed prescription sits under it, its figures wrapping inside the frame. */
  @container (max-width: 459px) {
    .line {
      flex-wrap: wrap;
    }
    .rx {
      flex: 1 1 100%;
      max-width: calc(100% - 36px);
      margin-left: 36px;
      box-sizing: border-box;
    }
    .rxl {
      display: flex;
      flex-wrap: wrap;
      column-gap: 10px;
      white-space: normal;
    }
    .rxl > * {
      white-space: nowrap;
    }
    .rxl span {
      text-align: left;
    }
    .rxl span:empty {
      display: none;
    }
  }
  /* Narrow: the cells start under the key. */
  @media (max-width: 560px) {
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
