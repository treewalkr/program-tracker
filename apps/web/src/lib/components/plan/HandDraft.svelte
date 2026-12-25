<script lang="ts">
  import { onMount, tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { page } from "$app/state";
  import {
    SCHEME_PRESETS,
    addExercise,
    addSet,
    formatPatternBalance,
    localDateOf,
    mainWork,
    nextSeq,
    normalizeGroups,
    orderByBlock,
    profileOn,
    sessionsByWeekday,
    sessionsPatternBalance,
    type HrZones,
    type ProgramSession,
    type SessionBlock,
    type SessionKind,
  } from "@pt/shared";
  import { api } from "$lib/api";
  import type {
    CardioTemplatesDto,
    ClientDto,
    ExerciseDto,
    ExerciseInput,
    ModalityDto,
    PeriodizationSchemeDto,
    ProgramDto,
    SessionTypeDto,
    TrainingGoalDto,
  } from "$lib/api/types";
  import { clearDraft, readDraft, writeDraft } from "$lib/localDraft";
  import type { DraftForm } from "$lib/programForm";
  import { loadPlanHand } from "$lib/pageLoads";
  import { timedIdsOfWeek } from "$lib/programLogs";
  import { weekPlanLabel } from "$lib/format";
  import { uuid } from "$lib/uuid";
  import { liftFeedback } from "$lib/feedback/lift";
  import {
    HAND_WEEKS,
    MAX_HAND_SESSIONS,
    PRESET,
    blankHandDraft,
    blankName,
    emptySession,
    fromDraftForm,
    handBlocker,
    handDraftKey,
    handFillBlocker,
    handFillWeeks,
    handKeeper,
    handProgramInput,
    handSchemeName,
    handSchemeWeeks,
    handSessionLabel,
    nextFreeDay,
    pickHandScheme,
    readHandDraft,
    toDraftForm,
    weekCover,
    type HandDraft,
  } from "$lib/plan/handDraft";
  import { DAY_OPTIONS } from "$lib/plan/draftCanvas";
  import AddButton from "$lib/ui/AddButton.svelte";
  import Button from "$lib/ui/Button.svelte";
  import CloseButton from "$lib/ui/CloseButton.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import InputNote from "$lib/ui/InputNote.svelte";
  import InputRename from "$lib/ui/InputRename.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import SelectGrouped from "$lib/ui/SelectGrouped.svelte";
  import SelectStepper from "$lib/ui/SelectStepper.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";
  import type { SelectOption } from "$lib/ui/select/options";
  import DirChip from "$lib/components/DirChip.svelte";
  import WeekPlanRows from "$lib/components/WeekPlanRows.svelte";
  import PasteImport from "$lib/components/PasteImport.svelte";
  import TrainingGoalPicker from "$lib/components/TrainingGoalPicker.svelte";
  import { keptGoal, nextBlockGoal } from "$lib/trainingGoals";
  import { roleEntries } from "$lib/roleGates";
  import ProgramSessionCard from "./ProgramSessionCard.svelte";
  import { focusCanvasHead } from "./PlanCanvas.svelte";
  import type { HandCardDraft } from "./HandTurn.svelte";

  /**
   * The plan chat's hand-built draft (`/plan/[clientId]?hand=blank|paste`), in the canvas beside
   * the chat, laid out as the mock's blank draft:
   *
   * - the head: the name (renamed in place), "Not saved", close;
   * - the meta row: the scheme (opens the Plan tab), sessions a week as − / +, the days;
   * - tabs: Plan (scheme, phases, length, Same or A/B weeks, description) and the week the trainer
   *   writes (or Week A and Week B), its sessions in the program panel's cards;
   * - the foot: what still blocks a save, naming the weeks ("Weeks 1–4 · Session 2 needs a main
   *   exercise"), Save & fill with AI and Save as draft.
   *
   * `paste` opens Paste notes here first: "Use this" fills the draft, which then reads as above.
   * It stays on this device until it is saved (`localDraft`), as the new-program builder works: a
   * half-built week isn't a valid program, so it never becomes a generation.
   */
  interface Props {
    clientId: string;
    /** The member's first name. */
    member: string;
    /** No program yet: saving creates the member's first. */
    first: boolean;
    /** Start in Paste notes, or the draft itself. */
    start: "blank" | "paste";
    /** A scheme to start a new blank draft from (`preset:<key>` or the trainer's scheme id). */
    scheme?: string | null;
    onclose: () => void;
    /** Paste notes became the draft: the page keeps `?hand=blank` so a reload opens it. */
    onstart?: (start: "blank" | "paste") => void;
    /**
     * Saved as a draft program; `fill`: the weeks the AI writes next (W2 on, or W3 on with A/B).
     * `clientId` is the member it was saved for: the page may have moved to another one meanwhile.
     */
    onsaved: (program: ProgramDto, fill: number[] | null, clientId: string) => void;
    /** The draft was thrown away. */
    ondiscard?: () => void;
    /** The draft as its chat card shows it, reported as it changes. */
    onsummary?: (draft: HandCardDraft) => void;
  }

  let { clientId, member, first, start, scheme = null, onclose, onstart, onsaved, ondiscard, onsummary }: Props = $props();

  let client = $state<ClientDto | null>(null);
  let catalog = $state<ExerciseDto[]>([]);
  let types = $state<SessionTypeDto[]>([]);
  let schemes = $state<PeriodizationSchemeDto[]>([]);
  let hidden = $state<string[]>([]);
  /** The trainer's goals; null = they couldn't be read (the picker holds what the draft has). */
  let goals = $state<TrainingGoalDto[] | null>(null);
  /** The goal a new draft opens with: the member's current block's. */
  let startGoal: string | null = null;
  const roles = $derived(roleEntries(page.data.session));
  async function addGoal(name: string) {
    const created = await api.createTrainingGoal(name);
    goals = [...(goals ?? []), created];
    return created;
  }
  const goalName = $derived(goals?.find((g) => g.id === h?.goalId)?.name ?? null);
  let modalities = $state<ModalityDto[]>([]);
  let cardioTemplates = $state<CardioTemplatesDto | null>(null);
  let zones = $state<HrZones | null>(null);
  let loadError = $state<string | null>(null);

  let h = $state<HandDraft | null>(null);
  let mode = $state<"hand" | "paste">("hand");
  let tab = $state<"plan" | "A" | "B">("A");
  let openSession = $state<string | null>(null);
  let filledFrom = $state<string | null>(null);
  let restoredAt = $state<string | null>(null);
  /** The scheme a picked-up draft was moved onto ("Use this" on the compare card). */
  let reschemed = $state<string | null>(null);
  let keptAt = $state<string | null>(null);
  let saving = $state<"draft" | "fill" | null>(null);
  let error = $state<string | null>(null);
  let issue = $state<string | null>(null);
  let notice = $state<string | null>(null);
  /** Week B as it was when A/B was switched off, so switching back doesn't lose it. */
  let parkedB = $state.raw<ProgramSession[] | null>(null);

  const key = $derived(handDraftKey(clientId));
  const trainingDays = $derived(client?.trainingDays ?? []);

  /* ---------------- load, restore ---------------- */

  async function load() {
    loadError = null;
    try {
      const res = await loadPlanHand(api, clientId);
      client = res.detail.client;
      catalog = res.exercises;
      types = res.sessionTypes;
      schemes = res.schemes;
      hidden = res.hiddenPresets;
      goals = res.goals;
      startGoal = nextBlockGoal(goals, res.detail.currentProgram);
      modalities = res.modalities;
      cardioTemplates = res.cardioTemplates;
      zones = profileOn(res.hrProfiles, localDateOf(Date.now()))?.zones ?? null;
      const kept = readDraft<unknown>(key);
      const restored = kept ? readHandDraft(kept.data) : null;
      if (restored) {
        // "Use this" on a scheme over an unsaved draft: the draft is picked up on the new scheme, and says so.
        h = scheme ? pickHandScheme(restored, scheme, schemes) : restored;
        restoredAt = kept!.savedAt;
        reschemed = scheme ? handSchemeName(h, schemes) : null;
        // its goal may have been deleted or archived since it was kept: cleared, and said
        const kg = keptGoal(h.goalId, goals);
        h.goalId = kg.goalId;
        if (kg.notice) notice = kg.notice;
      } else {
        h = blankHandDraft({
          name: blankName(member, first),
          sessionsPerWeek: client.sessionsPerWeek,
          trainingDays: client.trainingDays,
          schemes,
          hidden,
          scheme,
          goalId: startGoal,
          newId: uuid,
        });
      }
      mode = start === "paste" ? "paste" : "hand";
      // A blank start is worth keeping at once (a reload reopens it); a paste is kept once it is used.
      autosave = mode === "hand";
      if (autosave) persist();
      await tick();
      focusHead();
    } catch (err) {
      loadError = (err as Error).message || "Couldn't load the draft";
    }
  }

  onMount(() => {
    void load();
  });

  /* ---------------- kept on this device ---------------- */

  let autosave = false;
  function persist() {
    if (!autosave || !h) return;
    keptAt = writeDraft(key, $state.snapshot(h));
  }
  const keep = handKeeper(persist, 400);
  $effect(() => {
    if (!h) return;
    JSON.stringify(h); // every field, deeply
    keep.edited();
  });
  $effect(() => () => keep.close());

  /** The chat card follows the draft: its name, length, sessions and which weeks are ready. */
  const weekReady = (list: readonly ProgramSession[]) => list.length > 0 && list.every((s) => s.kind === "cardio" || mainWork(s.exercises).length > 0);
  $effect(() => {
    if (!h || !onsummary) return;
    const n = Math.max(1, h.plannedWeeks);
    const a = weekReady(h.sessions);
    const b = h.weekB ? weekReady(h.weekB) : a;
    onsummary({
      clientId,
      name: h.name.trim() || "Untitled block",
      weeks: n,
      sessions: h.sessions.length,
      ready: Array.from({ length: n }, (_, i) => (i % 2 === 1 ? b : a)),
      pasting: mode === "paste",
    });
  });

  const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

  /* ---------------- the plan ---------------- */

  const planWeeks = $derived(h ? handSchemeWeeks(h, schemes) : []);
  // A scheme with weeks sets the block length (as the builder does).
  $effect(() => {
    if (h && planWeeks.length > 0 && h.plannedWeeks !== planWeeks.length) h.plannedWeeks = planWeeks.length;
  });
  const schemeOptions = $derived<SelectOption[]>([
    ...SCHEME_PRESETS.filter((p) => !hidden.includes(p.key)).map((p) => ({ value: `${PRESET}${p.key}`, label: p.name, group: "Presets" })),
    ...schemes.map((x) => ({ value: x.id, label: x.name, group: "Your schemes" })),
    { value: "custom", label: "Custom: set each week", group: "Other" },
    { value: "none", label: "None: no week directives", group: "Other" },
  ]);
  /** A saved archived program (Save history) opens in the program panel beside the chat, not on its page. */
  function programInPanel(pid: string): string {
    const url = new URL(page.url);
    url.searchParams.delete("hand");
    url.searchParams.set("program", pid);
    return url.pathname + url.search;
  }

  // "Save scheme": a custom week plan becomes one of the trainer's schemes (as the program builder's
  // Save scheme does), and the draft moves onto it.
  let schemeName = $state("");
  let savingScheme = $state(false);
  let schemeError = $state<string | null>(null);
  async function saveScheme() {
    if (!h || !schemeName.trim() || planWeeks.length < 2 || savingScheme) return;
    savingScheme = true;
    schemeError = null;
    try {
      const created = await api.createScheme({ name: schemeName.trim(), weeks: planWeeks });
      schemes = [...schemes.filter((x) => x.id !== created.id), created];
      if (h) h = pickHandScheme(h, created.id, schemes);
      schemeName = "";
      // The form goes with the custom plan: focus the scheme picker, which now names the new scheme.
      await tick();
      document.getElementById("hp-per")?.closest("section")?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
    } catch (err) {
      schemeError = (err as Error).message || "Could not save the scheme.";
    } finally {
      savingScheme = false;
    }
  }

  function onScheme(value: string) {
    if (h) h = pickHandScheme(h, value, schemes);
  }

  /** Same every week, or A/B: Week B starts as a copy of A (or what it was before it was switched off). */
  function setAlternate(on: boolean) {
    if (!h || on === (h.weekB !== null)) return;
    if (on) {
      h.weekB = parkedB ?? structuredClone($state.snapshot(h.sessions)).map((s) => ({ ...s, id: uuid(), exercises: s.exercises.map((e) => ({ ...e, id: uuid() })) }));
    } else {
      parkedB = $state.snapshot(h.weekB);
      h.weekB = null;
      if (tab === "B") tab = "A";
    }
  }
  function copyFromA() {
    if (!h?.weekB) return;
    h.weekB = structuredClone($state.snapshot(h.sessions)).map((s) => ({ ...s, id: uuid(), exercises: s.exercises.map((e) => ({ ...e, id: uuid() })) }));
    notice = "Week B now has the same sessions as Week A.";
  }

  /* ---------------- the week's sessions ---------------- */

  const letter = $derived<"A" | "B">(tab === "B" && h?.weekB ? "B" : "A");
  const rows = $derived(h ? (letter === "B" && h.weekB ? h.weekB : h.sessions) : []);
  function setRows(next: ProgramSession[]) {
    if (!h) return;
    if (letter === "B" && h.weekB) h.weekB = next;
    else h.sessions = next;
  }
  const ordered = $derived.by(() => {
    const by = sessionsByWeekday(rows);
    return [1, 2, 3, 4, 5, 6, 7, 0].flatMap((d) => (by.get(d) ?? []).map((s) => ({ s, day: d })));
  });
  const DAY_NAMES = DAY_OPTIONS.map((o) => (o.value === "0" ? "Any day" : o.label));
  const patternsOf = (id: string) => catalog.find((e) => e.id === id)?.movementPatterns ?? [];
  const patternOf = (id: string) => patternsOf(id)[0] ?? null;
  const nameOf = (id: string) => catalog.find((e) => e.id === id)?.name ?? "Exercise";
  const timedIds = $derived(timedIdsOfWeek({ week: 1, sessions: rows }));
  const timed = (e: { id: string; exerciseId: string }) => timedIds.has(e.id) || timedIds.has(e.exerciseId);
  const days = $derived(trainingDays.length ? trainingDays.map((d) => DAY_NAMES[d]).join(" ") : "any days");

  function update(sid: string, fn: (s: ProgramSession) => ProgramSession) {
    setRows(rows.map((s) => (s.id === sid ? fn(s) : s)));
  }
  function addSession(kind: SessionKind) {
    if (rows.length >= MAX_HAND_SESSIONS) return;
    const s = emptySession(rows, kind, kind === "exercises" ? nextFreeDay(rows, trainingDays) : null, uuid);
    setRows([...rows, s]);
    openSession = kind === "cardio" ? s.id : null;
    void tick().then(() => document.getElementById(`sess-${s.id}`)?.scrollIntoView({ block: "nearest" }));
  }
  /** Sessions a week, as − / +: adds empty sessions on the free training days; takes off empty ones from the end. */
  const minSessions = $derived(Math.max(1, rows.findLastIndex((s) => s.exercises.length > 0 || s.kind === "cardio") + 1));
  function setCount(n: number) {
    if (n > rows.length) {
      let next = [...rows];
      while (next.length < Math.min(n, MAX_HAND_SESSIONS)) next = [...next, emptySession(next, "exercises", nextFreeDay(next, trainingDays), uuid)];
      setRows(next);
    } else if (n < rows.length && n >= minSessions) setRows(rows.slice(0, n));
  }
  function addTo(sid: string, block: SessionBlock, ex: Pick<ExerciseDto, "id" | "name">) {
    update(sid, (s) => {
      const sess = addExercise(s, ex.id, ex.name);
      const last = sess.exercises.length - 1;
      const added = { ...addSet(sess.exercises[last]), ...(block === "prep" ? { block } : {}) };
      return { ...sess, exercises: orderByBlock(sess.exercises.map((x, i) => (i === last ? added : x))) };
    });
  }

  async function addToLibrary(input: ExerciseInput) {
    const created = await api.createExercise(input);
    catalog = [...catalog, created];
    return created;
  }

  /* ---------------- save ---------------- */

  const stamped = () => (h ? handProgramInput($state.snapshot(h) as HandDraft, { clientId, catalog, types, schemes, newId: uuid }).weeks : []);
  const blocker = $derived(h ? (issue ?? handBlocker(h, stamped)) : null);
  const fillWhy = $derived(h ? handFillBlocker(h) : null);

  async function save(fill: boolean) {
    if (!h || blocker || saving || (fill && fillWhy)) return;
    saving = fill ? "fill" : "draft";
    error = null;
    const forClient = clientId;
    try {
      const program = await api.createProgram(handProgramInput($state.snapshot(h) as HandDraft, { clientId: forClient, catalog, types, schemes, newId: uuid }));
      autosave = false;
      keep.stop();
      clearDraft(key);
      onsaved(program, fill ? handFillWeeks(h) : null, forClient);
    } catch (err) {
      error = (err as Error).message || "Couldn't save the draft";
    } finally {
      saving = null;
    }
  }

  function discard() {
    autosave = false;
    keep.stop();
    clearDraft(key);
    ondiscard?.();
    onclose();
  }

  /** Throw the kept draft away and start blank again (the draft stays open). */
  function startOver() {
    if (!client) return;
    h = blankHandDraft({ name: blankName(member, first), sessionsPerWeek: client.sessionsPerWeek, trainingDays: client.trainingDays, schemes, hidden, scheme, goalId: startGoal, newId: uuid });
    notice = null;
    restoredAt = null;
    reschemed = null;
    filledFrom = null;
    parkedB = null;
    tab = "A";
  }

  /* ---------------- paste notes ---------------- */

  function useImport(form: DraftForm) {
    if (!h) return;
    h = fromDraftForm(form, { days: trainingDays, types, patternOf });
    filledFrom = form.name || "your notes";
    restoredAt = null;
    reschemed = null;
    mode = "hand";
    tab = "A";
    autosave = true;
    persist();
    onstart?.("blank");
    void tick().then(focusHead);
  }

  /* ---------------- the sheet (below 921px) ---------------- */

  const sheet = new MediaQuery("max-width: 920px");
  let el = $state<HTMLElement | null>(null);
  /** The name's heading takes focus (InputRename's h2 has no tab stop of its own, so it gets tabindex -1). */
  function focusHead() {
    focusCanvasHead(el);
  }
  function trapTab(e: KeyboardEvent) {
    if (!el) return;
    const els = [...el.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])")].filter(
      (x) => x.getClientRects().length > 0,
    );
    if (!els.length) return;
    const at = document.activeElement as HTMLElement | null;
    const inside = !!at && el.contains(at);
    if (e.shiftKey && (!inside || at === els[0])) {
      e.preventDefault();
      els[els.length - 1].focus();
    } else if (!e.shiftKey && (!inside || at === els[els.length - 1])) {
      e.preventDefault();
      els[0].focus();
    }
  }

  const tabs = $derived<{ id: "plan" | "A" | "B"; label: string; sub: string }[]>(
    h
      ? [
          { id: "plan", label: "Plan", sub: handSchemeName(h, schemes) },
          ...(h.weekB
            ? [
                { id: "A" as const, label: "Week A", sub: weekCover("A", h.plannedWeeks).replace(/^Week A \(|\)$/g, "") },
                { id: "B" as const, label: "Week B", sub: weekCover("B", h.plannedWeeks).replace(/^Week B \(|\)$/g, "") },
              ]
            : [{ id: "A" as const, label: h.plannedWeeks > 1 ? `W1–${h.plannedWeeks}` : "W1", sub: "every week" }]),
        ]
      : [],
  );
  function tabKey(e: KeyboardEvent, i: number) {
    const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (to == null || to < 0 || to >= tabs.length) return;
    e.preventDefault();
    tab = tabs[to].id;
    void tick().then(() => document.getElementById(`htab-${tabs[to].id}`)?.focus());
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (!sheet.current || e.defaultPrevented) return;
    if (e.key === "Escape") onclose();
    else if (e.key === "Tab") trapTab(e);
  }}
  onpagehide={() => keep.close()}
/>

<aside
  bind:this={el}
  class="canvas"
  id="hand-draft"
  role={sheet.current ? "dialog" : "region"}
  aria-modal={sheet.current ? "true" : undefined}
  aria-label={mode === "paste" ? "Paste notes" : "Hand-built draft"}
>
  {#if !h}
    <div class="top">
      {#if loadError}<h2 tabindex="-1">Couldn't load the draft</h2>{:else}<Skeleton shape="line" h="18px" w="180px" />{/if}
      <span class="grow"></span>
      <CloseButton label="Close draft" onclick={onclose} />
    </div>
    <div class="scroll">
      <div class="body" aria-busy={!loadError}>
        {#if loadError}
          <p class="pnote bad" role="alert"><span>{loadError}</span><Button small variant="ghost" onclick={load}>Try again</Button></p>
        {:else}
          <Skeleton h="44px" w="100%" />
          <Skeleton h="180px" w="100%" />
        {/if}
      </div>
    </div>
  {:else if mode === "paste"}
    <div class="top">
      <h2 tabindex="-1">Paste notes</h2>
      <Pill tone="neutral">nothing built yet</Pill>
      <span class="grow"></span>
      <CloseButton label="Close paste notes" onclick={onclose} />
    </div>
    <p class="sub">Paste a plan you already wrote. Check what was read, then Use this fills a draft you finish here. Nothing is saved until you save it.</p>
    <div class="scroll">
      <div class="body paste">
        <PasteImport
          {clientId}
          {catalog}
          trainingDays={trainingDays.length ? trainingDays : null}
          base={() => toDraftForm($state.snapshot(h) as HandDraft)}
          oncreate={addToLibrary}
          onuse={useImport}
          programHref={programInPanel}
        />
      </div>
    </div>
  {:else}
    <div class="top">
      <InputRename bind:value={h.name} thing="draft" tag="h2" maxlength={120} />
      <Pill tone="neutral">Not saved</Pill>
      <span class="grow"></span>
      <CloseButton label="Close draft" onclick={onclose} />
    </div>

    <!-- As the mock's blank draft: the scheme and sessions a week on one row, the days under them. -->
    <div class="meta">
      <div class="mrow">
        <span class="sch">
          <span class="mico" aria-hidden="true"><Icon name="layers" /></span>
          <button type="button" class="schemebtn" onclick={() => (tab = "plan")} aria-label="Scheme: {handSchemeName(h, schemes)}. Open the plan">
            <span>Scheme:</span> <b>{handSchemeName(h, schemes)}</b>{#if planWeeks.length}<span class="wk">· {planWeeks.length} wk</span>{/if}<Icon name="arrow-right" />
          </button>
        </span>
        <span class="per">
          <SelectStepper
            layout="count"
            label="Sessions a week{h.weekB ? ` in Week ${letter}` : ''}"
            values={Array.from({ length: MAX_HAND_SESSIONS - minSessions + 1 }, (_, i) => minSessions + i)}
            value={rows.length}
            onchange={setCount}
            stepWords={{ up: "More sessions", down: "Fewer sessions" }}
          />
          <span>sessions / week</span>
        </span>
      </div>
      <span class="days">Days: <b>{days}</b>{#if goalName}{" · "}Goal: <b>{goalName}</b>{/if}</span>
    </div>
    <p class="sub">
      {#if first}Saving this creates {member}'s first program, as a draft.{/if} Kept on this device until you save it{#if keptAt}{" · "}<span class="num">{clock(keptAt)}</span>{/if}.
    </p>

    <div class="wtabs x-scroll" role="tablist" aria-label="Plan and weeks">
      {#each tabs as t, i (t.id)}
        <button
          type="button"
          role="tab"
          class="wtab"
          id="htab-{t.id}"
          aria-selected={tab === t.id}
          aria-controls="hand-panel"
          tabindex={tab === t.id ? 0 : -1}
          onclick={() => (tab = t.id)}
          onkeydown={(e) => tabKey(e, i)}
        >
          <span class="wn">{t.label}</span><small>{t.sub}</small>
        </button>
      {/each}
    </div>

    <div class="scroll">
      <div class="body" id="hand-panel" role="tabpanel" aria-labelledby="htab-{tab}">
        {#if filledFrom}
          <p class="pnote ok" role="status"><Icon name="check" /><span>Filled from your notes ({filledFrom}). Check the sets and exercises, then save it as a draft.</span></p>
        {/if}
        {#if restoredAt}
          <p class="pnote" role="status">
            <Icon name="check" />
            {#if reschemed}
              <span>Picked up your unsaved draft from <span class="num">{clock(restoredAt)}</span> · scheme changed to <b>{reschemed}</b>.</span>
            {:else}
              <span>Picked up where you left off: unsaved work from <span class="num">{clock(restoredAt)}</span>.</span>
            {/if}
            <ConfirmButton label="Start over" confirmLabel="Discard it?" variant="ghost" armedVariant="danger" small onconfirm={startOver} />
          </p>
        {/if}
        {#if notice}
          <p class="pnote" role="status"><span>{notice}</span><CloseButton small label="Dismiss" onclick={() => (notice = null)} /></p>
        {/if}

        {#if tab === "plan"}
          {#if roles.programs}
            <section class="bsec" aria-label="Training goal">
              <TrainingGoalPicker
                {goals}
                value={h.goalId ?? null}
                onchange={(v) => {
                  if (h) h.goalId = v;
                }}
                oncreate={roles.library ? addGoal : undefined}
              />
            </section>
          {/if}
          <section class="bsec" aria-labelledby="hp-per">
            <div class="bsec-h">
              <h3 id="hp-per">Periodization</h3>
              <span class="grow"></span>
              <Segmented label="Periodization plan" value={h.usePhasing ? "on" : "off"} onchange={(v) => h && (h.usePhasing = v === "on")} items={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />
            </div>
            {#if h.usePhasing}
              <div class="brow">
                <div class="fld grow2">
                  <SelectGrouped label="Progression scheme" options={schemeOptions} value={h.schemeMode === "saved" ? h.selectedSchemeId : h.schemeMode} onchange={onScheme} />
                </div>
                <div class="fld"><InputField label="This phase" bind:value={h.phase} maxlength={40} placeholder="like accumulation" /></div>
                <div class="fld"><InputField label="Next phase" bind:value={h.nextPhase} maxlength={40} optional /></div>
              </div>
              {#if h.schemeMode === "custom"}
                <WeekPlanRows bind:rows={h.customWeeks} newRow={() => ({ directive: "+volume", metric: "overall_volume", deltaPercent: 5 })} />
                <form
                  class="savesch"
                  aria-label="Save this week plan as a scheme"
                  onsubmit={(e) => {
                    e.preventDefault();
                    void saveScheme();
                  }}
                >
                  <div class="fld grow2"><InputField label="Save as my scheme" placeholder="Scheme name, e.g. 5-week peak" maxlength={80} bind:value={schemeName} hint={planWeeks.length < 2 ? "A scheme needs at least 2 weeks." : null} error={schemeError} /></div>
                  <Button small type="submit" disabled={savingScheme || !schemeName.trim() || planWeeks.length < 2}>{savingScheme ? "Saving…" : "Save scheme"}</Button>
                </form>
              {:else if planWeeks.length}
                <div class="chips">
                  {#each planWeeks as w (w.week)}<DirChip directive={w.directive}>{weekPlanLabel(w)}</DirChip>{/each}
                </div>
              {/if}
              <a class="lnk" href="/schemes">Manage schemes</a>
            {:else}
              <p class="hint">No periodization plan: no week directions or phase reminders. Turn it on to plan phases and weeks.</p>
            {/if}
          </section>

          <section class="bsec" aria-labelledby="hp-weeks">
            <div class="bsec-h">
              <h3 id="hp-weeks">Weeks</h3>
              <span class="hint">{planWeeks.length ? "from the scheme" : "set it yourself"} · AI fills take at most 12</span>
              <span class="grow"></span>
              {#if planWeeks.length}
                <span class="num len">{h.plannedWeeks} weeks</span>
              {:else}
                <SelectStepper layout="count" label="Weeks in the block" values={HAND_WEEKS} value={h.plannedWeeks} onchange={(v) => h && (h.plannedWeeks = v)} stepWords={{ up: "More weeks", down: "Fewer weeks" }} />
              {/if}
            </div>
            <div class="brow">
              <Segmented
                label="Weeks repeat"
                lead="Weeks"
                value={h.weekB ? "ab" : "same"}
                onchange={(v) => setAlternate(v === "ab")}
                items={[
                  { value: "same", label: "Same every week" },
                  { value: "ab", label: "A/B weeks", title: "Two routines: odd weeks run A, even weeks run B" },
                ]}
              />
            </div>
            {#if h.weekB}
              <p class="hint">Odd weeks repeat Week A and even weeks repeat Week B: {weekCover("A", h.plannedWeeks)}, {weekCover("B", h.plannedWeeks)}.</p>
            {:else if parkedB}
              <p class="hint">Every week runs one routine. Week B is set aside until you switch back.</p>
            {/if}
          </section>

          <section class="bsec" aria-labelledby="hp-sched">
            <div class="bsec-h"><h3 id="hp-sched">Schedule</h3></div>
            <p class="hint">
              {#if trainingDays.length}
                Sessions start on {member}'s training days ({days}). Change a session's day on its card; move them on the calendar after saving.
              {:else}
                {member} has no training days set, so sessions start on any day. Set a day on each session's card.
              {/if}
            </p>
          </section>

          <section class="bsec" aria-labelledby="hp-desc">
            <h3 class="sr" id="hp-desc">Description</h3>
            <InputNote label="Program description" bind:value={h.description} optional rows={2} maxlength={300} placeholder="Focus, notes to self" />
          </section>
        {:else}
          <div class="wkhead">
            <b>{h.weekB ? `Week ${letter}` : weekCover(null, h.plannedWeeks)}</b>
            <span>{h.weekB ? `${letter === "A" ? "odd" : "even"} weeks: ${weekCover(letter, h.plannedWeeks).replace(/^Week [AB] \(|\)$/g, "")}` : "every week runs this routine"}</span>
            <span class="grow"></span>
            {#if letter === "B"}
              <ConfirmButton label="Copy from A" confirmLabel="Replace Week B with A?" variant="default" small onconfirm={copyFromA} />
            {/if}
          </div>
          <p class="balance"><b>Balance</b> {rows.some((s) => s.exercises.length) ? formatPatternBalance(sessionsPatternBalance(rows, patternOf)) : "no main sets yet"}<span class="cap">Sets by movement pattern. Movement prep isn't counted.</span></p>

          {#each ordered as { s, day } (s.id)}
            {@const si = rows.findIndex((x) => x.id === s.id)}
            <ProgramSessionCard
              bind:session={rows[si]}
              dayName={DAY_NAMES[day]}
              editing={true}
              logs={[]}
              {catalog}
              {types}
              {modalities}
              {cardioTemplates}
              {zones}
              oneRepMaxes={client?.oneRepMaxes ?? null}
              {patternsOf}
              details={openSession === s.id}
              {timed}
              {nameOf}
              nextSeqFor={(kind) => nextSeq(rows.filter((x) => x.id !== s.id), kind)}
              ondetails={(open) => (openSession = open ? s.id : null)}
              onexercises={(list) => update(s.id, (x) => ({ ...x, exercises: normalizeGroups(list).map((e, i) => ({ ...e, order: i })) }))}
              onadd={(block, ex) => addTo(s.id, block, ex)}
              onday={(wd) => update(s.id, (x) => ({ ...x, weekday: wd, order: rows.filter((y) => y.id !== x.id && (y.weekday ?? null) === wd).length }))}
              onremove={() => {
                setRows(rows.filter((x) => x.id !== s.id));
                if (openSession === s.id) openSession = null;
              }}
              ontype={(t) => update(s.id, (x) => ({ ...x, typeId: t.id, typeName: t.name }))}
              oncreatetype={async (input) => {
                const created = await api.createSessionType(input);
                types = [...types, created];
                return created;
              }}
              oncreate={addToLibrary}
              onsavetemplate={async (input) => {
                const saved = await api.createCardioTemplate(input);
                if (cardioTemplates) cardioTemplates = { ...cardioTemplates, templates: [...cardioTemplates.templates, saved] };
                return saved;
              }}
              oninvalid={(m) => (issue = m && `${weekCover(h?.weekB ? letter : null, h?.plannedWeeks ?? 1)} · ${m}`)}
              onleave={() => {}}
              addHint="or ask in the chat"
            />
          {/each}

          <div class="addsess">
            <AddButton wide disabled={rows.length >= MAX_HAND_SESSIONS} onclick={() => addSession("exercises")}>Exercise session</AddButton>
            <AddButton wide disabled={rows.length >= MAX_HAND_SESSIONS} onclick={() => addSession("cardio")}>Cardio session</AddButton>
          </div>
          {#if rows.length >= MAX_HAND_SESSIONS}<p class="hint">{MAX_HAND_SESSIONS} sessions is the weekly limit.</p>{/if}
        {/if}
      </div>
    </div>

    <div class="foot" {@attach liftFeedback}>
      {#if error}<p class="why bad" role="alert">{error}</p>{/if}
      <p class="why" id="hand-blocker" class:ready={!blocker} title={blocker ?? undefined}>
        {#if blocker}{blocker}{:else}Ready to save: {h.weekB ? `Week A and Week B go into ${h.plannedWeeks} weeks` : `this week goes into all ${h.plannedWeeks} weeks`}.{/if}
      </p>
      <div class="acts">
        <ConfirmButton label="Discard" confirmLabel="Discard this draft?" variant="ghost" armedVariant="danger" small onconfirm={discard} />
        <span class="grow"></span>
        <Button
          small
          onclick={() => save(true)}
          disabled={!!saving || !!blocker || !!fillWhy}
          title={fillWhy ?? (h.weekB ? "Save, then the AI writes W3 onward from your Week A and Week B" : "Save, then the AI writes W2 onward from your week")}
          aria-describedby="hand-blocker"
        >
          {#snippet icon()}<Icon name="sparkle" />{/snippet}
          {#if saving === "fill"}Saving…{:else}<span class="lg">Save & fill with AI</span><span class="sm">Fill with AI</span>{/if}
        </Button>
        <Button small variant="primary" onclick={() => save(false)} disabled={!!saving || !!blocker} aria-describedby="hand-blocker">{saving === "draft" ? "Saving…" : "Save as draft"}</Button>
      </div>
      {#if fillWhy && !blocker}<p class="why">{fillWhy}.</p>{/if}
    </div>
  {/if}
</aside>

<style>
  .canvas {
    min-width: 0;
    min-height: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    border-left: 1px solid var(--line);
    background: var(--bg);
  }
  @media (max-width: 920px) {
    .canvas {
      position: fixed;
      inset: 0;
      z-index: 70;
      height: 100dvh;
      border-left: 0;
      padding-top: env(safe-area-inset-top);
      padding-bottom: env(safe-area-inset-bottom);
    }
  }
  .top {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 56px;
    padding: 8px 12px 8px 18px;
    border-bottom: 1px solid var(--line);
    min-width: 0;
  }
  .top > :global(:first-child) {
    min-width: 0;
  }
  .top h2 {
    margin: 0;
    font: 600 15px/1.2 var(--font-ui);
  }
  .top :global(h2:focus) {
    outline: none;
  }
  .top :global(.pill) {
    flex: none;
  }
  .grow {
    flex: 1;
  }
  .savesch {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 8px;
  }
  .savesch .fld {
    flex: 1 1 14em;
    min-width: 0;
  }
  .schemebtn:focus-visible,
  .lnk:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }

  /* the meta row: the scheme, sessions a week, the days */
  .meta {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 18px 0;
    font-size: 13px;
    color: var(--muted);
    min-width: 0;
  }
  /* The scheme gives way (its name ellipsizes) so sessions a week stays beside it; phones wrap. */
  .mrow {
    display: flex;
    align-items: center;
    gap: 8px 14px;
    min-width: 0;
  }
  .sch {
    flex: 0 1 auto;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .sch .schemebtn {
    flex: 0 1 auto;
  }
  .mico {
    flex: none;
    display: grid;
    place-items: center;
    color: var(--muted);
  }
  .mico :global(svg) {
    width: 15px;
    height: 15px;
  }

  .schemebtn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    max-width: 100%;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    color: var(--muted);
    font: 500 13px var(--font-ui);
    cursor: pointer;
    min-width: 0;
  }
  .schemebtn b {
    color: var(--ink);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .schemebtn .wk {
    white-space: nowrap;
  }
  .schemebtn :global(svg) {
    width: 13px;
    height: 13px;
    flex: none;
  }
  .schemebtn:hover {
    border-color: var(--line-strong);
    color: var(--ink);
  }
  .per {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .days b {
    color: var(--ink);
    font-weight: 600;
  }
  .sub {
    flex: none;
    margin: 0;
    padding: 8px 18px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--muted);
  }
  .num {
    font-family: var(--font-mono);
  }

  /* tabs: Plan, then the week (or Week A and Week B) */
  .wtabs {
    flex: none;
    display: flex;
    align-items: stretch;
    gap: 2px;
    overflow-x: auto;
    padding: 0 14px;
    border-bottom: 1px solid var(--line);
    scrollbar-width: thin;
  }
  .wtab {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    min-width: 78px;
    max-width: 220px;
    padding: 8px 12px 7px;
    margin-bottom: -1px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    cursor: pointer;
    color: var(--muted);
    white-space: nowrap;
    text-align: left;
  }
  .wtab[aria-selected="true"] {
    color: var(--ink);
    border-bottom-color: var(--orange, var(--ink));
  }
  .wtab:hover {
    color: var(--ink);
  }
  .wtab:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 2px var(--focus);
  }
  .wn {
    font: 600 12px/1 var(--font-mono);
  }
  .wtab small {
    font: 500 11px/1 var(--font-ui);
    color: var(--muted);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* positioned, so the cards' visually hidden live text scrolls with them instead of stretching the page */
  .scroll {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 18px 18px;
    min-width: 0;
  }
  .pnote {
    margin: 0;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 10px;
    padding: 8px 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--well);
    font-size: 12px;
    color: var(--ink);
  }
  .pnote > span {
    flex: 1 1 200px;
    line-height: 1.5;
  }
  .pnote > :global(svg) {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--good);
  }
  .pnote.ok {
    border-color: var(--good-line, var(--line));
  }
  .pnote.bad {
    border-color: var(--bad-line);
    background: var(--bad-bg);
  }

  /* the Plan tab: sections as in the mock's plan editor */
  .bsec {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    min-width: 0;
  }
  .bsec-h {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }
  .bsec h3 {
    margin: 0;
    font: 600 13px/1.2 var(--font-ui);
  }
  .brow {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 12px;
    align-items: flex-end;
  }
  .fld {
    flex: 1 1 140px;
    min-width: 0;
  }
  .fld.grow2 {
    flex: 2 1 220px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .len {
    font-size: 13px;
    color: var(--ink);
  }
  .hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--muted);
  }
  .lnk {
    align-self: flex-start;
    font: 500 12px var(--font-ui);
    color: var(--blue);
    border-radius: 4px;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* the week */
  .wkhead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    font-size: 12.5px;
    color: var(--muted);
  }
  .wkhead b {
    color: var(--ink);
    font: 600 13px/1 var(--font-ui);
  }
  .balance {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--muted);
  }
  .balance b {
    color: var(--ink);
    margin-right: 4px;
  }
  .balance .cap {
    display: block;
  }
  .addsess {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  /* the foot: what blocks a save, then Discard · Save & fill · Save as draft */
  .foot {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 18px 12px;
    border-top: 1px solid var(--line);
  }
  .why {
    margin: 0;
    font-size: 12px;
    line-height: 1.45;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .why.ready {
    color: var(--muted);
  }
  .why.bad {
    color: var(--bad);
  }
  .sm {
    display: none;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  @media (pointer: coarse) {
    .wtab {
      min-height: 44px;
    }
    .schemebtn {
      min-height: 40px;
    }
  }
  /* Phones: the head stays one row; the foot's buttons share the width. */
  @media (max-width: 480px) {
    .top {
      gap: 6px;
      padding-left: 12px;
    }
    .meta {
      padding: 10px 12px 0;
    }
    .mrow {
      flex-wrap: wrap;
    }
    .sch {
      max-width: 100%;
    }
    /* the chat's reply and "Not saved" say it; the week gets the height */
    .sub {
      display: none;
    }
    .wtabs {
      padding: 0 6px;
    }
    .body {
      padding: 12px 12px 24px;
    }
    .addsess {
      grid-template-columns: 1fr;
    }
    /* One compact foot, as the mock: the status in up to two lines (the whole of it in the
       title and to screen readers), then Discard · Fill with AI · Save as draft in one row. */
    .foot {
      gap: 6px;
      padding: 8px 12px;
    }
    .why {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      overflow: hidden;
    }
    .acts {
      flex-wrap: nowrap;
      gap: 6px;
    }
    .acts > :global(.btn) {
      flex: 0 1 auto;
      min-width: 0;
      padding-inline: 10px;
      white-space: nowrap;
    }
    .lg {
      display: none;
    }
    .sm {
      display: inline;
    }
  }
  /* The narrowest phones: the three buttons keep one row without the sparkle. */
  @media (max-width: 360px) {
    .acts > :global(.btn) {
      padding-inline: 8px;
    }
    .acts > :global(.btn svg) {
      display: none;
    }
  }
</style>
