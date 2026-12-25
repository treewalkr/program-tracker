<script lang="ts">
  import { tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { page } from "$app/state";
  import { planChatOnly } from "$lib/api/auth";
  import {
    deloadRulesText,
    formatPatternBalance,
    isSkippedLog,
    MAX_AI_BLOCK_WEEKS,
    nextSeq,
    profileOn,
    sessionDateIn,
    sessionFocus,
    sessionKey,
    sessionsByWeekday,
    sessionsPatternBalance,
    type ProgramWeek,
    type SignalProgram,
  } from "@pt/shared";
  import { api } from "$lib/api";
  import type { ProgramDto, ProgramSessionDto } from "$lib/api/types";
  import { createLeaveGuard } from "$lib/leaveGuard.svelte";
  import { LOGS_MISSING, type ExampleMark } from "$lib/programEditing";
  import { ProgramPanel } from "$lib/plan/programPanel.svelte";
  import { copyTargetLabel, directiveLine, programSubline, weekLine, weekPlanFigures, weekRangeLabel } from "$lib/programEdit";
  import { cardioLine } from "$lib/cardioLine";
  import { logDateLabel, loggedSetLabel, timedIdsOfWeek } from "$lib/programLogs";
  import { liftFeedback } from "$lib/feedback/lift";
  import WeekCalendar from "$lib/components/WeekCalendar.svelte";
  import PhasingEditor from "$lib/components/PhasingEditor.svelte";
  import TrainingGoalPicker from "$lib/components/TrainingGoalPicker.svelte";
  import type { GoalList } from "$lib/goalList.svelte";
  import { roleEntries } from "$lib/roleGates";
  import DirChip from "$lib/components/DirChip.svelte";
  import ClientDeloadRule from "$lib/components/ClientDeloadRule.svelte";
  import LinkButton from "$lib/ui/LinkButton.svelte";
  import StartDateDialog from "$lib/components/StartDateDialog.svelte";
  import LeaveGuard from "$lib/ui/LeaveGuard.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import ToggleChip from "$lib/ui/ToggleChip.svelte";
  import SelectButtonPanel from "$lib/ui/SelectButtonPanel.svelte";
  import OverflowMenu, { type OverflowItem } from "$lib/ui/OverflowMenu.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import AddButton from "$lib/ui/AddButton.svelte";
  import Button from "$lib/ui/Button.svelte";
  import CloseButton from "$lib/ui/CloseButton.svelte";
  import InputNote from "$lib/ui/InputNote.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import ProgramSessionCard from "./ProgramSessionCard.svelte";
  import ExampleForm from "./ExampleForm.svelte";

  /**
   * The plan chat's program panel (`/plan/[clientId]?program=<id>`): a saved program — live,
   * approved and not active yet, or archived — beside the chat, edited as on the program page.
   * Laid out as the mock's program canvas:
   *
   * - the head: the name and status pill, Undo, Edit / Done and close; the sub-line ("v3 · Week 1
   *   started Fri 20 Nov · now W2") with Change for a live program's start date;
   * - week tabs with each week's dates, the member's "now" and a logged count;
   * - the week: A/B weeks and the block plan, the week's plan line, and in Edit the week tools
   *   (Edits apply to, Copy this week to…, Deload this week, Auto-place), the balance, the
   *   sessions (list, or the calendar to drag them between days) and what else was logged;
   * - the save dock ("2 unsaved edits", Discard, Save changes; Reload latest after a 409) and the
   *   foot (who sees it; Activate for an approved program).
   *
   * The controller (`programPanel.svelte.ts`) holds the editing; leaving with unsaved edits asks
   * first (the leave guard covers closing the panel, switching member and leaving the page).
   * A side panel from 921px; below that a full-screen sheet, closed from its head.
   */
  interface Props {
    clientId: string;
    programId: string;
    /** The page's training goals (one list for the chat and what's open beside it). */
    goals: GoalList;
    /** The member's first name. */
    member: string;
    onclose: () => void;
    /** Saved, a new start date, or activated: the page refreshes its copy. */
    onchange?: (program: ProgramDto) => void;
    /** "Fill remaining weeks with AI": the page opens the fill brief in the chat (it fills the live program). */
    onfill?: () => void;
    /** The program was deleted from the panel's ⋯ menu: the page drops it and closes the panel. */
    ondeleted?: (programId: string) => void;
  }

  let { clientId, programId, goals, member, onclose, onchange, onfill, ondeleted }: Props = $props();

  const guard = createLeaveGuard({
    dirty: () => panel.dirty,
    prompt: () => ({
      title: "Save your program changes?",
      body: "You have edits that haven't been saved. Saving creates a new version; leaving drops them.",
    }),
    save: () => panel.save(),
  });
  const panel = new ProgramPanel({ api, goals: untrack(() => goals), ask: (o) => guard.ask(o), onchange: (p) => onchange?.(p) });

  $effect(() => {
    void panel.load(clientId, programId);
  });

  const roles = $derived(roleEntries(page.data.session));
  const program = $derived(panel.program);
  /** Another member's program: a link to it in that member's chat, nothing editable here. */
  const ownerHref = $derived.by(() => {
    if (!panel.foreignOwner) return null;
    const url = new URL(page.url);
    url.pathname = `/plan/${panel.foreignOwner}`;
    url.searchParams.delete("draft");
    url.searchParams.set("program", programId);
    return url.pathname + url.search;
  });
  const week = $derived(panel.currentWeek);
  const live = $derived(program?.status === "active");
  const archived = $derived(program?.status === "archived");
  const multi = $derived((program?.weeks.length ?? 0) > 1);
  const planOf = (n: number) => program?.phasing?.weeks?.find((w) => w.week === n) ?? null;
  const weekPlan = $derived(week ? planOf(week.week) : null);
  const planFigures = $derived(weekPlan ? weekPlanFigures(weekPlan) : "");
  const patternsOf = (id: string) => panel.catalog.find((e) => e.id === id)?.movementPatterns ?? [];
  const patternOf = (id: string) => patternsOf(id)[0] ?? null;
  const nameOf = (id: string) => panel.catalog.find((e) => e.id === id)?.name ?? "Exercise";
  const ordered = $derived.by(() => {
    if (!week) return [];
    const by = sessionsByWeekday(week.sessions);
    return [1, 2, 3, 4, 5, 6, 7, 0].flatMap((d) => by.get(d)!.map((s) => ({ s, day: d })));
  });
  /** A week holds up to 14 sessions (the program page's limit). */
  const MAX_SESSIONS = 14;
  const DAY_NAMES = ["Any day", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const timedIds = $derived(timedIdsOfWeek(week as ProgramWeek | null));
  const timed = (e: { id: string; exerciseId: string }) => timedIds.has(e.id) || timedIds.has(e.exerciseId);
  const zonesFor = (s: { weekday?: number | null }) => {
    const start = panel.weekDates?.[panel.weekIndex]?.start;
    return profileOn(panel.hrVersions, start ? sessionDateIn(start, s.weekday) : panel.today)?.zones ?? null;
  };
  const otherLogs = $derived(panel.logView?.otherByWeek.get(panel.weekIndex) ?? []);

  let view = $state<"list" | "calendar">("list");
  let showPlan = $state(false);
  let selected = $state<string | null>(null);
  const copyItems = $derived<OverflowItem[]>(
    panel.copyTargets.map((t) => ({
      ...copyTargetLabel(t),
      ...(t.kind === "week" ? { section: "One week", hint: program?.weeks.find((w) => w.week === t.weeks[0])?.rotation } : {}),
      onselect: () => panel.copyTo(t.weeks),
    })),
  );
  const SCOPES = $derived([
    { value: "later" as const, label: `W${week?.week ?? ""} and later` },
    { value: "one" as const, label: `W${week?.week ?? ""} only` },
  ]);

  /** The AI fills a live block of up to 12 weeks, from the saved program: refused while edits are unsaved. */
  const canFill = $derived(live && !!onfill && (program?.weeks.length ?? 0) <= MAX_AI_BLOCK_WEEKS);
  function fill() {
    if (panel.dirty) panel.toast = { text: "Save your changes first — the AI reads the saved program.", undo: false };
    else onfill?.();
  }

  // —— Mark as an example, or edit one: a fold at the top of the body ——————————————————
  let marking = $state<"mark" | "edit" | null>(null);
  const exampleMark = $derived<ExampleMark | undefined>(
    panel.example ? { goal: panel.example.goal, level: panel.example.level, note: panel.example.note ?? "" } : undefined,
  );
  async function openMark(mode: "mark" | "edit" = "mark") {
    marking = marking === mode ? null : mode;
    if (!marking) return;
    panel.exampleError = null;
    await tick();
    scroller?.scrollTo({ top: 0 });
    el?.querySelector<HTMLInputElement>("#pm-mark input")?.focus({ preventScroll: true });
  }
  async function submitExample(m: ExampleMark) {
    const ok = marking === "edit" ? await panel.updateExample(m) : await panel.markExample(m);
    if (!ok) return;
    marking = null;
    await tick();
    el?.querySelector<HTMLElement>(".pmex [data-act='ex-state']")?.focus();
  }
  async function cancelMark() {
    marking = null;
    await tick();
    el?.querySelector<HTMLElement>(".top .pm-more")?.focus();
  }

  // —— the ⋯ menu: weeks, the example library, delete ———————————————————————————
  let deleteAsk = $state(false);
  const removeWhy = $derived(week ? panel.removeWeekWhy(week.week) : null);
  const menuItems = $derived<OverflowItem[]>([
    ...(panel.editable
      ? [
          {
            label: "Add a week",
            hint: (program?.weeks.length ?? 0) >= 26 ? "26 weeks at most" : "Copies the last full week",
            disabled: (program?.weeks.length ?? 0) >= 26,
            section: "Weeks",
            onselect: () => panel.addWeek(),
          },
          {
            label: `Remove week ${week?.week ?? ""}`,
            hint: removeWhy ? ((program?.weeks.length ?? 0) <= 1 ? "The only week" : panel.logsMissing ? "The logs didn't load" : "Logged weeks stay") : "Later weeks move up",
            disabled: !!removeWhy,
            tone: "danger" as const,
            section: "Weeks",
            onselect: () => week && panel.removeWeek(week.week),
          },
        ]
      : []),
    ...(!archived
      ? panel.example
        ? [
            { label: "Edit example…", hint: "Its goal, level and note", section: "Example library", onselect: () => void openMark("edit") },
            { label: "Remove from your examples", section: "Example library", onselect: () => void panel.removeExample() },
          ]
        : [{ label: "Mark as an example…", hint: "For the same goal and level", section: "Example library", onselect: () => void openMark("mark") }]
      : []),
    {
      label: "Delete program…",
      hint: panel.deleteWhy ? (live ? "Live: activate another first" : panel.example ? "Remove from examples first" : panel.logsMissing ? "The logs didn't load" : "Has logs, so it stays") : "Can't be undone",
      disabled: !!panel.deleteWhy,
      tone: "danger" as const,
      section: "Program",
      onselect: () => {
        deleteAsk = true;
        void tick().then(() => el?.querySelector<HTMLElement>(".delask button")?.focus());
      },
    },
  ]);
  async function deleteProgram() {
    const gone = program?.id;
    if (!gone || !(await panel.deleteProgram())) return;
    deleteAsk = false;
    ondeleted?.(gone);
  }

  /** An approved AI draft, or a program built by hand, that isn't active yet. */
  const waiting = $derived(program?.aiAssisted ? "Approved" : "Draft");
  const pill = $derived(live ? { tone: "good", text: "Live" } : archived ? { tone: "neutral", text: "Archived" } : { tone: "warn", text: `${waiting}, not active` });
  const footLine = $derived(archived ? "Archived · read-only" : live ? `Live · ${member} sees it in the portal` : `${waiting} · not active · ${member} can't see it yet`);

  function selectSession(sid: string) {
    selected = sid;
    document.getElementById(`sess-${sid}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function addSession(kind: ProgramSessionDto["kind"]) {
    const sid = panel.addSession(kind);
    view = "list";
    await tick();
    if (sid) selectSession(sid);
  }

  // —— focus after the dock's actions: its buttons go away, so focus would drop to <body> ——————
  const focusLost = () => !document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected;
  /** Back to Edit / Done, else the program's name. */
  function focusHead() {
    (el?.querySelector<HTMLElement>('.top [data-act="edit"]') ?? el?.querySelector<HTMLElement>(".top h2"))?.focus({ preventScroll: true });
  }
  async function save() {
    const ok = await panel.save();
    await tick();
    if (!focusLost()) return;
    // A 409: Reload latest is the only way on.
    if (!ok && panel.stale) el?.querySelector<HTMLElement>(".dock .dk-a .btn")?.focus();
    else focusHead();
  }
  async function discard() {
    panel.discard();
    await tick();
    if (focusLost()) focusHead();
  }
  async function reloadLatest() {
    await panel.reloadLatest();
    await tick();
    if (focusLost()) focusHead();
  }

  /** "Deload rule": the member's rule, open beside Deload this week (a tooltip alone never reaches a phone). */
  let ruleOpen = $state(false);
  async function toggleRule() {
    ruleOpen = !ruleOpen;
    if (!ruleOpen) return;
    await tick();
    el?.querySelector<HTMLElement>("#pm-dlrule .btn")?.focus();
  }

  /** "Week 1 starts on": activating an approved program, or moving a live one. */
  let startDialog = $state<"activate" | "change" | null>(null);

  // —— the sheet (below 921px) ——————————————————————————————————————————————
  const sheet = new MediaQuery("max-width: 920px");
  let el = $state<HTMLElement | null>(null);
  $effect(() => {
    if (!el || !sheet.current || !(program || ownerHref)) return;
    if (el.contains(document.activeElement)) return;
    void tick().then(() => el?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true }));
  });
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

  /** Keep the open week's tab in view: on a phone W6 sits far right of a strip that opens on W1. */
  let strip = $state<HTMLElement>();
  $effect(() => {
    const tab = strip?.children[panel.weekIndex];
    if (!strip || !(tab instanceof HTMLElement)) return;
    const s = strip.getBoundingClientRect();
    const t = tab.getBoundingClientRect();
    if (t.left >= s.left - 1 && t.right <= s.right + 1) return;
    strip.scrollLeft += t.left - s.left - (s.width - t.width) / 2;
  });
  let scroller = $state<HTMLElement>();
  function pickWeek(wi: number) {
    panel.selectWeek(wi);
    scroller?.scrollTo({ top: 0 });
  }
  /** Arrow keys move along the tabs (ARIA tabs). */
  function tabKey(e: KeyboardEvent, wi: number) {
    const n = program?.weeks.length ?? 0;
    const to = e.key === "ArrowRight" ? wi + 1 : e.key === "ArrowLeft" ? wi - 1 : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (to == null || to < 0 || to >= n) return;
    e.preventDefault();
    pickWeek(to);
    void tick().then(() => document.getElementById(`ptab-${to}`)?.focus());
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (!sheet.current || e.defaultPrevented || guard.open || startDialog) return;
    if (e.key === "Escape") onclose();
    else if (e.key === "Tab") trapTab(e);
  }}
/>

<aside
  bind:this={el}
  class="canvas"
  id="program-panel"
  role={sheet.current ? "dialog" : "region"}
  aria-modal={sheet.current ? "true" : undefined}
  aria-label="Program"
>
  {#if !program}
    <div class="top">
      {#if ownerHref}<h2 tabindex="-1">This program belongs to another member</h2>{:else if panel.loadError}<h2>Couldn't load the program</h2>{:else}<Skeleton shape="line" h="18px" w="180px" />{/if}
      <span class="grow"></span>
      <CloseButton label="Close program" onclick={onclose} />
    </div>
    <div class="scroll">
      <div class="body" aria-busy={!panel.loadError && !ownerHref}>
        {#if ownerHref}
          <p class="pnote" role="note"><span>It isn't {member}'s, so it can't be edited from this chat. Open it in its member's chat instead.</span><Button small href={ownerHref}>Open in their chat</Button></p>
        {:else if panel.loadError}
          <p class="pnote bad" role="alert"><span>{panel.loadError}</span><button type="button" class="lnk" onclick={() => panel.load(clientId, programId)}>Try again</button></p>
        {:else}
          <span class="sr" role="status">Loading the program…</span>
          <Skeleton h="44px" w="100%" />
          <Skeleton h="180px" w="100%" />
          <Skeleton h="180px" w="100%" />
        {/if}
      </div>
    </div>
  {:else}
    <div class="top">
      <h2 tabindex="-1">{program.name}</h2>
      <span class="pill {pill.tone}">{pill.text}</span>
      <span class="grow"></span>
      {#if panel.editing && panel.canUndo}
        <Button small class="hbtn" aria-label="Undo" title="Undo the last change" onclick={() => panel.undo()}><Icon name="undo" /><span class="bl">Undo</span></Button>
      {/if}
      {#if !ownerHref}<OverflowMenu items={menuItems} label="Program options" icon="more" triggerClass="btn small hbtn pm-more" />{/if}
      {#if panel.editable}
        <Button
          small
          class="hbtn edit"
          data-act="edit"
          aria-label={panel.editing ? "Done" : "Edit"}
          aria-pressed={panel.editing}
          title={panel.editing ? "Done editing" : "Change sessions, exercises and sets"}
          onclick={() => panel.setEditing(!panel.editing)}
        >
          <Icon name={panel.editing ? "check" : "pencil"} /><span class="bl">{panel.editing ? "Done" : "Edit"}</span>
        </Button>
      {/if}
      <CloseButton label="Close program" onclick={onclose} />
    </div>
    <p class="sub">
      <span>{programSubline(program, panel.savedAt, weekLine(panel.weekDates))}</span>
      {#if live}<button type="button" class="lnk" onclick={() => (startDialog = "change")}>Change</button>{/if}
    </p>
    {#if !archived}
      <div class="pmex" role="group" aria-label="Example library">
        {#if panel.example}
          <span class="exstate" tabindex="-1" data-act="ex-state"><Pill><Icon name="check" />In your examples</Pill></span>
          <Button small variant="ghost" aria-expanded={marking === "edit"} aria-controls="pm-mark" onclick={() => openMark("edit")}>Edit example</Button>
          <a class="lnk" href="/examples">View in library</a>
          <ConfirmButton label="Remove" confirmLabel="Really remove?" variant="ghost" armedVariant="danger" small onconfirm={() => panel.removeExample()} />
        {:else}
          <Button small variant="ghost" aria-expanded={marking === "mark"} aria-controls="pm-mark" onclick={() => openMark("mark")}>Mark as an example</Button>
        {/if}
        {#if panel.exampleError && !marking}<span class="why bad" role="alert">{panel.exampleError}</span>{/if}
      </div>
    {/if}

    {#if multi}
      <div class="wtabs x-scroll" role="tablist" aria-label="Weeks of {program.name}" bind:this={strip}>
        {#each program.weeks as w, wi (w.week)}
          {@const logged = panel.checks.weekLogCount(w, wi)}
          {@const dated = panel.weekDates?.[wi]}
          {@const range = dated ? weekRangeLabel(dated.start, dated.end) : null}
          {@const on = wi === panel.weekIndex}
          {@const now = dated?.state === "now"}
          <button
            type="button"
            role="tab"
            class="wtab"
            class:dim={dated?.state === "past"}
            class:now
            id="ptab-{wi}"
            aria-selected={on}
            aria-controls="pm-panel"
            tabindex={on ? 0 : -1}
            aria-current={now ? "date" : undefined}
            onclick={() => pickWeek(wi)}
            onkeydown={(e) => tabKey(e, wi)}
          >
            <span class="wn">W{w.week}{#if w.rotation}<span class="ab">·{w.rotation}</span>{/if}</span>
            {#if range}<small>{range}</small>{/if}
            {#if logged > 0}<span class="lg"><Icon name="check" />{logged}</span>{/if}
            {#if now}<em class="nowp">now</em>{/if}
            <span class="sr">{dated?.state === "past" ? ", ended" : ""}{logged > 0 ? `, ${logged} ${logged === 1 ? "session" : "sessions"} logged` : ""}</span>
          </button>
        {/each}
      </div>
    {/if}

    <div class="scroll" bind:this={scroller}>
      <div class="body" id="pm-panel" role={multi ? "tabpanel" : undefined} aria-labelledby={multi ? `ptab-${panel.weekIndex}` : undefined}>
        {#if archived}
          <p class="pnote" role="note"><Icon name="lock" /><span>Archived block — kept for history. Start a new block from the chat.</span></p>
        {:else if program.status === "draft"}
          <p class="pnote warn" role="note"><span>{waiting}, not active — never shown in the member portal. Change anything, then activate (the active program, if any, archives automatically).</span></p>
        {/if}

        {#if deleteAsk}
          <div class="pnote bad delask" role="group" aria-label="Delete {program.name}">
            <span>Delete “{program.name}”? Its versions go too. This can't be undone.</span>
            {#if panel.deleteError}<span class="why bad" role="alert">{panel.deleteError}</span>{/if}
            <Button small variant="ghost" onclick={() => (deleteAsk = false)}>Keep it</Button>
            <ConfirmButton label={panel.deleting ? "Deleting…" : "Delete program"} confirmLabel="Really delete?" variant="danger" armedVariant="danger" small disabled={panel.deleting} onconfirm={deleteProgram} />
          </div>
        {/if}
        {#if marking === "mark" && !panel.example && !archived}
          {#key "mark"}
            <ExampleForm
              id="pm-mark"
              lead="Members with the same goal and level can start from {program.name}. The AI copies its structure and progression, never its loads."
              submitLabel="Add to example library"
              busyLabel="Adding…"
              busy={panel.markingExample}
              error={panel.exampleError}
              onsubmit={submitExample}
              oncancel={cancelMark}
            />
          {/key}
        {:else if marking === "edit" && panel.example && !archived}
          {#key panel.example.id}
            <ExampleForm
              id="pm-mark"
              initial={exampleMark}
              lead="What members are matched on. The program itself doesn't change."
              submitLabel="Save example"
              busyLabel="Saving…"
              busy={panel.markingExample}
              error={panel.exampleError}
              onsubmit={submitExample}
              oncancel={cancelMark}
            />
          {/key}
        {/if}

        <!-- What the block is for: saved as it's picked, no new version. -->
        {#if panel.editable && roles.programs}
          <div class="direction">
            <TrainingGoalPicker
              goals={panel.goals}
              value={program.goalId ?? null}
              currentName={program.goalName}
              onchange={(v) => void panel.goal.pick(v)}
              canAdd={roles.library}
              hint="Saved as soon as you pick it."
              disabled={panel.goal.saving}
              error={panel.goal.error}
            />
          </div>
        {:else if program.goalName}
          <p class="goal-read">Training goal <Pill>{program.goalName}</Pill></p>
        {/if}

        {#if live}
          <!-- The block's standing direction: saved on its own, no new version. -->
          <div class="direction">
            <InputNote
              label="Direction"
              rows={2}
              maxlength={500}
              placeholder="Like “Bench focus, double progression”"
              hint="Every weekly draft follows this direction until you change it."
              bind:value={panel.direction}
              oninput={() => (panel.directionSaved = false)}
            />
            <div class="dir-f">
              {#if panel.directionError}<span class="why bad" role="alert">{panel.directionError}</span>{/if}
              <span role="status">{#if panel.directionSaved}<Pill tone="good"><Icon name="check" />Saved</Pill>{/if}</span>
              <Button small aria-disabled={panel.directionSaving || undefined} onclick={() => !panel.directionSaving && panel.saveDirection()}>{panel.directionSaving ? "Saving…" : "Save direction"}</Button>
            </div>
          </div>
        {/if}

        {#if panel.logsMissing}
          <p class="pnote warn" role="alert"><span>{LOGS_MISSING}</span><Button small onclick={() => panel.retryLogs()}>Try again</Button></p>
        {/if}
        {#if panel.toast}
          <p class="pnote toast" role="status">
            <span>{panel.toast.text}</span>
            {#if panel.toast.undo}<button type="button" class="lnk" onclick={() => panel.undo()}>Undo</button>{/if}
            <CloseButton small label="Dismiss" onclick={() => panel.dismissToast()} />
          </p>
        {/if}
        {#if panel.ended}<p class="pnote" role="note"><span>{panel.ended}</span></p>{/if}

        {#if panel.editable && multi}
          <div class="tools">
            <Segmented
              label="Weeks"
              lead="Weeks"
              value={panel.alternating ? "ab" : "same"}
              onchange={(v) => panel.setRotation(v === "ab")}
              items={[
                { value: "same", label: "Same every week" },
                { value: "ab", label: "A/B weeks", title: "Tag odd weeks A and even weeks B. Nothing in the weeks changes; edit W2, then copy it to every B week." },
              ]}
            />
            <span class="grow"></span>
            {#if canFill}
              <Button
                small
                variant="ghost"
                aria-disabled={panel.dirty || undefined}
                title={panel.dirty ? "Save your changes first — the AI reads the saved program" : "The AI rewrites every week after the last logged one; logged weeks and the ones before stay"}
                onclick={fill}>Fill remaining weeks with AI</Button
              >
            {/if}
            <Button small variant="ghost" aria-expanded={showPlan} onclick={() => (showPlan = !showPlan)}>Block phasing {showPlan ? "▴" : "▾"}</Button>
          </div>
          {#if showPlan}
            {#key panel.resets}
              <div class="plan" onfocusout={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) panel.commit(); }}>
                <PhasingEditor
                  bind:phasing={program.phasing}
                  weeksCount={program.weeks.length}
                  weeks={program.weeks}
                  oneRepMaxes={panel.oneRepMaxes}
                  hasLogs={panel.checks.hasLogs}
                  onapply={panel.logsMissing ? undefined : (next) => panel.applyPlan($state.snapshot(next) as ProgramWeek[])}
                />
              </div>
            {/key}
          {/if}
        {/if}

        {#if week}
          <!-- The week's plan line: its directive and what that asks, then the plan's figures for it. -->
          <div class="wkhead">
            <b>Week {week.week}{#if week.rotation} · routine {week.rotation}{/if}</b>
            {#if weekPlan}<DirChip directive={weekPlan.directive}>{weekPlan.directive}</DirChip><span>{directiveLine(weekPlan.directive, panel.deload)}</span>{/if}
            {#if panel.weekDeloaded}<span class="pill neutral">deloaded</span>{/if}
            <span class="grow"></span>
            <span class="vtog" role="group" aria-label="Show the week as">
              <ToggleChip on={view === "list"} onclick={() => (view = "list")}>List</ToggleChip>
              <ToggleChip on={view === "calendar"} onclick={() => (view = "calendar")}>Calendar</ToggleChip>
            </span>
            {#if planFigures}<span class="wnote">{planFigures}</span>{/if}
          </div>

          {#if panel.editing}
            <div class="tools">
              {#if multi}
                <SelectButtonPanel
                  label="Edits apply to"
                  title="Where structure edits go"
                  options={SCOPES}
                  value={panel.later && !panel.logsMissing ? "later" : "one"}
                  disabled={panel.logsMissing}
                  onchange={(v) => panel.setLater(v === "later")}
                  footer={`Sessions and exercises you add, remove, rename or swap, and moves between days, also go to the later ${week.rotation ? `${week.rotation} ` : ""}weeks ${member} hasn't finished. Logged sessions keep theirs. Sets and loads stay per week.`}
                />
                <OverflowMenu items={copyItems} label="Copy this week to… (week {week.week})" text="Copy this week to…" icon="layers" triggerClass="btn small" />
              {/if}
              <Button
                small
                aria-pressed={panel.weekDeloaded}
                title={panel.weekDeloaded ? `Restore week ${week.week} as it was before the deload` : `Deload week ${week.week}: ${deloadRulesText(panel.deload)}`}
                onclick={() => panel.toggleDeload()}>{panel.weekDeloaded ? "Undo deload" : "Deload this week"}</Button
              >
              {#if panel.client}<LinkButton aria-expanded={ruleOpen} aria-controls="pm-dlrule" onclick={toggleRule}>Deload rule</LinkButton>{/if}
              {#if panel.trainingDays.length > 0}
                <Button small title="Spread sessions over {member}'s exercise and run days, for every week" onclick={() => panel.autoPlace()}>Auto-place</Button>
              {/if}
            </div>
            {#if ruleOpen && panel.client}
              <div class="dlrule" id="pm-dlrule">
                <ClientDeloadRule client={panel.client} onchange={(c) => panel.setClient(c)} />
              </div>
            {/if}
          {/if}

          <p class="balance"><b>Balance</b> {formatPatternBalance(sessionsPatternBalance(week.sessions, patternOf))}<span class="cap">Sets by movement pattern. Movement prep isn't counted.</span></p>

          {#if view === "calendar"}
            <div class="cal">
              <WeekCalendar sessions={week.sessions} editable={panel.editing} focusOf={(s) => sessionFocus(s, patternOf)} {selected} onplace={(sid, wd, i) => panel.place(sid, wd, i)} onselect={selectSession} />
            </div>
          {/if}

          {#each ordered as { s, day } (s.id)}
            {@const si = week.sessions.findIndex((x) => x.id === s.id)}
            <ProgramSessionCard
              bind:session={week.sessions[si]}
              dayName={DAY_NAMES[day]}
              editing={panel.editing}
              logs={panel.checks.logsOf(s.id)}
              catalog={panel.catalog}
              types={panel.types}
              modalities={panel.modalities}
              cardioTemplates={panel.cardioTemplates}
              zones={zonesFor(s)}
              oneRepMaxes={panel.oneRepMaxes}
              {patternsOf}
              details={panel.openSession === s.id}
              {timed}
              {nameOf}
              nextSeqFor={(kind) => nextSeq(week.sessions.filter((x) => x.id !== s.id), kind)}
              ondetails={(open) => (panel.openSession = open ? s.id : null)}
              onexercises={(list) => panel.setExercises(s.id, list)}
              onadd={(block, ex) => panel.addExercise(s.id, block, ex)}
              onday={(wd) => panel.place(s.id, wd, 99)}
              onremove={() => panel.removeSession(s.id)}
              ontype={(t) => panel.labelAllWeeks(sessionKey(s), t)}
              oncreatetype={(input) => panel.addType(input)}
              oncreate={(input) => panel.addToLibrary(input)}
              onsavetemplate={(input) => panel.saveCardioTemplate(input)}
              oninvalid={(m) => (panel.editorIssue = m && `Week ${week.week} · ${m}`)}
              onleave={() => panel.commit()}
            />
          {/each}

          {#if panel.editing}
            <div class="addsess">
              <AddButton wide disabled={week.sessions.length >= MAX_SESSIONS} onclick={() => addSession("exercises")}>Exercise session</AddButton>
              <AddButton wide disabled={week.sessions.length >= MAX_SESSIONS} onclick={() => addSession("cardio")}>Cardio session</AddButton>
            </div>
          {/if}

          {#if otherLogs.length > 0}
            <section class="other" aria-label="Also logged in week {week.week}">
              <h3>Also logged in week {week.week}</h3>
              {#each otherLogs as l (l.id)}
                <div class="oline">
                  <span class="od">{logDateLabel(l.date)}</span>
                  {#if l.kind === "cardio"}
                    <span class="oc" class:skipped={!!l.cardio?.skipped}>{cardioLine(l.cardio)}{#if l.cardio?.skipped} · not done{/if}</span>
                  {:else if isSkippedLog(l)}
                    <span class="oc skipped">Not done</span>
                  {:else}
                    {#each l.sets as d, di (di)}<span class="oc">{nameOf(d.exerciseId)} {loggedSetLabel(d, false)}</span>{/each}
                  {/if}
                </div>
              {/each}
            </section>
          {/if}
        {/if}
      </div>
    </div>

    <div class="bottom" {@attach liftFeedback}>
      {#if panel.dirty}
        <div class="dock" role="group" aria-label="Unsaved edits">
          <div class="dk-t">
            <b>{panel.edits} unsaved {panel.edits === 1 ? "edit" : "edits"}</b>
            {#if !panel.validation.ok}
              <span class="why bad">{panel.validation.message}</span>
            {:else if panel.saveError}
              <span class="why bad" role="alert">{panel.saveError}</span>
            {:else}
              <span class="why">Saving makes v{program.version + 1}{live ? ` and updates ${member}'s portal` : ""}.</span>
            {/if}
          </div>
          <div class="dk-a">
            {#if panel.stale}
              <ConfirmButton label="Reload latest" confirmLabel="Drop my edits and reload?" variant="primary" armedVariant="danger" small onconfirm={reloadLatest} />
            {:else}
              <ConfirmButton label="Discard" confirmLabel="Discard all edits?" variant="ghost" armedVariant="danger" small disabled={panel.saving} onconfirm={discard} />
              <Button small variant="primary" disabled={panel.saving || !panel.validation.ok} onclick={save}>{panel.saving ? "Saving…" : "Save changes"}</Button>
            {/if}
          </div>
        </div>
      {/if}
      <div class="foot">
        <span class="fnote">{footLine}</span>
        <!-- The full log history and the rest live on the program page (Delete is in the ⋯ menu). Plan chat only has no program page. -->
        {#if !planChatOnly(page.data.session)}<a class="lnk more" href="/programs/{program.id}">More on the program page</a>{/if}
        {#if program.status === "draft"}
          <Button small variant="primary" disabled={panel.activating || panel.dirty} title={panel.dirty ? "Save or discard your edits first" : undefined} onclick={() => (startDialog = "activate")}>{panel.activating ? "Activating…" : "Activate"}</Button>
        {/if}
      </div>
    </div>
  {/if}
</aside>

<LeaveGuard {guard} />
{#if program}
  <StartDateDialog
    mode={startDialog}
    program={program as SignalProgram}
    logs={panel.logs}
    onconfirm={async (d) => {
      await panel.setStart(startDialog ?? "change", d);
      startDialog = null;
    }}
    onclose={() => (startDialog = null)}
    replacing={panel.replacing}
    {member}
  />
{/if}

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
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 56px;
    padding: 8px 12px 8px 18px;
    border-bottom: 1px solid var(--line);
  }
  .top h2 {
    margin: 0;
    min-width: 0;
    font: 600 15px/1.2 var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .top h2:focus {
    outline: none;
  }
  .grow {
    flex: 1;
  }
  .top :global(.hbtn svg) {
    width: 14px;
    height: 14px;
  }
  .top :global(.edit[aria-pressed="true"]) {
    background: var(--hover-ink);
    color: var(--on-ink);
    border-color: var(--hover-ink);
  }
  .sub {
    flex: none;
    margin: 0;
    padding: 8px 18px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--muted);
  }
  .sub .lnk {
    margin-left: 6px;
  }
  .lnk {
    appearance: none;
    border: 0;
    background: none;
    padding: 0;
    color: var(--blue);
    font: 500 12px var(--font-ui);
    cursor: pointer;
  }
  .lnk:hover {
    text-decoration: underline;
  }
  .lnk:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
    border-radius: 4px;
  }

  /* week tabs: W3 over its dates, a logged count, "now" on the member's week */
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
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    min-width: 78px;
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
  .wtab.now {
    padding-right: 40px;
  }
  .wtab[aria-selected="true"] {
    color: var(--ink);
    border-bottom-color: var(--tab-on);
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
  .ab {
    font-weight: 500;
  }
  .wtab small {
    font: 500 11px/1 var(--font-mono);
    color: var(--muted);
  }
  .wtab.dim .wn,
  .wtab.dim small {
    color: var(--faint);
  }
  .wtab.dim[aria-selected="true"] .wn {
    color: var(--ink);
  }
  .lg {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font: 600 11px/1 var(--font-mono);
    color: var(--good);
  }
  .lg :global(svg) {
    width: 11px;
    height: 11px;
    stroke-width: 2.4;
  }
  .nowp {
    position: absolute;
    top: 6px;
    right: 6px;
    padding: 2px 5px;
    border: 1px solid var(--blue-line);
    border-radius: 99px;
    background: var(--pulse-now-bg);
    color: var(--blue);
    font: 600 11px/1 var(--font-ui);
    font-style: normal;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    /* Room at the end so the Feedback pill never sits over the last sessions or Sunday. */
    padding: 16px 18px 56px;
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
    color: var(--muted);
  }
  .pnote > span {
    flex: 1 1 200px;
    line-height: 1.5;
  }
  .pnote > :global(svg) {
    width: 14px;
    height: 14px;
    flex: none;
  }
  .pnote.warn {
    border-color: var(--warn-line);
    background: var(--warn-bg);
    color: var(--ink);
  }
  .pnote.bad {
    border-color: var(--bad-line);
    background: var(--bad-bg);
    color: var(--ink);
  }
  .pnote.toast {
    color: var(--ink);
  }
  /* Mark as an example: a quiet row under the sub-line; its form folds open at the top of the body. */
  .pmex {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    margin: -2px 18px 8px;
  }
  .exstate:focus {
    outline: none;
  }
  .exstate:focus-visible {
    box-shadow: 0 0 0 3px var(--focus);
    border-radius: 99px;
  }
  .pmex :global(.pill svg) {
    width: 12px;
    height: 12px;
    margin-right: 3px;
    vertical-align: -2px;
  }
  .pmex a.lnk {
    display: inline-flex;
    align-items: center;
    text-decoration: none;
  }
  .pmex a.lnk:hover {
    text-decoration: underline;
  }
  .delask {
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .delask > span:first-child {
    flex: 1 1 16em;
  }

  /* Direction: a well box, as the mock's; the note box carries the hint and the n/500 count. */
  /* Not ".dir": that is the global directive chip's class (white-space: nowrap). */
  .direction {
    display: grid;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--well);
  }
  .goal-read {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    font: 500 12px/1.3 var(--font-ui);
  }
  .dir-f {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }
  .dir-f :global(.pill svg) {
    width: 12px;
    height: 12px;
    margin-right: 3px;
    vertical-align: -2px;
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .plan {
    min-width: 0;
  }
  .dlrule {
    min-width: 0;
  }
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
  .wnote {
    flex-basis: 100%;
  }
  /* List / Calendar: pills under the heading, as the mock's; the one shown takes the blue tint. */
  .vtog {
    flex-basis: 100%;
    display: flex;
    gap: 6px;
  }
  .vtog :global(.tchip) {
    color: var(--ink);
  }
  .vtog :global(.tchip.on) {
    background: var(--pulse-now-bg);
    border-color: var(--blue);
    color: var(--ink);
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
  .cal {
    min-width: 0;
    overflow-x: auto;
  }
  .addsess {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .other {
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--well);
  }
  .other h3 {
    margin: 0 0 6px;
    font: 600 11px var(--font-mono);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .oline {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
    font-size: 12px;
  }
  .oline + .oline {
    margin-top: 4px;
  }
  .od {
    min-width: 72px;
    color: var(--ink);
  }
  .oc {
    font: 500 11.5px/1.6 var(--font-mono);
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--surface);
    color: var(--ink);
  }
  .oc.skipped {
    border: 0;
    background: none;
    color: var(--muted);
  }

  .bottom {
    flex: none;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  /* The save dock: a warm band over the foot while there are unsaved edits. */
  .dock {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 10px 14px 10px 18px;
    border-top: 1px solid var(--warn-line);
    background: var(--warn-bg);
  }
  .dk-t {
    flex: 1 1 220px;
    min-width: 0;
    display: grid;
    gap: 2px;
  }
  .dk-t b {
    font: 600 13px/1.3 var(--font-ui);
    color: var(--ink);
  }
  .why {
    font-size: 12px;
    line-height: 1.4;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .why.bad {
    color: var(--bad);
  }
  .dk-a {
    display: flex;
    gap: 8px;
    margin-left: auto;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    padding: 12px 18px;
    border-top: 1px solid var(--line);
    font-size: 12px;
    color: var(--muted);
  }
  .fnote {
    flex: 1 1 auto;
    min-width: 0;
  }
  a.more {
    display: inline-flex;
    align-items: center;
    text-decoration: none;
  }
  a.more:hover {
    text-decoration: underline;
  }

  @media (pointer: coarse) {
    .top :global(.hbtn) {
      min-height: 40px;
    }
    .wtab {
      min-height: 44px;
    }
    .lnk {
      min-height: 40px;
      padding: 0 6px;
    }
    .foot :global(.btn),
    .dk-a :global(.btn) {
      min-height: 40px;
    }
  }

  /* Phones: the head stays one row and its buttons go icon-only (named by aria-label), as in the
     mock's 390 head, so the name keeps its room; the dock's buttons share the width. */
  @media (max-width: 480px) {
    .top {
      flex-wrap: nowrap;
      gap: 6px;
      padding-left: 12px;
    }
    .top h2 {
      flex: 0 1 auto;
    }
    .top :global(.hbtn) {
      width: 40px;
      min-height: 40px;
      padding: 0;
      justify-content: center;
    }
    .top .bl {
      display: none;
    }
    .top .pill,
    .top :global(.btn) {
      flex: none;
    }
    .sub {
      padding: 6px 12px;
    }
    .pmex {
      margin: -2px 12px 8px;
    }
    .wtabs {
      padding: 0 6px;
    }
    .body {
      padding: 12px 12px 64px;
    }
    .addsess {
      grid-template-columns: 1fr;
    }
    .dock {
      padding: 10px 12px;
    }
    .dk-a {
      flex-basis: 100%;
    }
    .dk-a > :global(*) {
      flex: 1;
    }
    .foot {
      padding: 10px 12px;
    }
  }
</style>
