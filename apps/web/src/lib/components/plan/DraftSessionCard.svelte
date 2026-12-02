<script lang="ts">
  import {
    blockOf,
    exerciseUnits,
    formatPatternBalance,
    kindForType,
    mainWork,
    MAX_MAIN_EXERCISES,
    MAX_PREP_EXERCISES,
    orderByBlock,
    patternBalance,
    primaryPattern,
    shownExerciseOrder,
    withSetCount,
    type AiProgramDraft,
    type DraftEditOp,
    type SessionBlock,
  } from "@pt/shared";
  import { arrangeGroupOps, groupMoves } from "$lib/plan/draftWeeks";
  import type { AiDraftSessionDto, CardioPrescriptionDto, CardioTemplatesDto, ModalityDto, SessionTypeDto } from "$lib/api/types";
  import type { SlotMark } from "$lib/components/SessionCard.svelte";
  import { cardioLine } from "$lib/cardioLine";
  import { DAY_OPTIONS, dayShort, draftExercise, namedExercise, rowKeys } from "$lib/plan/draftCanvas";
  import BlockHead from "$lib/components/BlockHead.svelte";
  import ExerciseGroup from "$lib/components/ExerciseGroup.svelte";
  import ExercisePicker from "$lib/components/ExercisePicker.svelte";
  import SessionTypePicker from "$lib/components/SessionTypePicker.svelte";
  import CardioPrescriptionEditor from "$lib/components/CardioPrescriptionEditor.svelte";
  import DraftRowEditor, { type DraftRowContext } from "./DraftRowEditor.svelte";
  import InputCell from "$lib/ui/InputCell.svelte";
  import InputNote from "$lib/ui/InputNote.svelte";
  import SelectCell from "$lib/ui/SelectCell.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Icon from "$lib/ui/Icon.svelte";

  /**
   * One session of an AI draft on the plan canvas, in the mock's card: the head ("Mon · Session 1 ·
   * Loaded strength", the name), the main-work sets line under it, a "Why this session" fold, then
   * movement prep and main work with their counts ("counted 4/20"), column heads over the framed
   * prescriptions, A / A1 / B keys and supersets in their box. Editing (`ctx`), the head turns
   * into framed cells (name, type, day, note, remove), each row into DraftRowEditor, a superset's
   * rounds into a − / + stepper, each block gets an add button, and a cardio session opens its
   * prescription editor with Save.
   */
  interface Props {
    session: AiDraftSessionDto;
    /** 1-based place in the week; edit ops address it. */
    day: number;
    /** "Session 1" / "Cardio 1". */
    tag: string;
    /** Shown names and patterns, by stored slot. */
    shown: Map<number, { name: string; movementPatterns?: readonly string[] | null }>;
    marks?: Map<number, SlotMark>;
    /** Editing on (null = read only). */
    ctx?: DraftRowContext | null;
    /** Read only: the stored order is the trainer's (a hand-edited version), so it shows as stored; and the labels that rank an AI order. */
    keepOrder?: boolean;
    labels?: DraftRowContext["labels"];
    /** The week's session count: the last one can't be removed. */
    sessionCount?: number;
    types?: SessionTypeDto[];
    modalities?: ModalityDto[];
    cardioTemplates?: CardioTemplatesDto | null;
    isSelected?: (slot: number) => boolean;
    ontoggle?: (slot: number) => void;
    /** The row whose Details fold is open (by stored slot), when the canvas keeps it across saves; else the card does. */
    openSlot?: number | null;
    onopen?: (slot: number | null) => void;
  }

  let { session, day, tag, shown, marks, ctx = null, keepOrder = false, labels, sessionCount = 1, types = [], modalities = [], cardioTemplates = null, isSelected, ontoggle, openSlot = null, onopen }: Props = $props();

  const inWeek = <T extends DraftEditOp>(op: T): T => (ctx?.week != null ? { ...op, week: ctx.week } : op);
  const fwd = <T extends DraftEditOp>(op: T): T => (ctx?.forward ? { ...op, forward: true } : op);
  const run = (op: DraftEditOp) => void ctx?.run([op]);

  const cardio = $derived(session.kind === "cardio");
  /** Rows as shown: role order for an AI-made draft, the trainer's once edited; prep first. */
  const rows = $derived(
    orderByBlock(
      shownExerciseOrder(
        session.exercises.map((e, i) => ({ ...e, slot: i + 1 })),
        ctx?.labels ?? labels,
        { keepOrder: ctx?.keepOrder ?? keepOrder }
      )
    )
  );
  const keys = $derived(rowKeys(rows));
  const units = $derived(exerciseUnits(rows));
  const prepUnits = $derived(units.filter((u) => blockOf(u.items[0]) === "prep"));
  const mainUnits = $derived(units.filter((u) => blockOf(u.items[0]) !== "prep"));
  const prepN = $derived(rows.filter((e) => blockOf(e) === "prep").length);
  const mainN = $derived(rows.length - prepN);

  const typeName = $derived(session.type ?? null);
  const eyebrow = $derived([dayShort(session.weekday), tag, ...(typeName ? [typeName] : [])].join(" · "));
  const setsLine = $derived(
    cardio
      ? cardioLine(session.cardio as CardioPrescriptionDto | null)
      : formatPatternBalance(
          patternBalance(
            mainWork(rows).map((e) => ({ movementPattern: primaryPattern({ movementPatterns: shown.get(e.slot)?.movementPatterns ?? [] }), sets: e.prescribedSets }))
          )
        )
  );

  // —— a superset's head: move the group past its neighbour, or ungroup it (one version, one Undo) ——
  const moves = $derived(new Map(units.filter((u) => u.group && u.items.length > 1).map((u) => [u.start, groupMoves(rows, u.start)])));
  function arrange(start: number, change: "up" | "down" | "ungroup") {
    if (!ctx || ctx.busy) return;
    const week = ctx.week ?? ctx.draft.weeks[0]?.week ?? 1;
    const ops = arrangeGroupOps(
      ctx.draft as AiProgramDraft,
      week,
      day,
      start,
      change,
      { labels: ctx.labels, keepOrder: ctx.keepOrder, week: ctx.week != null },
      rows.map((e) => e.slot)
    );
    if (ops) void ctx.run(ops);
  }

  // —— session head (editing) ——————————————————————————————————————
  const typeId = $derived(types.find((t) => t.name === session.type)?.id);
  const fitTypes = $derived(types.filter((t) => kindForType(t.format, session.kind ?? "exercises") === (session.kind ?? "exercises")));
  let noteOpen = $state(false);
  let note = $state("");
  $effect.pre(() => {
    note = session.notes ?? "";
  });
  function saveNote() {
    if ((note.trim() || undefined) !== session.notes) run(inWeek({ op: "session", day, notes: note }));
  }

  // —— adding an exercise ——————————————————————————————————————————
  let adding = $state<SessionBlock | null>(null);
  function add(ex: { id: string; name: string }, block: SessionBlock) {
    adding = null;
    if (ctx?.busy) return;
    run(fwd(inWeek({ op: "add", day, block, exercise: draftExercise(ex, block) })));
  }
  const createNamed = async (input: Parameters<typeof namedExercise>[0]) => namedExercise(input);

  // —— cardio ——————————————————————————————————————————————————————
  let rx = $state<CardioPrescriptionDto>({ modality: "" });
  let rxBase = $state("");
  $effect.pre(() => {
    const k = JSON.stringify(session.cardio ?? null);
    if (k === rxBase) return;
    rxBase = k;
    rx = JSON.parse(k) ?? { modality: "" };
  });
  let rxOpen = $state(false);
  const rxDirty = $derived(JSON.stringify($state.snapshot(rx)) !== rxBase);

  let ownOpen = $state<number | null>(null);
  const isOpen = (slot: number) => (onopen ? openSlot : ownOpen) === slot;
  const setOpen = (slot: number | null) => (onopen ? onopen(slot) : (ownOpen = slot));

  /**
   * One set of prescription columns for the whole card: each as wide as its widest figure or head,
   * so every framed prescription is one width and the heads sit over their figures (each row sized
   * its own, so the frames went ragged). Measured from the text, not the stretched cells; a hidden
   * card measures nothing and keeps the rows' own sizing.
   */
  function evenColumns(card: HTMLElement) {
    const measure = () => {
      const w = [0, 0, 0, 0];
      const range = document.createRange();
      for (const row of card.querySelectorAll<HTMLElement>(".cols, .rxl")) {
        [...row.children].slice(0, 4).forEach((cell, k) => {
          range.selectNodeContents(cell);
          w[k] = Math.max(w[k], Math.ceil(range.getBoundingClientRect().width));
        });
      }
      if (w.every((x) => x > 0)) card.style.setProperty("--rx-card", w.map((x) => `${x}px`).join(" "));
      else card.style.removeProperty("--rx-card");
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(card);
    const mo = new MutationObserver(measure);
    mo.observe(card, { childList: true, subtree: true, characterData: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }
</script>

{#snippet rowOf(u: (typeof units)[number])}
  {#each u.items as e (e.slot)}
    {@const i = rows.indexOf(e)}
    <DraftRowEditor
      ex={e}
      {day}
      name={shown.get(e.slot)?.name ?? e.exerciseName ?? ""}
      movementPatterns={shown.get(e.slot)?.movementPatterns ?? null}
      key={keys[i]}
      grouped={!!u.group && u.items.length > 1}
      mark={marks?.get(e.slot) ?? null}
      {ctx}
      selected={isSelected?.(e.slot) ?? false}
      ontoggle={() => ontoggle?.(e.slot)}
      bind:open={() => isOpen(e.slot), (v) => (v ? setOpen(e.slot) : isOpen(e.slot) && setOpen(null))}
    />
  {/each}
{/snippet}

{#snippet units_(list: typeof units)}
  {#each list as u (u.start)}
    {#if u.group && u.items.length > 1}
      {@const first = u.items[0]}
      <div class="grp">
        <ExerciseGroup
          group={keys[rows.indexOf(first)].replace(/\d+$/, "")}
          count={u.items.length}
          rounds={first.prescribedSets.length}
          onrounds={ctx ? (n) => run(inWeek({ op: "sets", ref: { day, slot: first.slot }, sets: withSetCount(first.prescribedSets, n) })) : undefined}
          onmoveup={ctx ? () => arrange(u.start, "up") : undefined}
          onmovedown={ctx ? () => arrange(u.start, "down") : undefined}
          onungroup={ctx ? () => arrange(u.start, "ungroup") : undefined}
          canMoveUp={!ctx?.busy && moves.get(u.start)?.up}
          canMoveDown={!ctx?.busy && moves.get(u.start)?.down}
        >
          {@render rowOf(u)}
        </ExerciseGroup>
      </div>
    {:else}
      {@render rowOf(u)}
    {/if}
  {/each}
{/snippet}

{#snippet adder(block: SessionBlock)}
  {@const full = block === "prep" ? prepN >= MAX_PREP_EXERCISES : mainN >= MAX_MAIN_EXERCISES}
  <div class="add">
    {#if adding === block && ctx}
      <div class="picker">
        <ExercisePicker value="" catalog={ctx.catalog} label={block === "prep" ? "Movement prep to add" : "Exercise to add"} onpick={(ex) => add(ex, block)} oncreate={createNamed} />
        <Button variant="ghost" small onclick={() => (adding = null)}>Cancel</Button>
      </div>
    {:else}
      <button
        type="button"
        class="addex"
        disabled={!ctx || ctx.busy || full}
        title={full ? `${block === "prep" ? "Movement prep" : "Main work"} holds up to ${block === "prep" ? MAX_PREP_EXERCISES : MAX_MAIN_EXERCISES} exercises` : undefined}
        onclick={() => (adding = block)}
      >
        <Icon name="plus" />{block === "prep" ? "Movement prep" : "Exercise"}
      </button>
    {/if}
  </div>
{/snippet}

<article class="sess" class:cardio class:editing={!!ctx} aria-label="{tag}: {session.name}" data-day={day} {@attach evenColumns}>
  {#if ctx}
    <div class="head edit">
      <small class="eyb">{tag}</small>
      <InputCell label="Name of {tag}" value={session.name} maxlength={160} oncommit={(v) => v.trim() && run(fwd(inWeek({ op: "session", day, name: v.trim() })))} />
      <div class="ctl">
        <SessionTypePicker
          small
          value={typeId}
          format={session.kind ?? "exercises"}
          types={fitTypes}
          label="Session type for {tag}"
          onpick={(t) => run(fwd(inWeek({ op: "session", day, type: t.name })))}
        />
        <SelectCell label="Day for {tag}" options={DAY_OPTIONS} value={String(session.weekday ?? 0)} onchange={(v) => run(inWeek({ op: "session", day, weekday: Number(v) || null }))} />
        {#if !noteOpen && !session.notes}
          <Button small onclick={() => (noteOpen = true)}>{#snippet icon()}<Icon name="plus" />{/snippet}Note</Button>
        {/if}
        <span class="grow"></span>
        <ConfirmButton
          label="Remove"
          confirmLabel="Remove {tag}?"
          variant="danger"
          class="ghost"
          small
          disabled={ctx.busy || sessionCount <= 1}
          onconfirm={() => run(fwd(inWeek({ op: "removeSession", day })))}
        />
      </div>
    </div>
    {#if noteOpen || session.notes}
      <div class="notebox">
        <InputNote label="Notes for {tag}" hideLabel rows={2} maxlength={2000} placeholder="A note for this session, like “keep it short on Fridays”" bind:value={note} onblur={saveNote} />
      </div>
    {/if}
  {:else}
    <div class="head">
      <small class="eyb">{eyebrow}</small>
      <b class="nm">{session.name || "Untitled"}</b>
    </div>
  {/if}

  {#if setsLine}
    <p class="setsline">{#if cardio}<Icon name="pulse" />{/if}{setsLine}</p>
  {/if}
  {#if session.notes && !ctx}
    <details class="why">
      <summary>Why this session</summary>
      <p>{session.notes}</p>
    </details>
  {/if}

  {#if cardio}
    {#if ctx && !rxOpen}
      <div class="add"><Button small onclick={() => (rxOpen = true)}>{#snippet icon()}<Icon name="pencil" />{/snippet}Edit cardio</Button></div>
    {:else if ctx}
      <div class="cardio-edit">
        <CardioPrescriptionEditor bind:cardio={rx} {modalities} templates={cardioTemplates} />
        <div class="cardio-foot">
          <Button small variant="ghost" onclick={() => { rx = JSON.parse(rxBase) ?? { modality: "" }; rxOpen = false; }}>{rxDirty ? "Cancel" : "Close"}</Button>
          <Button small variant="primary" disabled={!rxDirty || ctx.busy || !rx.modality} onclick={() => run(inWeek({ op: "cardio", day, cardio: $state.snapshot(rx) as never }))}>Save cardio</Button>
        </div>
      </div>
    {/if}
  {:else}
    {#if prepN > 0 || ctx}
      <section class="blk" aria-label="Movement prep">
        <div class="bh"><BlockHead block="prep"><span class="cnt">{prepN}/{MAX_PREP_EXERCISES}</span></BlockHead></div>
        {@render units_(prepUnits)}
        {#if ctx}{@render adder("prep")}{/if}
      </section>
    {/if}
    <section class="blk" aria-label="Main work">
      <div class="bh"><BlockHead block="main"><span class="cnt">{mainN}/{MAX_MAIN_EXERCISES}</span></BlockHead></div>
      {#if !ctx && mainN > 1}
        <div class="colh" aria-hidden="true"><span></span><span class="cols"><span>sets×reps</span><span>load</span><span>effort</span><span>rest</span></span></div>
      {/if}
      {@render units_(mainUnits)}
      {#if mainN === 0}<p class="none">Needs one main exercise. Movement prep isn't counted.</p>{/if}
      {#if ctx}{@render adder("main")}{/if}
    </section>
  {/if}
</article>

<style>
  .sess {
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    min-width: 0;
    /* The rows lay out by the card's width (a side panel or a phone), as the mock's blocks do. */
    container-type: inline-size;
  }
  .head {
    padding: 10px 12px 8px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-bottom: 1px solid var(--line);
    background: var(--well);
    border-radius: 6px 6px 0 0;
  }
  .eyb {
    font: 500 11px/1.4 var(--font-mono);
    color: var(--muted);
  }
  .nm {
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }
  .head.edit {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 8px 10px;
  }
  .ctl {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .grow {
    flex: 1;
  }
  .notebox {
    padding: 8px 12px;
    border-bottom: 1px solid var(--line);
  }
  .setsline {
    margin: 0;
    padding: 6px 12px;
    border-bottom: 1px solid var(--line);
    font: 500 12px/1.5 var(--font-mono);
    color: var(--ink);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .setsline :global(svg) {
    width: 13px;
    height: 13px;
    color: var(--muted);
  }
  .cardio .setsline {
    border-bottom: 0;
    font-family: var(--font-ui);
  }
  .cardio.editing .setsline {
    border-bottom: 1px solid var(--line);
  }
  .why {
    border-bottom: 1px solid var(--line);
    font-size: 12.5px;
  }
  .why summary {
    padding: 6px 12px;
    cursor: pointer;
    color: var(--muted);
  }
  .why p {
    margin: 0;
    padding: 0 12px 8px 26px;
    color: var(--ink);
    white-space: pre-line;
  }
  .blk + .blk {
    border-top: 1px solid var(--line);
  }
  .bh {
    padding: 8px 12px 4px;
  }
  .cnt {
    font: 500 11px var(--font-mono);
    color: var(--muted);
  }
  .colh {
    display: flex;
    justify-content: space-between;
    padding: 0 12px 2px;
  }
  .cols {
    display: grid;
    grid-template-columns: var(--rx-card, var(--rx-cols));
    column-gap: 10px;
    padding: 0 9px;
    font: 500 11px var(--font-ui);
    color: var(--muted);
  }
  .cols span {
    text-align: right;
  }
  .cols span:first-child {
    text-align: left;
  }
  .grp {
    padding: 4px 12px 8px;
  }
  .grp :global(.gbody) {
    min-width: 0;
  }
  .none {
    margin: 0;
    padding: 4px 12px 10px;
    font-size: 12px;
    color: var(--bad);
  }
  .add {
    padding: 6px 12px 10px;
  }
  .addex {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    padding: 0 10px;
    border: 1px dashed var(--blue-line, var(--line));
    border-radius: 6px;
    background: none;
    color: var(--blue);
    font: 500 12.5px var(--font-ui);
    cursor: pointer;
  }
  .addex :global(svg) {
    width: 13px;
    height: 13px;
  }
  .addex:disabled {
    color: var(--faint);
    border-color: var(--line);
    cursor: default;
  }
  .picker {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .cardio-edit {
    padding: 10px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .cardio-foot {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }
  @media (pointer: coarse) {
    .addex {
      min-height: 40px;
    }
  }
  @container (max-width: 459px) {
    .colh {
      display: none;
    }
  }
</style>
