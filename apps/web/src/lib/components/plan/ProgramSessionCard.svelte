<script lang="ts">
  import { tick } from "svelte";
  import {
    blockOf,
    dissolveGroup,
    exerciseUnits,
    formatPatternBalance,
    kindForType,
    linkWithNext,
    mainWork,
    MAX_MAIN_EXERCISES,
    MAX_PREP_EXERCISES,
    movementPrep,
    moveToBlock,
    moveUnit,
    oneRepMaxKg,
    sessionsPatternBalance,
    sessionTag,
    setGroupRounds,
    unlink,
    type HrZone,
    type OneRepMaxes,
    type SessionBlock,
  } from "@pt/shared";
  import type {
    CardioTemplateDto,
    CardioTemplateInput,
    CardioTemplatesDto,
    ExerciseDto,
    ExerciseInput,
    ModalityDto,
    ProgramExerciseDto,
    ProgramSessionDto,
    SessionLogDto,
    SessionTypeDto,
    SessionTypeInput,
  } from "$lib/api/types";
  import { cardioLine, sessionLogTag } from "$lib/cardioLine";
  import { extraSets, logDateLabel, loggedSetLabel, setsForExercise } from "$lib/programLogs";
  import { DAY_OPTIONS, rowKeys } from "$lib/plan/draftCanvas";
  import { rpeKey } from "$lib/setChips";
  import BlockHead from "$lib/components/BlockHead.svelte";
  import ExerciseGroup from "$lib/components/ExerciseGroup.svelte";
  import ExercisePicker from "$lib/components/ExercisePicker.svelte";
  import SessionHeadEditor from "$lib/components/SessionHeadEditor.svelte";
  import SessionTypePicker from "$lib/components/SessionTypePicker.svelte";
  import InputCell from "$lib/ui/InputCell.svelte";
  import SelectCell from "$lib/ui/SelectCell.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Button from "$lib/ui/Button.svelte";
  import ProgramExerciseRow from "./ProgramExerciseRow.svelte";

  /**
   * One session of a saved program in the plan chat's program panel, in the draft canvas's card:
   * the head ("Mon · Session 1 · Loaded strength", the name), the sets line, the logged tag
   * ("✓ Logged Fri 27 Nov", by member), movement prep and main work with their counts, supersets
   * in their box and what was logged under each exercise. Editing, the head turns into framed
   * cells (name, type, day, details, remove), each row into ProgramExerciseRow's cells, a
   * superset's rounds into a − / + stepper, and each block gets an add button. Details opens the
   * program page's SessionHeadEditor (notes, cardio). Every change lands on `session` in place;
   * the panel commits it (Undo step, forward edits) when focus leaves the card.
   */
  interface Props {
    session: ProgramSessionDto;
    /** "Mon" / "Any day". */
    dayName: string;
    editing: boolean;
    /** The session's logs in this week, oldest first. */
    logs: SessionLogDto[];
    catalog: ExerciseDto[];
    types: SessionTypeDto[];
    modalities: ModalityDto[];
    cardioTemplates: CardioTemplatesDto | null;
    zones: readonly HrZone[] | null;
    oneRepMaxes: OneRepMaxes | null;
    patternsOf: (exerciseId: string) => string[];
    /** Details (SessionHeadEditor) open. */
    details: boolean;
    timed: (e: Pick<ProgramExerciseDto, "id" | "exerciseId">) => boolean;
    nameOf: (exerciseId: string) => string;
    nextSeqFor: (kind: ProgramSessionDto["kind"]) => number;
    ondetails: (open: boolean) => void;
    onexercises: (list: ProgramExerciseDto[]) => void;
    onadd: (block: SessionBlock, ex: ExerciseDto) => void;
    onday: (weekday: number | null) => void;
    onremove: () => void;
    ontype: (t: SessionTypeDto) => void;
    oncreatetype: (input: SessionTypeInput) => Promise<SessionTypeDto>;
    oncreate: (input: ExerciseInput) => Promise<ExerciseDto>;
    onsavetemplate: (input: CardioTemplateInput) => Promise<CardioTemplateDto>;
    oninvalid: (message: string | null) => void;
    /** Focus left the card: the panel commits its edits. */
    onleave: () => void;
    /** Beside Main work's + Exercise while editing, as the mock's blank draft says it ("or ask in the chat"). */
    addHint?: string | null;
  }

  let {
    session = $bindable(),
    dayName,
    editing,
    logs,
    catalog,
    types,
    modalities,
    cardioTemplates,
    zones,
    oneRepMaxes,
    patternsOf,
    details,
    timed,
    nameOf,
    nextSeqFor,
    ondetails,
    onexercises,
    onadd,
    onday,
    onremove,
    ontype,
    oncreatetype,
    oncreate,
    onsavetemplate,
    oninvalid,
    onleave,
    addHint = null,
  }: Props = $props();

  const cardio = $derived(session.kind === "cardio");
  const tag = $derived(sessionTag(session));
  const list = $derived(session.exercises);
  /** The RPE key under main work: only the effort forms its sets use. */
  const legend = $derived(rpeKey(list.filter((e) => e.block !== "prep").map((e) => e.prescribedSets)));
  const keys = $derived(rowKeys(list));
  const units = $derived(exerciseUnits(list));
  const prepUnits = $derived(units.filter((u) => blockOf(u.items[0]) === "prep"));
  const mainUnits = $derived(units.filter((u) => blockOf(u.items[0]) !== "prep"));
  const prepN = $derived(movementPrep(list).length);
  const mainN = $derived(list.length - prepN);
  const patternOf = (id: string) => patternsOf(id)[0] ?? null;
  const setsLine = $derived(
    cardio
      ? cardioLine(session.cardio ?? null)
      : mainWork(list).length
        ? formatPatternBalance(sessionsPatternBalance([session], patternOf))
        : editing && !list.length
          ? "no exercises"
          : "",
  );
  /** The session type, by name, or looked up by id when the stored session carries only the id. */
  const typeName = $derived(session.typeName ?? (session.typeId ? types.find((t) => t.id === session.typeId)?.name : null) ?? null);
  /** "Mon · Session 1 · Loaded strength". */
  const eyebrow = $derived([dayName, tag, ...(typeName ? [typeName] : [])].join(" · "));
  const fitTypes = $derived(types.filter((t) => kindForType(t.format, session.kind) === session.kind));
  const logTag = $derived(logs.length ? sessionLogTag(logs) : null);
  const byMember = $derived(logs.some((l) => l.loggedBy === "client"));

  /** Logged sets against an exercise, one line per log. */
  const loggedFor = (e: ProgramExerciseDto) =>
    logs
      .map((l) => ({ id: l.id, date: logDateLabel(l.date), sets: setsForExercise(l, e).map((d) => loggedSetLabel(d, timed(e))) }))
      .filter((l) => l.sets.length > 0);

  let adding = $state<SessionBlock | null>(null);
  function add(ex: ExerciseDto, block: SessionBlock) {
    adding = null;
    onadd(block, ex);
  }

  let el = $state<HTMLElement | null>(null);
  /** Removed: focus goes to the next session's name (else the one before), never the page. */
  async function remove() {
    const all = [...(el?.parentElement?.closest("[role=tabpanel], .body, aside") ?? document).querySelectorAll<HTMLElement>("article.sess")];
    const i = el ? all.indexOf(el) : -1;
    const to = all[i + 1] ?? all[i - 1] ?? null;
    onremove();
    await tick();
    if (to?.isConnected) (to.querySelector<HTMLElement>("input, button") ?? to).focus();
  }
  function leave(e: FocusEvent) {
    const to = e.relatedTarget as Node | null;
    if (to && el?.contains(to)) return;
    onleave();
  }
</script>

{#snippet rowOf(u: (typeof units)[number])}
  {#each u.items as e, k (e.id)}
    {@const ei = u.start + k}
    {@const first = ei === 0}
    {@const last = ei === list.length - 1}
    <ProgramExerciseRow
      bind:exercise={session.exercises[ei]}
      key={keys[ei]}
      grouped={!!u.group && u.items.length > 1}
      movementPatterns={patternsOf(e.exerciseId)}
      oneRepMaxKg={oneRepMaxKg(oneRepMaxes, e.exerciseId)}
      logged={loggedFor(e)}
      {editing}
      {catalog}
      session={list}
      canMoveUp={!first}
      canMoveDown={!last}
      onmoveup={() => onexercises(moveUnit(list, ei, -1))}
      onmovedown={() => onexercises(moveUnit(list, ei, 1))}
      onremove={() => onexercises(list.filter((_, j) => j !== ei))}
      onlink={ei < list.length - 1 && blockOf(list[ei + 1]) === blockOf(e) ? () => onexercises(linkWithNext(list, ei)) : undefined}
      onunlink={e.group ? () => onexercises(unlink(list, ei)) : undefined}
      block={blockOf(e)}
      onblock={blockOf(e) === "prep"
        ? mainN < MAX_MAIN_EXERCISES
          ? () => onexercises(moveToBlock(list, ei, "main"))
          : undefined
        : prepN < MAX_PREP_EXERCISES && mainN > 1
          ? () => onexercises(moveToBlock(list, ei, "prep"))
          : undefined}
      {oncreate}
      oninvalid={(m) => oninvalid(m && `${tag} · ${e.exerciseName ?? "Exercise"}: ${m}`)}
    />
  {/each}
{/snippet}

{#snippet units_(us: typeof units)}
  {#each us as u, ui (u.items[0].id)}
    {#if u.group && u.items.length > 1}
      {@const g = u.group}
      <div class="grp">
        <ExerciseGroup
          group={keys[u.start].replace(/\d+$/, "")}
          count={u.items.length}
          rounds={u.items[0].prescribedSets.length}
          onrounds={editing ? (n) => onexercises(setGroupRounds(list, g, n)) : undefined}
          canMoveUp={ui > 0}
          canMoveDown={ui < us.length - 1}
          onmoveup={editing ? () => onexercises(moveUnit(list, u.start, -1, "unit")) : undefined}
          onmovedown={editing ? () => onexercises(moveUnit(list, u.start, 1, "unit")) : undefined}
          onungroup={editing ? () => onexercises(dissolveGroup(list, g)) : undefined}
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
    {#if adding === block}
      <div class="picker">
        <ExercisePicker value="" {catalog} label={block === "prep" ? "Movement prep to add" : "Exercise to add"} onpick={(ex) => add(ex, block)} {oncreate} />
        <Button small variant="ghost" onclick={() => (adding = null)}>Cancel</Button>
      </div>
    {:else}
      <button
        type="button"
        class="addex"
        disabled={full}
        title={full ? `${block === "prep" ? "Movement prep" : "Main work"} holds up to ${block === "prep" ? MAX_PREP_EXERCISES : MAX_MAIN_EXERCISES} exercises` : undefined}
        onclick={() => (adding = block)}
      >
        <Icon name="plus" />{block === "prep" ? "Movement prep" : "Exercise"}
      </button>
      {#if block === "main" && addHint && !full}<span class="addhint">{addHint}</span>{/if}
    {/if}
  </div>
{/snippet}

<article bind:this={el} class="sess" class:cardio class:editing aria-label="{tag}: {session.name}" id="sess-{session.id}" onfocusout={leave}>
  {#if editing && details}
    <div class="details">
      <SessionHeadEditor
        bind:session
        {types}
        {oncreatetype}
        {ontype}
        {nextSeqFor}
        {onday}
        onremove={remove}
        onclose={() => ondetails(false)}
        {modalities}
        templates={cardioTemplates}
        {zones}
        {onsavetemplate}
      />
    </div>
  {:else if editing}
    <div class="head edit">
      <small class="eyb">{tag}</small>
      <InputCell label="Name of {tag}" value={session.name} placeholder="Untitled" maxlength={160} oncommit={(v) => v.trim() && (session.name = v.trim())} />
      <!-- Remove sits in the name's line, so a phone's controls keep one row and it never wraps alone. -->
      <span class="rmv"><ConfirmButton label="Remove" confirmLabel="Remove {tag}?" variant="danger" class="ghost" small onconfirm={remove} /></span>
      <div class="ctl">
        <SessionTypePicker
          small
          value={session.typeId}
          format={session.kind}
          types={fitTypes}
          label="Session type for {tag}"
          oncreate={oncreatetype}
          onpick={(t) => {
            session.typeId = t.id;
            session.typeName = t.name;
            ontype(t);
          }}
        />
        <SelectCell label="Day for {tag}" options={DAY_OPTIONS} value={String(session.weekday ?? 0)} onchange={(v) => onday(Number(v) || null)} />
        <Button small onclick={() => ondetails(true)}><Icon name={cardio ? "pulse" : "pencil"} />{cardio ? "Edit cardio" : session.notes ? "Notes" : "Note"}</Button>
      </div>
    </div>
  {:else}
    <div class="head">
      <small class="eyb">{eyebrow}</small>
      <b class="nm">{session.name || "Untitled"}</b>
    </div>
  {/if}

  {#if setsLine}
    <p class="setsline">{#if cardio}<Icon name="pulse" />{/if}{setsLine}{#if prepN > 0 && !cardio}<span class="pn"> · prep {prepN} not counted</span>{/if}</p>
  {/if}
  {#if !cardio && mainN === 0}
    <!-- A to-do, not an error: the save blocker in the foot says the same with its weeks. -->
    <p class="warnband"><b class="bang" aria-hidden="true">!</b>Needs one main exercise. Movement prep isn't counted.</p>
  {/if}
  {#if session.notes && !(editing && details)}
    <p class="notes">{session.notes}</p>
  {/if}

  {#if logTag}
    <div class="logged">
      <span class="ltag" class:not-done={!logTag.done}>{#if logTag.done}<Icon name="check" />{/if}{logTag.text}</span>
      {#if byMember}<span class="pill neutral by">by member</span>{/if}
      {#each logs as l (l.id)}
        {#if cardio && l.cardio}<span class="lchip" class:skipped={!!l.cardio.skipped}>{cardioLine(l.cardio)}{#if l.cardio.skipped && logTag.done} · not done{/if}</span>{/if}
        {#if l.notes}<p class="lnote">{l.notes}</p>{/if}
        {@const extras = cardio ? [] : extraSets(l, list)}
        {#if extras.length > 0}
          <p class="lnote">Also logged ({logDateLabel(l.date)}): {extras.map((x) => `${nameOf(x.exerciseId)} ${loggedSetLabel(x, false)}`).join(" · ")}</p>
        {/if}
      {/each}
    </div>
  {/if}

  {#if !cardio}
    {#if prepN > 0 || editing}
      <section class="blk" aria-label="Movement prep">
        <div class="bh"><BlockHead block="prep"><span class="cnt">{prepN}/{MAX_PREP_EXERCISES}</span></BlockHead></div>
        {@render units_(prepUnits)}
        {#if editing}{@render adder("prep")}{/if}
      </section>
    {/if}
    <section class="blk" aria-label="Main work">
      <div class="bh"><BlockHead block="main"><span class="cnt">{mainN}/{MAX_MAIN_EXERCISES}</span></BlockHead></div>
      {#if !editing && mainN > 1}
        <div class="colh" aria-hidden="true"><span></span><span class="cols"><span>sets×reps</span><span>load</span><span>effort</span><span>rest</span></span></div>
      {/if}
      {@render units_(mainUnits)}
      {#if editing}{@render adder("main")}{/if}
      {#if !editing && legend}<p class="rpekey">RPE {legend}</p>{/if}
    </section>
  {/if}
</article>

<style>
  .sess {
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    min-width: 0;
    scroll-margin-top: 12px;
    --rx-cols: 52px 66px 72px 50px;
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
  .rpekey {
    margin: 0;
    padding: 6px 12px 8px;
    font: 500 11px/1.4 var(--font-mono);
    color: var(--muted);
    border-top: 1px solid var(--line-soft);
  }
  .head.edit {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px 10px;
  }
  .rmv {
    display: flex;
  }
  .rmv :global(.btn) {
    padding-inline: 6px;
  }
  .ctl {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .ctl :global(.btn svg) {
    width: 13px;
    height: 13px;
  }
  .details {
    padding: 12px 24px;
    border-bottom: 1px solid var(--line);
  }
  .setsline {
    margin: 0;
    padding: 6px 12px;
    border-bottom: 1px solid var(--line);
    font: 500 12px/1.5 var(--font-mono);
    color: var(--ink);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .setsline .pn {
    color: var(--muted);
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
  .notes {
    margin: 0;
    padding: 6px 12px;
    border-bottom: 1px solid var(--line);
    font-size: 12.5px;
    color: var(--muted);
    white-space: pre-line;
  }
  .logged {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--line);
  }
  .cardio .logged {
    border-top: 1px solid var(--line);
    border-bottom: 0;
  }
  .ltag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 8px;
    border: 1px solid var(--good-line);
    border-radius: 99px;
    background: var(--good-bg);
    color: var(--good);
    font: 500 12px var(--font-ui);
  }
  .ltag :global(svg) {
    width: 12px;
    height: 12px;
  }
  .ltag.not-done {
    border-color: var(--line);
    background: var(--well);
    color: var(--muted);
  }
  .by {
    font-size: 11.5px;
  }
  .lchip {
    font: 500 11.5px/1.5 var(--font-mono);
    padding: 0 6px;
    border-radius: 4px;
    background: var(--well);
    color: var(--ink);
  }
  .lchip.skipped {
    background: none;
    color: var(--muted);
    padding: 0;
  }
  .lnote {
    flex-basis: 100%;
    margin: 0;
    font-size: 12px;
    color: var(--muted);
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
    grid-template-columns: var(--rx-cols);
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
  /* Attention Amber, full width under the head: a session still waiting for its main exercise. */
  .warnband {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 6px 12px;
    border-bottom: 1px solid var(--warn-line);
    background: var(--warn-bg);
    color: var(--warn-ink);
    font-size: 12px;
    line-height: 1.45;
  }
  .bang {
    flex: none;
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    border: 1.5px solid var(--warn);
    border-radius: 99px;
    color: var(--warn);
    font: 700 11px/1 var(--font-ui);
  }
  .add {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    padding: 6px 12px 10px;
  }
  .addhint {
    font-size: 12px;
    color: var(--faint);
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
    flex: 1 1 100%;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  @media (pointer: coarse) {
    .addex {
      min-height: 40px;
    }
  }
  @media (max-width: 560px) {
    .colh {
      display: none;
    }
    .details {
      padding: 10px 22px;
    }
  }
</style>
