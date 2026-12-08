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
  import { tick, type Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import {
    DEFAULT_DELOAD,
    deloadRulesText,
    draftWeek,
    formatPatternBalance,
    primaryPattern,
    progressionLabel,
    sessionFocus,
    sessionsPatternBalance,
    type AiProgramDraft,
    type SignalProgram,
    type SlotChange,
  } from "@pt/shared";
  import { api } from "$lib/api";
  import type {
    AiDraftDto,
    CardioTemplatesDto,
    ClientDto,
    ExerciseDto,
    GenerationDto,
    ModalityDto,
    ProgramDto,
    ProgramExampleDto,
    ProgramSessionDto,
    SessionTypeDto,
  } from "$lib/api/types";
  import { changeSummary, type VersionRow, type VersionView } from "$lib/chatRefine";
  import type { DraftEditor, DraftEditOps } from "$lib/draftEditor.svelte";
  import { followSelection, refKey } from "$lib/draftEditMenu";
  import { draftSessionTags } from "$lib/draftReview";
  import { loadDraftEditing } from "$lib/pageLoads";
  import { changedWeeks, DIRECTIVE_SHORT, draftExercise, groupChanges, namedExercise, nextSessionName, planStrip, weekStatus } from "$lib/plan/draftCanvas";
  import { autoPlaceOps, copyWeekOps, deloadWeekOps, draftCopyTargets, draftSessionsAsProgram, restoreOps } from "$lib/plan/draftWeeks";
  import { copyTargetLabel, directiveLine, weekdayDayMonth } from "$lib/programEdit";
  import { markExample, type ExampleMark } from "$lib/programEditing";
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
  import DraftCompare from "./DraftCompare.svelte";
  import ExampleForm from "./ExampleForm.svelte";
  import WeekCalendar from "$lib/components/WeekCalendar.svelte";
  import StartDateDialog from "$lib/components/StartDateDialog.svelte";
  import OverflowMenu, { type OverflowItem } from "$lib/ui/OverflowMenu.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import type { DraftRowContext } from "./DraftRowEditor.svelte";
  import SelectButtonPanel from "$lib/ui/SelectButtonPanel.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import AddButton from "$lib/ui/AddButton.svelte";
  import Button from "$lib/ui/Button.svelte";
  import CloseButton from "$lib/ui/CloseButton.svelte";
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
    /** Under the block plan on the Plan tab: the member's deload rule card. */
    planFoot?: Snippet;
    /** Every version of the chain, oldest first: Compare and Restore read their drafts. */
    chain?: GenerationDto[];
    /** The program the draft was approved into, once approved (the ⋯ menu acts on it). */
    program?: ProgramDto | null;
    /** The member: their days (Auto-place) and deload rule (Deload this week). */
    client?: ClientDto | null;
    /** Movement patterns by exercise id, for the week's balance line. */
    catalogById?: ReadonlyMap<string, Pick<ExerciseDto, "movementPatterns">>;
    /** The approved program changed (a new start date), or was deleted (null). */
    onprogram?: (program: ProgramDto | null, deletedId?: string) => void;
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
    planFoot,
    chain = [],
    program = null,
    client = null,
    catalogById = new Map(),
    onprogram,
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

  // —— the week: its balance, List / Calendar, supersets made or broken ——————————————
  const patternOf = (id: string) => primaryPattern({ movementPatterns: catalogById.get(id)?.movementPatterns ?? [] });
  const balance = $derived(shownWeek ? formatPatternBalance(sessionsPatternBalance(shownWeek.sessions.filter((s) => s.kind !== "cardio"), patternOf)) : "");
  let weekView = $state<"list" | "calendar">("list");
  const calSessions = $derived((shownWeek ? draftSessionsAsProgram(shownWeek.sessions as AiProgramDraft["weeks"][number]["sessions"]) : []) as unknown as ProgramSessionDto[]);
  /** A session dragged to a day on the calendar: its day changes in this week. */
  function calPlace(sid: string, weekday: number | null) {
    const day = Number(sid.slice(1));
    if (!ctx || editor.busy || !day) return;
    void run([{ op: "session", day, weekday, ...(opWeek != null ? { week: opWeek } : {}) }]);
  }
  function calSelect(sid: string) {
    el?.querySelector<HTMLElement>(`article[data-day="${sid.slice(1)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  const prevWeek = $derived(previous ? draftWeek(previous, view.week) : null);
  const grouped = $derived(view.version > 1 && prevWeek && shownWeek ? groupChanges(prevWeek, shownWeek, tags) : []);
  const changeCount = $derived(view.changes.length + grouped.length);

  // —— week tools while editing: Copy this week to…, Deload this week, Auto-place ———————————
  const toolOpts = $derived({ labels: roleLabels.all, keepOrder: view.generation.trainerOrder ?? false });
  /** Why the last week tool changed nothing ("Week 2 is already like week 1"). */
  let toolNote = $state<string | null>(null);
  async function weekTool(make: () => DraftEditOps | null, same: string) {
    if (!draft || editor.busy) return;
    let ops: DraftEditOps | null;
    try {
      ops = make();
    } catch (e) {
      toolNote = (e as Error).message || "That didn't work on this week";
      return;
    }
    if (!ops) {
      toolNote = same;
      return;
    }
    toolNote = null;
    await run(ops);
  }
  const copyItems = $derived<OverflowItem[]>(
    draft && ctx
      ? draftCopyTargets(draft as AiProgramDraft, view.week).map((t) => ({
          ...copyTargetLabel(t),
          ...(t.kind === "week" ? { section: "One week" } : {}),
          onselect: () => void weekTool(() => copyWeekOps(draft as AiProgramDraft, view.week, t.weeks, toolOpts), `Already the same as week ${view.week}.`),
        }))
      : [],
  );
  const deloadRule = $derived(client?.effectiveDeload ?? DEFAULT_DELOAD);
  const placeDays = $derived(client?.trainingDays?.length ? { trainingDays: client.trainingDays, cardioDays: client.cardioDays ?? null, longRunDay: client.longRunDay ?? null } : null);

  // —— versions: Compare, Restore ——————————————————————————————————————————
  /** Compare two versions in place of the week (the mock's Compare tab); null when off. */
  let cmp = $state<{ a: number; b: number } | null>(null);
  /** Open the Compare tab: v`a` with v`b` (the review card's "Compare"), else the version shown with the latest. */
  export async function openCompare(a0?: number, b0?: number) {
    const b = b0 ?? latest;
    const a = a0 ?? (view.version < latest ? view.version : Math.max(1, latest - 1));
    cmp = { a, b };
    scroller?.scrollTo({ top: 0 });
    await tick();
    el?.querySelector<HTMLElement>("#ctab")?.focus();
  }
  async function closeCompare() {
    cmp = null;
    await tick();
    el?.querySelector<HTMLElement>(`#wtab-${view.week}, .top .trigger`)?.focus();
  }
  let restoring = $state(false);
  let restoreNote = $state<string | null>(null);
  /** Restore the version on screen as the next version (its weeks, then its block plan when that differs). */
  async function restore() {
    const older = chain[view.version - 1];
    const tipGen = chain[latest - 1];
    if (!older?.draft || !tipGen?.draft || restoring || editor.busy) return;
    const { ops, why } = restoreOps(tipGen.draft as AiProgramDraft, { draft: older.draft as AiProgramDraft, trainerOrder: older.trainerOrder }, { labels: roleLabels.all, keepOrder: tipGen.trainerOrder ?? false });
    const planDiffers = JSON.stringify(older.draft.phasing ?? null) !== JSON.stringify(tipGen.draft.phasing ?? null);
    if (why) return void (restoreNote = why);
    if (!ops && !planDiffers) return void (restoreNote = `v${view.version} is the same as v${latest}.`);
    restoring = true;
    restoreNote = null;
    try {
      if (ops && !(await editor.run(ops))) return void (restoreNote = editor.error);
      if (planDiffers && older.draft.phasing) await editor.savePlan(older.draft.phasing);
    } finally {
      restoring = false;
    }
    await tick();
    el?.querySelector<HTMLElement>(".top .undo, .top .edit")?.focus();
  }
  const canRestore = $derived(!isLatest && !building && editor.lockReason === null && view.generation.status !== "approved");

  // —— the draft's ⋯ menu: Compare, Move start date, Mark as an example, Delete ————————————
  const live = $derived(program?.status === "active");
  /** The approved program's entry in the example library, once looked up. */
  let example = $state<ProgramExampleDto | null>(null);
  $effect(() => {
    const id = program?.id;
    example = null;
    if (!id) return;
    let stale = false;
    api.examples(id).then((list) => !stale && (example = list.find((x) => x.programId === id) ?? null)).catch(() => {});
    return () => (stale = true);
  });
  let marking = $state(false);
  let markBusy = $state(false);
  let markError = $state<string | null>(null);
  async function mark(m: ExampleMark) {
    if (!program) return;
    markBusy = true;
    markError = null;
    try {
      example = await markExample(api, program.id, m);
      marking = false;
      await tick();
      el?.querySelector<HTMLElement>(".exnote")?.focus();
    } catch (e) {
      markError = (e as Error).message || "Couldn't add it to the example library";
    } finally {
      markBusy = false;
    }
  }
  async function unmark() {
    if (!example) return;
    try {
      await api.deleteExample(example.id);
      example = null;
    } catch (e) {
      markError = (e as Error).message || "Couldn't remove it from the example library";
    }
  }
  let deleting = $state(false);
  let deleteAsk = $state(false);
  let deleteError = $state<string | null>(null);
  async function deleteProgram() {
    if (!program || deleting) return;
    deleting = true;
    deleteError = null;
    try {
      await api.deleteProgram(program.id);
      onprogram?.(null, program.id);
      await closeDelete();
    } catch (e) {
      deleteError = (e as Error).message || "Couldn't delete it";
    } finally {
      deleting = false;
    }
  }
  /** Move start date: the live program's Week 1 (its logs show which sessions change week). */
  let moving = $state(false);
  let moveLogs = $state<{ programId: string; date: string; programSessionId?: string | null; id?: string }[]>([]);
  async function openMove() {
    if (!program || !client) return;
    moveLogs = await api.sessionLogs(client.id, program.id).catch(() => []);
    moving = true;
  }
  async function moveStart(startsOn: string) {
    if (!program) return;
    const p = await api.setProgramStartsOn(program.id, startsOn);
    moving = false;
    onprogram?.(p);
  }
  const versions = $derived(chain.length || latest);
  const menuItems = $derived<OverflowItem[]>([
    ...(versions > 1 ? [{ label: "Compare versions…", icon: "layers" as const, onselect: () => void openCompare() }] : []),
    {
      label: "Move start date",
      hint: live && program?.startsOn ? `Week 1 starts ${weekdayDayMonth(program.startsOn)}` : "Available once it's live",
      disabled: !live || !client,
      onselect: () => void openMove(),
    },
    example
      ? { label: "Remove from your examples", hint: "It's an example for similar members now", onselect: () => void unmark() }
      : {
          label: "Mark as an example",
          hint: program && program.status !== "archived" ? "Reuse it for similar members" : "Approve it first",
          disabled: !program || program.status === "archived",
          onselect: () => void openMark(),
        },
    {
      label: "Delete draft",
      hint: !program
        ? "Not approved: reject it from the review instead"
        : live
          ? "It's live: start the next block to replace it"
          : `Removes the approved program. ${member}'s live program doesn't change.`,
      disabled: !program || live || program.status === "archived",
      tone: "danger" as const,
      onselect: () => void askDelete(),
    },
  ]);
  async function openMark() {
    marking = true;
    markError = null;
    scroller?.scrollTo({ top: 0 });
    await tick();
    el?.querySelector<HTMLInputElement>(".exform input")?.focus({ preventScroll: true });
  }
  /** The ask closes (kept, or deleted): focus goes back to the ⋯ it came from, else the heading. */
  async function closeDelete() {
    deleteAsk = false;
    await tick();
    const more = el?.querySelector<HTMLElement>('button[aria-label="Draft options"]');
    if (more) more.focus();
    else focusCanvasHead(el);
  }
  async function askDelete() {
    deleteAsk = true;
    deleteError = null;
    await tick();
    el?.querySelector<HTMLElement>(".delask .btn")?.focus();
  }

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
      {#if isLatest}
        <!-- Nothing to pick yet (an unapproved draft with one version): no ⋯ at all. -->
        {#if menuItems.some((i) => !i.disabled)}<OverflowMenu items={menuItems} label="Draft options" triggerClass="btn small hbtn more" />{/if}
      {/if}
      {#if sheet.current}
        <Button type="button" small class="hbtn hide" onclick={onclose}><Icon name="sidebar" />Hide draft</Button>
      {:else}
        <CloseButton label="Hide the draft" onclick={onclose} />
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

    {#if !isLatest}
      <div class="vbar" role="status">
        <span>Viewing <b>v{view.version}</b>, read-only</span>
        <span class="sep" aria-hidden="true">·</span>
        <LinkButton onclick={() => onview(latest)}>Back to latest</LinkButton>
        <span class="grow"></span>
        {#if view.generation.status !== "approved"}
          <Button
            small
            disabled={!canRestore || restoring}
            title={canRestore ? `Make v${view.version} the next version (v${latest} stays in the list)` : (lockReason ?? undefined)}
            onclick={restore}>{restoring ? "Restoring…" : "Restore this version"}</Button
          >
        {/if}
        {#if restoreNote}<span class="vnote" role="alert">{restoreNote}</span>{/if}
      </div>
    {/if}

    {#if deleteAsk && program}
      <div class="delask" role="group" aria-label="Delete the approved program">
        <span>Delete “{program.name}”? The approved program goes; this draft's versions stay in the chat. {member}'s live program doesn't change.</span>
        {#if deleteError}<span class="vnote" role="alert">{deleteError}</span>{/if}
        <span class="acts">
          <Button small variant="ghost" onclick={closeDelete}>Keep it</Button>
          <ConfirmButton small label="Delete" confirmLabel="Really delete?" variant="danger" disabled={deleting} onconfirm={deleteProgram} />
        </span>
      </div>
    {/if}

    {#if multiWeek || hasPlan || cmp}
      <div class="wtabs x-scroll" role="tablist" aria-label={hasPlan ? "Plan and weeks" : "Draft week"}>
        {#if cmp}
          <button type="button" role="tab" class="wtab plan" id="ctab" aria-selected="true" aria-controls="cv-panel">Compare</button>
        {/if}
        {#if hasPlan}
          <button type="button" role="tab" class="wtab plan" id="ptab" aria-selected={!cmp && tab === "plan"} aria-controls="cv-panel" onclick={() => ((cmp = null), showTab("plan"))}>Plan</button>
        {/if}
        {#each weeks as w (w.week)}
          {@const st = weekStatus(w)}
          {@const dir = planOf(w.week)?.directive}
          {@const on = !cmp && tab === "week" && w.week === view.week}
          <button
            type="button"
            role="tab"
            class="wtab"
            class:locked={st === "locked"}
            id="wtab-{w.week}"
            aria-selected={on}
            aria-controls="cv-panel"
            title={st === "locked" ? `Week ${w.week} — yours, kept as written` : undefined}
            onclick={() => ((cmp = null), pickWeek(w.week))}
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
      <div class="body" class:dim={building !== null} id="cv-panel" role={multiWeek || hasPlan || cmp ? "tabpanel" : undefined} aria-labelledby={cmp ? "ctab" : multiWeek || hasPlan ? (tab === "plan" ? "ptab" : `wtab-${view.week}`) : undefined}>
        {#if marking && program && !example}
          <div class="exform">
            <ExampleForm
              lead="Members with the same goal and level can start from {program.name}. The AI copies its structure and progression, never its loads."
              submitLabel="Add to example library"
              busyLabel="Adding…"
              busy={markBusy}
              error={markError}
              onsubmit={mark}
              oncancel={() => (marking = false)}
            />
          </div>
        {:else if example}
          <p class="exnote" tabindex="-1"><Icon name="check" />In your examples · {example.goal} · {example.level}</p>
        {/if}
        {#if cmp}
          <DraftCompare {chain} rows={history} a={cmp.a} b={cmp.b} onpick={(a, b) => (cmp = { a, b })} onclose={closeCompare} />
        {:else if tab === "plan" && draft?.phasing}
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
          {#if planFoot}<div class="plan-foot">{@render planFoot()}</div>{/if}
        {:else}
          <div class="wkhead">
            <b>Week {view.week}{#if shownWeek?.rotation} · routine {shownWeek.rotation}{/if}</b>
            {#if weekPlan}<DirChip directive={weekPlan.directive}>{weekPlan.directive}</DirChip><span>{directiveLine(weekPlan.directive, deloadRule)}</span>{/if}
            {#if weekPlan?.progression}<span>{progressionLabel(weekPlan.progression)}</span>{/if}
            {#if weekPlan?.note}<span class="note">{weekPlan.note}</span>{/if}
            <label class="marks"><input type="checkbox" bind:checked={showChanges} /> Mark changes</label>
            <span class="vtog">
              <Segmented
                label="Show the week as"
                items={[
                  { value: "list", label: "List" },
                  { value: "calendar", label: "Calendar" },
                ]}
                value={weekView}
                onchange={(v) => (weekView = v)}
              />
            </span>
            <span class="sum">
              {#if view.version > 1}
                <strong>{changeCount} {changeCount === 1 ? "change" : "changes"}</strong>
                since v{view.version - 1}{multiWeek ? ` in W${view.week}` : ""}{view.changes.length ? ` · ${changeSummary(view.changes)}` : ""}{grouped.length ? ` · ${grouped.join(" · ")}` : ""}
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

          {#if ctx}
            <div class="tools">
              {#if hasLater}
                <SelectButtonPanel
                  label="Edits apply to"
                  title="Where structure edits go"
                  options={SCOPES}
                  bind:value={forward}
                  footer="Swaps, adds, removes, moves between prep and main, and session names also go to the later weeks (same A/B letter, never a locked week). Sets and cues stay in their week."
                />
              {/if}
              {#if copyItems.length}
                <OverflowMenu items={copyItems} label="Copy this week to… (week {view.week})" text="Copy this week to…" icon="layers" triggerClass="btn small" disabled={editor.busy} />
              {/if}
              <Button
                small
                aria-disabled={editor.busy || undefined}
                title="Deload week {view.week}: {deloadRulesText(deloadRule)}"
                onclick={() => weekTool(() => deloadWeekOps(draft as AiProgramDraft, view.week, deloadRule, toolOpts), `Week ${view.week} is already as light as the deload rule makes it.`)}>Deload this week</Button
              >
              {#if placeDays}
                <Button
                  small
                  aria-disabled={editor.busy || undefined}
                  title="Spread sessions over {member}'s exercise and run days, for every week"
                  onclick={() => weekTool(() => autoPlaceOps(draft as AiProgramDraft, placeDays, patternOf, toolOpts), `Every session is on ${member}'s days already.`)}>Auto-place</Button
                >
              {/if}
            </div>
            {#if toolNote}<p class="hint" role="status">{toolNote}</p>{/if}
          {/if}

          {#if balance}
            <p class="balance"><b>Balance</b> {balance}<span class="cap">Sets by movement pattern. Movement prep isn't counted.</span></p>
          {/if}
          {#if weekView === "calendar" && shownWeek}
            <div class="cal">
              <WeekCalendar sessions={calSessions} editable={!!ctx} focusOf={(s) => sessionFocus(s as never, patternOf)} onplace={(sid, wd) => calPlace(sid, wd)} onselect={calSelect} />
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
                <AddButton disabled={editor.busy || sessionCount >= 14} onclick={() => (addingSession = true)}>Exercise session</AddButton>
                <AddButton disabled={editor.busy || sessionCount >= 14} onclick={addCardioSession}>Cardio session</AddButton>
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

{#if program && live}
  <StartDateDialog
    mode={moving ? "change" : null}
    program={program as unknown as SignalProgram}
    logs={moveLogs}
    onconfirm={moveStart}
    onclose={() => (moving = false)}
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
  .vtog {
    display: inline-flex;
  }
  .balance {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink);
  }
  .balance b {
    font-weight: 600;
    margin-right: 4px;
  }
  .balance .cap {
    display: block;
    font-size: 11.5px;
    color: var(--muted);
  }
  .cal {
    min-width: 0;
    overflow-x: auto;
  }
  .vbar,
  .delask {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    padding: 8px 16px;
    border-bottom: 1px solid var(--line);
    background: var(--well);
    font-size: 12.5px;
    color: var(--muted);
  }
  .vbar b {
    color: var(--ink);
  }
  .vbar .sep {
    color: var(--faint);
  }
  .vnote {
    flex-basis: 100%;
    color: var(--bad-ink);
  }
  .delask {
    background: var(--bad-bg);
    color: var(--ink);
  }
  .delask .acts {
    display: inline-flex;
    gap: 8px;
    margin-left: auto;
  }
  .exnote {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    color: var(--muted);
  }
  .exnote :global(svg) {
    width: 13px;
    height: 13px;
    color: var(--good);
  }
  .exnote:focus {
    outline: none;
  }
  .plan-foot {
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid var(--line-soft);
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
    .foot :global(.btn) {
      min-height: 40px;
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
