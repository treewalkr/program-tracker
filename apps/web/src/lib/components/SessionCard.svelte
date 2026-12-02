<script module lang="ts">
  export interface SlotMark {
    kind: "changed" | "unproposed";
    /** Old value shown as "was …" (old name for swaps, old prescription parts for rx). */
    was: string | null;
  }

  /** Hand-edit controls for a draft session's rows (DraftPreview, DraftReview). */
  export interface SessionEditable {
    /** Select mode: a checkbox leads each row. */
    selecting: boolean;
    isSelected: (slot: number) => boolean;
    ontoggle: (slot: number) => void;
    /** The row's ⋯ menu (move, superset, move to session). */
    items: (slot: number) => OverflowItem[];
    disabled?: boolean;
  }
</script>

<script lang="ts">
  import type { CardioPrescriptionDto, ExerciseRole, PrescribedSetDto } from "$lib/api/types";
  import {
    blockOf,
    exerciseUnits,
    orderByBlock,
    formatPatternBalance,
    groupKind,
    groupTag,
    mainWork,
    MOVEMENT_PATTERN_INFO,
    type MovementPattern,
    patternBalance,
    primaryPattern,
    type SessionKind,
  } from "@pt/shared";
  import RoleChip from "$lib/components/RoleChip.svelte";
  import SetChips from "$lib/components/SetChips.svelte";
  import GroupTag from "$lib/components/GroupTag.svelte";
  import BlockHead from "$lib/components/BlockHead.svelte";
  import { groupSets } from "$lib/setChips";
  import { cardioLine } from "$lib/cardioLine";
  import { patternTitle } from "$lib/exerciseLibrary";
  import Icon from "$lib/ui/Icon.svelte";
  import OverflowMenu, { type OverflowItem } from "$lib/ui/OverflowMenu.svelte";

  /**
   * One prescribed session over the global `.session` row classes (client
   * detail program tab, AI draft review). Callers resolve exercise names
   * into plain strings — empty names fall back to "Unmapped exercise".
   * A role chip leads the name when the exercise has one.
   */
  interface Props {
    name: string;
    /** Track eyebrow ("Session 2" / "Cardio 1"), shown ahead of the name. */
    tag?: string;
    /** Day pill next to the name ("Thursday · due today"). */
    when?: string;
    kind?: SessionKind;
    cardio?: CardioPrescriptionDto | null;
    exercises?: {
      name: string;
      role?: ExerciseRole;
      /** Ordered tags; the tag shows the primary, the tooltip names the rest. */
      movementPatterns?: readonly string[] | null;
      sets: PrescribedSetDto[];
      /** The client's 1RM for this exercise — %1RM sets show their kg. */
      oneRepMaxKg?: number | null;
      /** 1-based raw draft index; keys `marks`. */
      slot?: number;
      /** Superset letter shared by adjacent members. */
      group?: string | null;
      /** Session block; absent = main work (or prep for the legacy movement_prep role). */
      block?: "prep" | "main";
    }[];
    /** Change marks keyed by exercise `slot` (chat draft preview). */
    marks?: Map<number, SlotMark>;
    /** Shows a quiet "Note" on each row and the session head; slot null = the whole session. */
    onnote?: (slot: number | null) => void;
    /** Slots (and 0 for the session) that already carry a note. */
    noted?: ReadonlySet<number>;
    /** Hand-edit controls; rows need a `slot`. Without it the card is read-only. */
    editable?: SessionEditable;
  }

  let { name, tag, when, kind = "exercises", cardio = null, exercises = [], marks, onnote, noted, editable }: Props = $props();

  // Prep first (a legacy movement_prep slot may sit anywhere); rows keep their `slot`, so marks still line up.
  const ordered = $derived(orderByBlock(exercises));
  const units = $derived(exerciseUnits(ordered));
  /** Sections show only when the session has movement prep, so a session without any looks as before. */
  const hasPrep = $derived(ordered.some((e) => blockOf(e) === "prep"));
  const firstMain = $derived(units.findIndex((u) => blockOf(u.items[0]) !== "prep"));

  const primaryInfo = (e: { movementPatterns?: readonly string[] | null }) => {
    const p = primaryPattern({ movementPatterns: e.movementPatterns });
    return p && p in MOVEMENT_PATTERN_INFO && p !== "no_pattern" ? MOVEMENT_PATTERN_INFO[p as MovementPattern] : null;
  };

  const hasPattern = $derived(exercises.some((e) => primaryInfo(e) !== null));

  /** Columns the session's set chips line up into (load/tempo/rest only when some set has one). */
  const cols = $derived({
    load: exercises.some((e) => groupSets(e.sets, e.oneRepMaxKg ?? null).some((g) => g.kg || g.pct)),
    tempo: exercises.some((e) => e.sets.some((s) => !!s.tempo)),
    rest: exercises.some((e) => e.sets.some((s) => !!s.restSeconds)),
  });

  /** Notation key over the columns — only the effort forms this session uses. */
  const legend = $derived.by(() => {
    const rpes = exercises.flatMap((e) => groupSets(e.sets).map((g) => g.rpe ?? ""));
    const parts: string[] = [];
    if (rpes.some((r) => r.includes("→"))) parts.push("7→8 climbs set to set");
    if (rpes.some((r) => r.includes("–"))) parts.push("7–8 is a range");
    return parts.join(" · ");
  });

  const cardioText = $derived(cardioLine(cardio));

  /**
   * One width for every framed prescription in the card, the widest one's, so the frames line up
   * instead of going ragged row by row. Measured from the runs inside (an open chip, showing its
   * words, doesn't count); 18px is the frame's 8px padding and 1px border on each side (SetChips).
   */
  function evenFrames(body: HTMLElement) {
    const measure = () => {
      let w = 0;
      for (const chip of body.querySelectorAll<HTMLElement>(".chips.aligned > .setchip:not(.ghost):not(.open)")) w = Math.max(w, chip.getBoundingClientRect().width);
      body.style.setProperty("--rx-w", w ? `${Math.ceil(w) + 18}px` : "auto");
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(body);
    const mo = new MutationObserver(measure);
    mo.observe(body, { childList: true, subtree: true, characterData: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }
</script>

<div class="session">
  <div class="session-head">
    {#if tag}<span class="track">{tag}</span>{/if}
    <h3>{name}</h3>
    {#if when}<span class="when">{when}</span>{/if}
    {#if onnote}
      <button type="button" class="note-btn head-note" class:noted={noted?.has(0)} aria-label="Note on {name}" title="Note on this session" onclick={() => onnote(null)}>
        <Icon name="comment" /><span>Note</span>
      </button>
    {/if}
  </div>
  {#if kind === "cardio" || (cardio && exercises.length === 0)}
    <div class="session-head cond-row">
      <span class="cond"><Icon name="pulse" />{cardioText}</span>
    </div>
  {:else}
    <div class="session-body" {@attach evenFrames}>
      {#if exercises.length > 1}
        <div class="exrow colhead" class:editable={!!editable} aria-hidden="true"><span></span><SetChips sets={[]} {cols} head />{#if editable}<span></span>{/if}</div>
      {/if}
      {#snippet exrow(e: (typeof exercises)[number], i: number, striped = false)}
        {@const m = e.slot != null ? marks?.get(e.slot) : undefined}
        {@const picked = !!editable && e.slot != null && editable.isSelected(e.slot)}
        <div
          class="exrow"
          class:stripe={striped}
          class:is-primary={e.role === "primary" && blockOf(e) === "main"}
          class:prep={blockOf(e) === "prep"}
          class:is-changed={!!m}
          class:is-unasked={m?.kind === "unproposed"}
          class:editable={!!editable}
          class:sel={picked}
          data-slot={e.slot}
        >
          <div class="ex">
            {#if editable?.selecting && e.slot != null}
              {@const slot = e.slot}
              <input
                type="checkbox"
                class="pick"
                checked={picked}
                disabled={editable.disabled}
                aria-label="Select {e.name || 'this exercise'}"
                onchange={() => editable.ontoggle(slot)}
              />
            {/if}
            {#if e.group}<GroupTag tag={groupTag(ordered, i) ?? e.group} />{/if}
            {#if e.role}<RoleChip role={e.role} />{/if}
            <span class="ex-name">{e.name || "Unmapped exercise"}{#if m?.was}<span class="was">was {m.was}{#if m.kind === "unproposed"}{" · not in proposal"}{/if}</span>{/if}</span>
            {#if primaryInfo(e)}
              {@const info = primaryInfo(e)!}
              <span class="mp-tag" title={patternTitle(e.movementPatterns ?? [])}>{info.label}</span>
            {/if}
            {#if onnote && e.slot != null}
              {@const slot = e.slot}
              <button type="button" class="note-btn" class:noted={noted?.has(slot)} aria-label="Note on {e.name || 'this exercise'}" title="Note on this exercise" onclick={() => onnote(slot)}>
                <Icon name="comment" /><span>Note</span>
              </button>
            {/if}
          </div>
          <SetChips sets={e.sets} oneRepMaxKg={e.oneRepMaxKg} {cols} />
          {#if editable && e.slot != null}
            <span class="rowmenu">
              <OverflowMenu items={editable.items(e.slot)} label="Edit {e.name || 'this exercise'}" disabled={editable.disabled} />
            </span>
          {/if}
        </div>
      {/snippet}
      <!-- rows stripe by exercise index; a superset is one framed, tinted block that pauses them -->
      {#each units as u, ui (u.start)}
        {#if hasPrep && ui === 0 && firstMain !== 0}<div class="blockrow"><BlockHead block="prep" /></div>{/if}
        {#if hasPrep && ui === firstMain}<div class="blockrow"><BlockHead block="main" /></div>{/if}
        {#if u.group}
          <div class="xgroup" role="group" aria-label="{groupKind(u.items.length)} {u.group}">
            <div class="grouphead">
              <span><span class="gletter">{u.group}</span><strong>{groupKind(u.items.length)}</strong></span>
              <span class="rounds">{u.items[0].sets.length} {u.items[0].sets.length === 1 ? "round" : "rounds"}</span>
            </div>
            {#each u.items as e, k (u.start + k)}{@render exrow(e, u.start + k)}{/each}
          </div>
        {:else}
          {@render exrow(u.items[0], u.start, u.start % 2 === 1)}
        {/if}
      {/each}
    </div>
    {#if hasPattern || legend}
      <!-- the notation key lives here, not over the columns: it must survive the stacked (≤660px) card -->
      <div class="balance">
        {#if hasPattern}<span>{formatPatternBalance(patternBalance(mainWork(exercises).map((e) => ({ movementPattern: primaryPattern({ movementPatterns: e.movementPatterns }), sets: e.sets }))))}</span>{/if}
        {#if legend}<span class="legend">RPE {legend}</span>{/if}
      </div>
    {/if}
    {#if cardio}
      <div class="session-head cond-row">
        <span class="cond"><Icon name="pulse" />{cardioText}</span>
      </div>
    {/if}
  {/if}
</div>

<style>
  .exrow {
    position: relative;
  }
  .exrow.is-changed::before {
    content: "~";
    position: absolute;
    left: calc(var(--row-pad-l, 14px) - 13px);
    top: 8px;
    font: 700 13px/1.4 var(--font-mono);
    color: var(--blue);
  }
  .exrow.is-unasked::before {
    color: var(--warn);
  }
  .is-primary .ex-name {
    font-weight: 600;
  }
  .blockrow {
    padding: 8px 14px 2px;
  }
  .exrow.prep .ex-name {
    color: var(--muted);
  }
  .ex-name {
    min-width: 0;
    overflow-wrap: break-word;
  }
  .was {
    display: block;
    font: 400 12px/1.4 var(--font-ui);
    color: var(--muted);
    margin-top: 2px;
  }
  .is-unasked .was {
    color: var(--warn);
  }
  .mp-tag {
    display: inline-flex;
    align-items: center;
    font: 500 11px/1 var(--font-ui);
    padding: 1px 6px;
    border-radius: 99px;
    border: 1px solid var(--line);
    background: var(--well);
    color: var(--muted);
    white-space: nowrap;
    margin-left: 6px;
  }
  /* a superset/circuit: one Well-tinted block framed by strong hairlines,
     header band on top, members split by hairlines (no stripes inside).
     Rows stay on the card's columns. */
  .xgroup {
    display: flex;
    flex-direction: column;
    background: var(--well);
    border-top: 1px solid var(--line-strong);
    border-bottom: 1px solid var(--line-strong);
  }
  .xgroup + .xgroup {
    border-top: 0;
  }
  .xgroup:last-child {
    border-bottom: 0;
  }
  .xgroup > :global(.exrow + .exrow) {
    border-top: 1px solid var(--line);
  }
  /* A1/A2 lift off the tint so the order reads first */
  .xgroup :global(.gtag) {
    background: var(--surface);
    color: var(--ink);
    border-color: var(--line-strong);
  }
  .grouphead {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 14px 5px var(--row-pad-l, 14px);
    border-bottom: 1px solid var(--line);
    font: 500 12px/1.4 var(--font-ui);
    color: var(--muted);
  }
  .grouphead strong { color: var(--ink); font-weight: 600; }
  .rounds { font: 500 11px/1.4 var(--font-mono); font-variant-numeric: tabular-nums; }
  .gletter { font: 600 11px/1 var(--font-mono); margin-right: 4px; }
  .balance {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 2px 16px;
    font-size: 12px;
    color: var(--muted);
    padding: 6px 16px 10px;
    border-top: 1px dashed var(--line);
  }
  .track {
    font: 500 11px/1 var(--font-mono);
    color: var(--muted);
    white-space: nowrap;
  }
  .cond-row { border-bottom: none; padding-bottom: 13px; }

  /* Quiet until the row is hovered or focused; always there on touch, and once a note exists. */
  .note-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 6px;
    border: 1px solid transparent;
    border-radius: 99px;
    background: none;
    font: 500 11px/1.4 var(--font-ui);
    color: var(--faint);
    cursor: pointer;
    opacity: 0;
    transition: opacity 120ms, background-color 120ms;
  }
  .note-btn :global(svg) { width: 12px; height: 12px; }
  .head-note { margin-left: auto; }
  .exrow:hover .note-btn,
  .exrow:focus-within .note-btn,
  .session-head:hover .note-btn,
  .note-btn:focus-visible { opacity: 1; }
  .note-btn:hover { background: var(--well-2); color: var(--ink); }
  .note-btn.noted { opacity: 1; color: var(--blue); }
  .note-btn.noted span { display: none; }
  @media (hover: none) { .note-btn { opacity: 1; } }
  /* A phone or a touch screen: a 44px-tall hit area around the small pill, without growing the row. */
  @media (max-width: 720px), (pointer: coarse) {
    .note-btn { position: relative; z-index: 1; min-width: 44px; justify-content: center; }
    .note-btn::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 44px; transform: translateY(-50%); }
    /* The card clips at the head's top edge, so the head's note reaches down instead. */
    .head-note::before { top: auto; bottom: -16px; transform: none; }
  }
  @media (prefers-reduced-motion: reduce) { .note-btn { transition: none; } }
  /* Hand edits: a third column for the ⋯ menu; ticked rows take the selection tint. */
  .exrow.editable {
    grid-template-columns: minmax(min(16rem, 55%), 1fr) minmax(0, auto) auto;
  }
  .exrow.sel,
  .xgroup > .exrow.sel {
    background: var(--pulse-now-bg);
  }
  .rowmenu {
    display: inline-flex;
    align-self: center;
    margin-right: -6px;
  }
  .rowmenu :global(.trigger) {
    color: var(--muted);
  }
  .pick {
    width: 16px;
    height: 16px;
    margin: 0 2px 0 0;
    accent-color: var(--blue);
    cursor: pointer;
    flex: none;
  }
  /* column labels over the aligned set chips; tight to the first row */
  .colhead { padding-top: 6px; padding-bottom: 0; }
  .legend { font: 400 11px/1.6 var(--font-mono); }
  /* stacked rows (app.css): a tag that wraps starts flush with the role chip;
     chips no longer form columns, so the labels go */
  @container session (max-width: 660px) {
    .mp-tag { margin-left: 0; }
    .colhead { display: none; }
    .exrow.editable { grid-template-columns: minmax(0, 1fr) auto auto; }
  }
  /* phone-narrow card: name and ⋯ on top, chips under them */
  @container session (max-width: 420px) {
    .exrow.editable { grid-template-columns: minmax(0, 1fr) auto; }
    .exrow.editable > .rowmenu { grid-column: 2; grid-row: 1; justify-self: end; align-self: start; }
    .exrow.editable > :global(.chips) { grid-column: 1 / -1; grid-row: 2; justify-self: start; }
  }
</style>
