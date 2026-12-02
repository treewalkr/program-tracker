<script lang="ts" module>
  /** Move focus to the canvas's heading (the draft's name), so a screen reader starts there. */
  export function focusCanvasHead(root: ParentNode | null = typeof document === "undefined" ? null : document.getElementById("plan-canvas")) {
    const head = root?.querySelector<HTMLElement>("h2") ?? null;
    if (!head) return;
    head.tabIndex = -1;
    head.focus({ preventScroll: true });
  }

  /**
   * Focus the heading of the canvas `id` once it shows: a panel still loading has none yet. Gives
   * up after `ms`, or when the trainer has moved focus somewhere else in the meantime.
   */
  export function focusCanvasHeadSoon(id: string, ms = 8000) {
    const from = document.activeElement;
    const moved = () => {
      const at = document.activeElement;
      return !!at && at !== document.body && at !== from && !document.getElementById(id)?.contains(at);
    };
    const go = () => {
      if (moved()) return true;
      const root = document.getElementById(id);
      if (!root?.querySelector("h2")) return false;
      focusCanvasHead(root);
      return true;
    };
    if (go()) return;
    const obs = new MutationObserver(() => go() && stop());
    const timer = setTimeout(() => stop(), ms);
    function stop() {
      obs.disconnect();
      clearTimeout(timer);
    }
    obs.observe(document.body, { childList: true, subtree: true });
  }
</script>

<script lang="ts">
  import { tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { draftWeek, progressionLabel, type SlotChange } from "@pt/shared";
  import { api } from "$lib/api";
  import type { AiDraftDto, CardioTemplatesDto, ExerciseDto, ModalityDto, SessionTypeDto } from "$lib/api/types";
  import { changeSummary, type VersionRow, type VersionView } from "$lib/chatRefine";
  import type { DraftEditor, DraftEditOps } from "$lib/draftEditor.svelte";
  import { followSelection, refKey } from "$lib/draftEditMenu";
  import { draftSessionTags } from "$lib/draftReview";
  import { loadDraftEditing } from "$lib/pageLoads";
  import { changedWeeks, DIRECTIVE_SHORT, draftExercise, namedExercise, nextSessionName, planStrip, weekStatus } from "$lib/plan/draftCanvas";
  import { roleLabels } from "$lib/roleLabelStore.svelte";
  import { liftFeedback } from "$lib/feedback/lift";
  import type { SlotMark } from "$lib/components/SessionCard.svelte";
  import VersionPicker from "$lib/components/VersionPicker.svelte";
  import DraftEditDock from "$lib/components/DraftEditDock.svelte";
  import BlockPlanEditor from "$lib/components/BlockPlanEditor.svelte";
  import BlockPlanStrip from "$lib/components/BlockPlanStrip.svelte";
  import DirChip from "$lib/components/DirChip.svelte";
  import ExercisePicker from "$lib/components/ExercisePicker.svelte";
  import DraftSessionCard from "./DraftSessionCard.svelte";
  import type { DraftRowContext } from "./DraftRowEditor.svelte";
  import SelectButtonPanel from "$lib/ui/SelectButtonPanel.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Button from "$lib/ui/Button.svelte";
  import LinkButton from "$lib/ui/LinkButton.svelte";

  /**
   * The canvas beside the plan chat: one AI draft, open on a version. A side panel from 921px; below
   * that a full-screen sheet over the chat, closed from its head. Laid out as the mock's canvas:
   *
   * - the head: the draft's name, the version picker, the one Undo, Edit / Done and close;
   * - the plan strip: the phase, how many phases, sessions and days;
   * - week tabs: a Plan tab (the block plan, saved as the next version) and a tab per week with a
   *   status square, the A/B letter, the phase in small type and a dot on weeks that changed;
   * - the week: its plan line, then each session as a card (DraftSessionCard).
   *
   * Edit turns the latest version's cards into framed cells; every change is a draft-edit op, saved
   * as a version (or folded into the latest hand edit), with Undo in the head for as long as the
   * version it was made on is still the latest. "Edits apply to" sends structure edits to the later
   * weeks as well. Older versions, a build in flight and a fill's locked weeks stay read-only.
   * The foot says how ready the draft is ("All 6 weeks ready · 1 check to look at") with Review &
   * approve, which brings up the review card in the chat (the canvas stays on the weeks). Once
   * decided, the foot says where the draft stands. Escape closes the sheet.
   *
   * The sheet is a modal dialog: it takes focus when it opens and Tab stays inside it. The side
   * panel is a labelled region; the page moves focus into it when the trainer opens it and back to
   * the opener when it closes.
   */
  interface Props {
    view: VersionView;
    /** The version before the shown one, for the weeks it changed (a dot on their tabs). */
    previous?: AiDraftDto | null;
    latest: number;
    history: VersionRow[];
    unproposed?: SlotChange[];
    building?: { next: number; elapsed: string } | null;
    editor: DraftEditor;
    /** The Plan tab or the shown week (the review card's "Open plan" and "Go to week N" set it). */
    tab?: "week" | "plan";
    /** Warnings across the latest version's weeks, for the foot ("1 check to look at"). */
    checks?: number;
    /**
     * Where the draft stands once decided; null while it waits for review. A week or fill draft is
     * `applied`: written into the live program (`written` says what, "Week 3 written into “…”").
     */
    decision?: { status: "approved" | "live" | "rejected" | "applied"; programHref: string | null; written?: string } | null;
    /** The member's first name, for the foot. */
    member?: string;
    onreview?: () => void;
    onactivate?: () => void;
    onagain?: () => void;
    onview: (version: number) => void;
    onweek: (week: number) => void;
    oncancel?: () => void;
    onclose: () => void;
  }

  let {
    view,
    previous = null,
    latest,
    history,
    unproposed = [],
    building = null,
    editor,
    tab = $bindable("week"),
    checks = 0,
    decision = null,
    member = "Your member",
    onreview,
    onactivate,
    onagain,
    onview,
    onweek,
    oncancel,
    onclose,
  }: Props = $props();

  const draft = $derived(view.generation.draft);
  const title = $derived(draft?.name ?? "Draft");
  const weeks = $derived(draft?.weeks ?? []);
  const multiWeek = $derived(weeks.length > 1);
  /** The op week for hand edits: the shown week when the draft has several. */
  const opWeek = $derived(multiWeek ? view.week : null);
  const shownWeek = $derived(draft ? draftWeek(draft, view.week) : null);
  const shownLocked = $derived(shownWeek?.locked === true);
  const isLatest = $derived(view.version === latest);
  const strip = $derived(draft ? planStrip(draft, view.week) : null);
  const changed = $derived(changedWeeks(previous, draft));
  const planOf = (n: number) => draft?.phasing?.weeks?.find((w) => w.week === n) ?? null;
  const weekPlan = $derived(planOf(view.week));

  /** Why hand edits are off right now, or null when they are on (the editor knows the chat's reasons). */
  const lockReason = $derived(
    building
      ? `Editing pauses while v${building.next} builds`
      : !isLatest
        ? `Only the latest version (v${latest}) can be edited`
        : editor.lockReason
  );
  const canEdit = $derived(lockReason === null && !!draft);

  // —— the Plan tab ————————————————————————————————————————————————
  const hasPlan = $derived(view.generation.kind === "block" && !!draft?.phasing);
  let scroller = $state<HTMLDivElement>();
  /** A new tab opens at its top. */
  function showTab(t: "week" | "plan") {
    if (t !== tab) scroller?.scrollTo({ top: 0 });
    tab = t;
  }
  $effect(() => {
    if (tab === "plan" && !hasPlan) tab = "week";
  });

  // —— Edit ————————————————————————————————————————————————————————
  let editing = $state(false);
  let forward = $state<"week" | "later">("week");
  let loaded = $state<{ exercises: ExerciseDto[]; sessionTypes: SessionTypeDto[]; modalities: ModalityDto[]; cardioTemplates: CardioTemplatesDto } | null>(null);
  let loadError = $state<string | null>(null);
  let loading: Promise<void> | null = null;
  function load() {
    loading ??= loadDraftEditing(api)
      .then((r) => {
        loaded = r;
        loadError = null;
      })
      .catch((err: Error) => {
        loadError = err.message || "Couldn't load the exercise library";
        loading = null;
      });
  }
  function setEditing(on: boolean) {
    editing = on;
    editor.setSelecting(on);
    if (on) load();
  }
  // Edit mode outlasts a moment of lock (the URL catching up with a saved version); the cells come back with it.

  const ctx = $derived<DraftRowContext | null>(
    editing && canEdit && !shownLocked && draft && loaded
      ? {
          draft,
          week: opWeek,
          labels: roleLabels.all,
          keepOrder: view.generation.trainerOrder ?? false,
          forward: forward === "later",
          busy: editor.busy,
          catalog: loaded.exercises,
          run,
        }
      : null
  );

  // —— where the trainer was, across a save ————————————————————————————
  /** The row whose Details fold is open ("day:slot"); it follows its row when rows move. */
  let openKey = $state<string | null>(null);
  /** Where focus was in the canvas when an edit was made: its row and the control's name. */
  let focusAt: { key: string | null; label: string | null } = { key: null, label: null };
  function noteFocus(e: FocusEvent) {
    const t = e.target as HTMLElement | null;
    const row = t?.closest<HTMLElement>(".row[data-slot]");
    const day = t?.closest<HTMLElement>("[data-day]")?.dataset.day;
    focusAt = { key: row && day ? `${day}:${row.dataset.slot}` : null, label: t?.getAttribute("aria-label") ?? null };
  }

  /**
   * Save an edit, then keep the trainer's place: the open Details fold follows its row, and when
   * the focused control went away (a remove, a move, Undo) focus goes to the same control in the
   * row's new place, else that row's Details, else Undo or Edit.
   */
  async function run(ops: DraftEditOps): Promise<boolean> {
    const at = focusAt;
    const before = openKey;
    const ok = await editor.run(ops);
    if (!ok) return ok;
    // Only a content edit on the open row itself keeps the fold where it is; a remove or add closes it.
    const list = typeof ops === "function" ? null : ops;
    const sameRow = !list || list.every((op) => "ref" in op && before === refKey(op.ref) && ["sets", "cue", "role", "swap"].includes(op.op));
    // A removed row's place is the next row's: focus goes to its Details, never its Remove.
    const removed = !!list?.some((op) => op.op === "remove" || op.op === "removeSession");
    await keepPlace(removed ? { key: at.key, label: null } : at, before, sameRow, removed);
    return ok;
  }

  async function undo() {
    if (editor.busy) return;
    if (await editor.undo()) await keepPlace({ key: null, label: null }, openKey, true);
  }

  /**
   * After a save: the open fold follows its row when rows moved, stays for an edit of its own row
   * (`keepFold`), else closes; focus that lost its control (or a removed row's) finds its place again.
   */
  async function keepPlace(at: { key: string | null; label: string | null }, fold: string | null, keepFold: boolean, force = false) {
    const undo = editor.lastSaved?.undo ?? [];
    const moved = undo[0]?.op === "restore";
    const follow = (k: string | null) => (k && moved ? (followSelection([k], undo)[0] ?? null) : k);
    openKey = moved ? follow(fold) : keepFold ? fold : null;
    await tick();
    const now = document.activeElement as HTMLElement | null;
    if (!force && now && now !== document.body && now.isConnected && el?.contains(now) && now.getAttribute("aria-disabled") !== "true") return;
    refocus(follow(at.key), at.label);
  }

  function refocus(key: string | null, label: string | null) {
    const [day, slot] = key?.split(":") ?? [];
    const row = key ? el?.querySelector<HTMLElement>(`[data-day="${day}"] .row[data-slot="${slot}"]`) : null;
    const same = row && label ? [...row.querySelectorAll<HTMLElement>("[aria-label]")].find((x) => x.getAttribute("aria-label") === label && !x.matches(":disabled")) : null;
    const target =
      same ??
      row?.querySelector<HTMLElement>("button[aria-expanded]") ??
      el?.querySelector<HTMLElement>(".top .undo") ??
      el?.querySelector<HTMLElement>(".top .edit");
    target?.focus();
  }

  const hasLater = $derived(weeks.some((w) => w.week > view.week && !w.locked));
  const SCOPES = [
    { value: "week" as const, label: "This week only" },
    { value: "later" as const, label: "This week and later" },
  ];

  function pickWeek(n: number) {
    showTab("week");
    editor.clear();
    onweek(n);
  }

  // —— sessions ————————————————————————————————————————————————————
  const tags = $derived(draftSessionTags(shownWeek?.sessions ?? []));
  const keyOf = (c: SlotChange) => `${c.week ?? ""}:${c.day}:${c.beforeSlot}:${c.afterSlot}:${c.kind}`;
  const unproposedKeys = $derived(new Set(unproposed.map(keyOf)));
  let showChanges = $state(true);
  /** One mark map per session, keyed by the stored slot in the shown version. */
  const marksByDay = $derived.by(() => {
    const days: Map<number, SlotMark>[] = view.sessions.map(() => new Map());
    if (!showChanges) return days;
    for (const c of view.changes) {
      if (c.afterSlot == null) continue;
      days[c.day - 1]?.set(c.afterSlot, {
        kind: unproposedKeys.has(keyOf(c)) ? "unproposed" : "changed",
        was: c.kind === "swap" || c.kind === "rx" ? c.from : null,
      });
    }
    return days;
  });
  /** Names and patterns per stored slot, per session (the catalogue's name for an id-only row). */
  const shownBySlot = $derived(view.sessions.map((s) => new Map((s.exercises ?? []).map((e) => [e.slot ?? 0, { name: e.name, movementPatterns: e.movementPatterns }]))));

  // —— adding a session ——————————————————————————————————————————————
  let addingSession = $state(false);
  const sessionCount = $derived(shownWeek?.sessions.length ?? 0);
  const fwdOp = <T extends object>(op: T) => ({ ...op, ...(opWeek != null ? { week: opWeek } : {}), ...(forward === "later" ? { forward: true } : {}) });
  function addExerciseSession(ex: { id: string; name: string }) {
    addingSession = false;
    const name = nextSessionName(shownWeek?.sessions ?? [], "exercises");
    if (editor.busy) return;
    void run([fwdOp({ op: "addSession" as const, session: { name, kind: "exercises" as const, exercises: [draftExercise(ex, "main")] } })]);
  }
  function addCardioSession() {
    const name = nextSessionName(shownWeek?.sessions ?? [], "cardio");
    const modality = loaded?.modalities.find((m) => !m.archivedAt)?.name ?? "Bike";
    if (editor.busy) return;
    void run([fwdOp({ op: "addSession" as const, session: { name, kind: "cardio" as const, cardio: { modality, durationMin: 30 }, exercises: [] } })]);
  }
  const createNamed = async (input: Parameters<typeof namedExercise>[0]) => namedExercise(input);

  // —— the foot ————————————————————————————————————————————————————————
  /** "All 6 weeks ready" / "Week 5 ready", or the older version on screen. */
  const readyLine = $derived(
    !isLatest
      ? `Viewing v${view.version}, read-only`
      : view.generation.kind === "week"
        ? `Week ${view.generation.targetWeek ?? weeks[0]?.week ?? ""} ready`
        : weeks.length === 1
          ? "The week is ready"
          : `All ${weeks.length} weeks ready`,
  );
  const decidedLine = $derived(
    decision?.status === "applied"
      ? `${decision.written ?? "Written into the program"} · ${member} sees it now`
      : decision?.status === "live"
      ? `Live · ${member} sees it now`
      : decision?.status === "approved"
        ? "Approved · not live yet"
        : decision?.status === "rejected"
          ? `Rejected · ${member}'s program didn't change`
          : "",
  );

  /** Below 921px the canvas is a full-screen sheet over the chat. */
  const sheet = new MediaQuery("max-width: 920px");
  let el = $state<HTMLElement | null>(null);

  // The sheet opens as a dialog: focus goes to its heading.
  $effect(() => {
    if (!el || !sheet.current) return;
    if (el.contains(document.activeElement)) return;
    void tick().then(() => focusCanvasHead(el));
  });

  /** What Tab can reach inside the sheet. */
  function focusables(): HTMLElement[] {
    if (!el) return [];
    return [...el.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])")].filter(
      (x) => x.getClientRects().length > 0,
    );
  }

  /** The sheet is modal: Tab and Shift+Tab wrap inside it instead of reaching the chat under it. */
  function trapTab(e: KeyboardEvent) {
    const els = focusables();
    if (!els.length) return;
    const first = els[0];
    const last = els[els.length - 1];
    const at = document.activeElement as HTMLElement | null;
    const inside = !!at && !!el?.contains(at);
    if (e.shiftKey && (!inside || at === first)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (!inside || at === last)) {
      e.preventDefault();
      first.focus();
    }
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (!sheet.current || e.defaultPrevented) return;
    if (e.key === "Escape") onclose();
    else if (e.key === "Tab") trapTab(e);
  }}
/>

<aside
  bind:this={el}
  class="canvas"
  id="plan-canvas"
  role={sheet.current ? "dialog" : "region"}
  aria-modal={sheet.current ? "true" : undefined}
  aria-label="Draft canvas"
  onfocusin={noteFocus}
>
  <section class="pane" aria-busy={building !== null} aria-label={title}>
    <div class="top">
      <h2>{title}</h2>
      <VersionPicker rows={history} current={view.version} building={building?.next ?? null} onpick={onview} />
      <span class="grow"></span>
      {#if editor.canUndo}
        <Button type="button" small class="hbtn undo" aria-disabled={editor.busy || undefined} title="Undo: {editor.canUndo.text}" onclick={undo}><Icon name="undo" />Undo</Button>
      {/if}
      <Button
        type="button"
        small
        class="hbtn edit"
        aria-pressed={editing && canEdit}
        disabled={!canEdit}
        title={lockReason ?? (editing ? "Done editing" : "Change sets, exercises and sessions by hand")}
        onclick={() => setEditing(!editing)}
      >
        <Icon name={editing && canEdit ? "check" : "pencil"} />{editing && canEdit ? "Done" : "Edit"}
      </Button>
      {#if sheet.current}
        <Button type="button" small class="hbtn hide" onclick={onclose}><Icon name="sidebar" />Hide draft</Button>
      {:else}
        <button type="button" class="close" aria-label="Hide the draft" onclick={onclose}><Icon name="x" /></button>
      {/if}
    </div>

    {#if strip}
      <div class="meta">
        <Icon name="layers" />
        {#if strip.scheme}<b>{strip.scheme}</b>{/if}
        {#each strip.parts as p, i (i)}<span class:dot={i > 0 || !!strip.scheme}>{p}</span>{/each}
        {#if view.generation.manualEdit}<span class="dot you">edited by you</span>{/if}
      </div>
    {/if}

    {#if building}
      <div class="building" role="status">
        <span class="spinner" aria-hidden="true"></span>
        <span>Building <strong>v{building.next}</strong> · v{latest} shown until it lands</span>
        <span class="elapsed">{building.elapsed}</span>
        <Button type="button" small onclick={() => oncancel?.()}>Cancel</Button>
      </div>
    {/if}

    {#if multiWeek || hasPlan}
      <div class="wtabs x-scroll" role="tablist" aria-label={hasPlan ? "Plan and weeks" : "Draft week"}>
        {#if hasPlan}
          <button type="button" role="tab" class="wtab plan" id="ptab" aria-selected={tab === "plan"} aria-controls="cv-panel" onclick={() => showTab("plan")}>Plan</button>
        {/if}
        {#each weeks as w (w.week)}
          {@const st = weekStatus(w)}
          {@const dir = planOf(w.week)?.directive}
          {@const on = tab === "week" && w.week === view.week}
          <button
            type="button"
            role="tab"
            class="wtab"
            class:locked={st === "locked"}
            id="wtab-{w.week}"
            aria-selected={on}
            aria-controls="cv-panel"
            title={st === "locked" ? `Week ${w.week} — yours, kept as written` : undefined}
            onclick={() => pickWeek(w.week)}
          >
            <i class="sq {st}" aria-hidden="true"></i>W{w.week}{#if w.rotation}<span class="ab">·{w.rotation}</span>{/if}
            {#if st === "locked"}<span class="lk"><Icon name="lock" /></span>{/if}
            {#if dir}<small>{DIRECTIVE_SHORT[dir]}</small>{/if}
            {#if changed.has(w.week)}<span class="chg" aria-hidden="true"></span>{/if}
            <span class="sr">{st === "bare" ? ", a session has no main exercise" : st === "locked" ? ", locked" : ""}{changed.has(w.week) ? `, changed since v${view.version - 1}` : ""}</span>
          </button>
        {/each}
      </div>
    {/if}

    <div class="scroll" bind:this={scroller}>
      <div class="body" class:dim={building !== null} id="cv-panel" role={multiWeek || hasPlan ? "tabpanel" : undefined} aria-labelledby={multiWeek || hasPlan ? (tab === "plan" ? "ptab" : `wtab-${view.week}`) : undefined}>
        {#if tab === "plan" && draft?.phasing}
          {#if canEdit && editor.plans}
            <BlockPlanEditor
              stacked
              phasing={draft.phasing}
              nextVersion={latest + 1}
              saving={editor.busy}
              error={editor.error}
              onsave={(p) => void editor.savePlan(p)}
              oncancel={() => (tab = "week")}
            />
          {:else}
            {#if lockReason}<p class="hint"><Icon name="lock" />{lockReason}</p>{/if}
            <BlockPlanStrip phasing={draft.phasing} />
          {/if}
        {:else}
          <div class="wkhead">
            <b>Week {view.week}{#if shownWeek?.rotation} · routine {shownWeek.rotation}{/if}</b>
            {#if weekPlan}<DirChip directive={weekPlan.directive}>{weekPlan.directive}</DirChip>{/if}
            {#if weekPlan?.progression}<span>{progressionLabel(weekPlan.progression)}</span>{/if}
            {#if weekPlan?.note}<span class="note">{weekPlan.note}</span>{/if}
            <label class="marks"><input type="checkbox" bind:checked={showChanges} /> Mark changes</label>
            <span class="sum">
              {#if view.version > 1}
                <strong>{view.changes.length} {view.changes.length === 1 ? "change" : "changes"}</strong>
                since v{view.version - 1}{multiWeek ? ` in W${view.week}` : ""}{view.changes.length ? ` · ${changeSummary(view.changes)}` : ""}
              {:else}
                First draft
              {/if}
            </span>
          </div>

          {#if shownLocked}
            <p class="hint"><Icon name="lock" />Week {view.week} is yours — it stays as you wrote it. Edits are off here.</p>
          {:else if lockReason && editor}
            <p class="hint"><Icon name="lock" />{lockReason}</p>
          {:else if editing && !loaded}
            <p class="hint" role="status">{loadError ?? "Loading the exercise library…"}</p>
          {/if}

          {#if ctx && hasLater}
            <div class="tools">
              <SelectButtonPanel
                label="Edits apply to"
                title="Where structure edits go"
                options={SCOPES}
                bind:value={forward}
                footer="Swaps, adds, removes, moves between prep and main, and session names also go to the later weeks (same A/B letter, never a locked week). Sets and cues stay in their week."
              />
            </div>
          {/if}

          {#each shownWeek?.sessions ?? [] as s, i (i)}
            <DraftSessionCard
              session={s}
              day={i + 1}
              tag={tags[i]}
              shown={shownBySlot[i] ?? new Map()}
              marks={marksByDay[i]}
              {ctx}
              keepOrder={view.generation.trainerOrder ?? false}
              labels={roleLabels.all}
              {sessionCount}
              types={loaded?.sessionTypes ?? []}
              modalities={loaded?.modalities ?? []}
              cardioTemplates={loaded?.cardioTemplates ?? null}
              isSelected={(slot) => editor.isSelected({ day: i + 1, slot })}
              ontoggle={(slot) => editor.toggle({ day: i + 1, slot })}
              openSlot={openKey?.startsWith(`${i + 1}:`) ? Number(openKey.split(":")[1]) : null}
              onopen={(slot) => (openKey = slot == null ? null : `${i + 1}:${slot}`)}
            />
          {/each}

          {#if ctx}
            <div class="addsess">
              {#if addingSession}
                <div class="picker">
                  <ExercisePicker value="" catalog={ctx.catalog} label="First exercise of the new session" onpick={addExerciseSession} oncreate={createNamed} />
                  <Button type="button" variant="ghost" small onclick={() => (addingSession = false)}>Cancel</Button>
                </div>
              {:else}
                <button type="button" class="addbtn" disabled={editor.busy || sessionCount >= 14} onclick={() => (addingSession = true)}><Icon name="plus" />Exercise session</button>
                <button type="button" class="addbtn" disabled={editor.busy || sessionCount >= 14} onclick={addCardioSession}><Icon name="plus" />Cardio session</button>
                {#if sessionCount >= 14}<span class="hint">14 sessions is the weekly limit.</span>{/if}
              {/if}
            </div>
          {/if}
        {/if}
      </div>
    </div>

    <!-- The Feedback pill rides above the dock and the foot together, so it never covers them. -->
    <div class="bottom" {@attach liftFeedback}>
      {#if draft}
        <DraftEditDock {editor} {draft} week={opWeek} labels={roleLabels.all} keepOrder={view.generation.trainerOrder} toastUndo={false} />
      {/if}
      <div class="foot">
        {#if decision}
          <span class="fnote" id="cv-foot">{decidedLine}</span>
          {#if decision.status === "rejected"}
            {#if onagain}<Button type="button" variant="primary" small data-act="again" onclick={onagain}>Draft again</Button>{/if}
          {:else}
            {#if decision.programHref}<Button small href={decision.programHref} data-act="open">Open program</Button>{/if}
            {#if decision.status === "approved" && onactivate}<Button type="button" variant="primary" small data-act="activate" onclick={onactivate}>Activate</Button>{/if}
          {/if}
        {:else}
          <span class="fnote" id="cv-foot">
            {readyLine}{#if checks > 0 && isLatest}<span class="chk">{" · "}<LinkButton disabled={building !== null} onclick={() => onreview?.()}>{checks} {checks === 1 ? "check" : "checks"} to look at</LinkButton></span>{/if}
          </span>
          <Button
            type="button"
            variant="primary"
            small
            aria-describedby="cv-foot"
            disabled={building !== null || !onreview}
            title={building ? `Wait for v${building.next} to build` : `Review v${latest}, then approve it`}
            onclick={() => onreview?.()}>Review &amp; approve</Button
          >
        {/if}
      </div>
    </div>
  </section>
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
  /* Below 921px the canvas is a sheet over the whole page, the chat under it. */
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

  .pane {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .top {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 56px;
    padding: 8px 12px 8px 16px;
    border-bottom: 1px solid var(--line);
  }
  .top h2 {
    margin: 0;
    min-width: 0;
    font-size: 15px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .grow {
    flex: 1;
  }
  .top :global(.hbtn svg) {
    width: 14px;
    height: 14px;
  }
  .top :global(.undo[aria-disabled="true"]) {
    opacity: 0.55;
    cursor: default;
  }
  .top :global(.edit[aria-pressed="true"]) {
    background: var(--hover-ink);
    color: var(--on-ink);
    border-color: var(--hover-ink);
  }
  .close {
    appearance: none;
    width: 32px;
    height: 32px;
    flex: none;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }
  .close:hover {
    background: var(--well);
    color: var(--ink);
  }
  .close:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .close :global(svg) {
    width: 14px;
    height: 14px;
  }

  /* the plan strip under the title */
  .meta {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 6px;
    padding: 8px 16px;
    border-bottom: 1px solid var(--line);
    font-size: 12.5px;
    color: var(--muted);
  }
  .meta :global(svg) {
    width: 14px;
    height: 14px;
    flex: none;
  }
  .meta b {
    color: var(--ink);
    font-weight: 600;
  }
  .meta .dot::before {
    content: "·";
    margin-right: 6px;
    color: var(--faint);
  }
  .meta .you {
    color: var(--blue);
  }

  .building {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 16px;
    background: var(--pulse-now-bg);
    border-bottom: 1px solid var(--blue-line);
    font-size: 13px;
  }
  .building :global(.btn) {
    margin-left: auto;
  }
  .elapsed {
    font: 500 12px/1 var(--font-mono);
    font-variant-numeric: tabular-nums;
  }

  /* week tabs: status square, W1, the phase in small type, a dot on changed weeks */
  .wtabs {
    flex: none;
    display: flex;
    gap: 2px;
    overflow-x: auto;
    padding: 0 12px;
    border-bottom: 1px solid var(--line);
  }
  .wtab {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: none;
    min-height: 38px;
    padding: 0 10px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    font: 600 13px var(--font-ui);
    color: var(--muted);
    cursor: pointer;
    white-space: nowrap;
  }
  .wtab[aria-selected="true"] {
    color: var(--ink);
    border-bottom-color: var(--orange, var(--ink));
  }
  .wtab:hover:not([aria-selected="true"]) {
    color: var(--ink);
  }
  .wtab:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 2px var(--focus);
  }
  .wtab.plan {
    padding-inline: 12px;
    margin-right: 6px;
    border-right: 1px solid var(--line);
  }
  .wtab.locked {
    color: var(--faint);
  }
  .wtab small {
    font: 500 11px var(--font-mono);
    color: var(--muted);
  }
  .sq {
    width: 9px;
    height: 9px;
    border-radius: 2px;
    flex: none;
    background: var(--good, #1a7f37);
  }
  .sq.bare {
    background: none;
    border: 1.5px solid var(--warn, #9a6700);
  }
  .sq.locked {
    background: var(--line);
  }
  .ab {
    font: 500 11px var(--font-mono);
  }
  .lk {
    display: inline-grid;
  }
  .lk :global(svg) {
    width: 11px;
    height: 11px;
  }
  .chg {
    width: 6px;
    height: 6px;
    border-radius: 99px;
    background: var(--blue);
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
    padding: 14px 16px 16px;
    transition: opacity 0.35s cubic-bezier(0.16, 1, 0.3, 1);
    --rx-cols: 52px 66px 72px 50px;
  }
  .body.dim {
    opacity: 0.5;
  }
  .wkhead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    font-size: 13px;
    color: var(--muted);
  }
  .wkhead b {
    color: var(--ink);
  }
  .wkhead .note {
    flex-basis: 100%;
  }
  .marks {
    margin-left: auto;
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-size: 12px;
    cursor: pointer;
  }
  .sum {
    flex-basis: 100%;
    font-size: 12px;
  }
  .sum strong {
    color: var(--ink);
  }
  .hint {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
  }
  .hint :global(svg) {
    width: 12px;
    height: 12px;
    flex: none;
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .addsess,
  .picker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .addbtn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    padding: 0 12px;
    border: 1px dashed var(--line);
    border-radius: 6px;
    background: var(--surface);
    color: var(--blue);
    font: 500 13px var(--font-ui);
    cursor: pointer;
  }
  .addbtn :global(svg) {
    width: 13px;
    height: 13px;
  }
  .addbtn:disabled {
    color: var(--faint);
    cursor: default;
  }

  .bottom {
    flex: none;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    padding: 12px 16px;
    border-top: 1px solid var(--line);
    font-size: 12px;
    color: var(--muted);
  }
  .fnote {
    flex: 1 1 auto;
    min-width: 0;
  }
  .foot :global(.btn) {
    white-space: nowrap;
  }
  .fnote + :global(.btn) {
    margin-left: auto;
  }
  .spinner {
    width: 11px;
    height: 11px;
    border-radius: 99px;
    border: 2px solid var(--blue-line);
    border-top-color: var(--blue);
    animation: spin 0.9s linear infinite;
    display: inline-block;
    flex: none;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation-duration: 3s;
    }
    .body {
      transition: none;
    }
  }

  /* Touch screens of any width: the head's buttons and the tabs are finger-size. */
  @media (pointer: coarse) {
    .close {
      width: 40px;
      height: 40px;
    }
    .top :global(.hbtn) {
      min-height: 40px;
    }
    .top :global(.trigger) {
      height: 40px;
    }
    .marks {
      min-height: 40px;
    }
    .wtab {
      min-height: 44px;
    }
    .addbtn {
      min-height: 40px;
    }
    .foot :global(.btn) {
      min-height: 40px;
    }
  }
  @media (max-width: 980px) {
    .close {
      width: 40px;
      height: 40px;
    }
  }
  /* Phones: the title takes its own row, Hide draft beside it; the lock note sits small beside the review button. */
  @media (max-width: 480px) {
    .top h2 {
      flex: 1 1 0;
      flex-basis: calc(100% - 132px);
      order: -2;
    }
    .top :global(.hide) {
      order: -1;
      margin-left: auto;
    }
    /* Room under the last buttons so the Feedback pill above the foot never covers them. */
    .body {
      padding: 12px 12px 64px;
    }
    .foot {
      padding: 10px 12px;
    }
    .foot :global(.btn) {
      flex: 1;
      justify-content: center;
    }
    .fnote {
      flex-basis: 100%;
    }
  }
</style>
