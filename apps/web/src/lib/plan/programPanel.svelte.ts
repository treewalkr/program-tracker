import {
  addExercise,
  addSession,
  addSet,
  copyWeekTargets,
  forwardWeeks,
  DEFAULT_DELOAD,
  deloadRulesText,
  isAlternating,
  alternatingWeeksDiffer,
  localDateOf,
  normalizeGroups,
  orderByBlock,
  removeSession,
  sessionKey,
  setAlternating,
  type CopyTarget,
  type DeloadSettings,
  type OneRepMaxes,
  type ProgramWeek,
  type SessionBlock,
  type SessionKind,
  type SignalProgram,
} from "@pt/shared";
import type {
  TrainingGoalDto,
  CardioTemplateDto,
  ClientDto,
  CardioTemplateInput,
  CardioTemplatesDto,
  ExerciseDto,
  ExerciseInput,
  HrProfileDto,
  ModalityDto,
  ProgramDto,
  ProgramExampleDto,
  ProgramSessionDto,
  SessionLogDto,
  SessionTypeDto,
  SessionTypeInput,
  TrainerApi,
} from "$lib/api/types";
import type { Answer, AskOptions } from "$lib/leaveGuard.svelte";
import { isDeloaded, type DeloadUndo } from "$lib/deloadUndo";
import { clientDeload } from "$lib/draftReview";
import { loadPlanProgram } from "$lib/pageLoads";
import { validateProgramDoc } from "$lib/programDoc";
import { currentWeekIndex as openingWeekIndex, endedNote, snapshot, weekSpan, weekTabDates } from "$lib/programEdit";
import { programLogView } from "$lib/programLogs";
import {
  addProgramWeek,
  autoPlaceWeeks,
  copyWeekOnto,
  deloadToggle,
  forwardEdits,
  isDeloadWeek,
  labelAllWeeks,
  LOGS_HELD,
  logChecks,
  markExample,
  nowWeekOf,
  placeInWeeks,
  MAX_PROGRAM_WEEKS,
  removeProgramWeek,
  removeWeekRefusal,
  ROTATION_OFF_ASK,
  rotationOff,
  saveDirection,
  type ExampleMark,
  saveProgramDoc,
} from "$lib/programEditing";

const WEEKDAY_NAMES = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** An exercise session with no exercises yet, or a cardio session with no prescription. */
const isEmptySession = (s: ProgramWeek["sessions"][number]) => (s.kind === "cardio" ? !s.cardio : s.exercises.length === 0);

/**
 * The week without its empty sessions, for the forward diff: a session added but not filled yet
 * isn't sent to the later weeks. With `before`, a session that held something there and is empty
 * now stays (emptied, not added), so its removals still go forward. An empty session the `later`
 * weeks hold too (by its track) was there already, not just added: it stays, so removing it goes
 * forward.
 */
function withoutEmptySessions(w: ProgramWeek, before?: ProgramWeek, later: readonly ProgramWeek[] = []): ProgramWeek {
  const kept = new Set(before?.sessions.map((s) => s.id));
  const elsewhere = new Set(later.flatMap((x) => x.sessions.map(sessionKey)));
  return { ...w, sessions: w.sessions.filter((s) => !isEmptySession(s) || kept.has(s.id) || elsewhere.has(sessionKey(s))) };
}

/** One step Undo can take back: the program as it was, and the week shown then. */
interface Step {
  doc: string;
  week: number;
  /** The step only sent an edit to the later weeks: undoing it keeps the edit on its own week. */
  forward?: boolean;
}

export interface ProgramPanelDeps {
  api: TrainerApi;
  /** The page's confirm dialog (the leave guard's asker): A/B off asks which routine to keep. */
  ask: (opts: AskOptions) => Promise<Answer>;
  /** Today, local (YYYY-MM-DD); tests pin it. */
  today?: string;
  /** After a save, a start date change or activation: the page refreshes its own copy. */
  onchange?: (program: ProgramDto) => void;
}

/**
 * The plan chat's program panel: one saved program (live, approved-not-active or archived) open
 * beside the chat, edited the way the program page (`programs/[id]`) edits it — through the same
 * steps in `programEditing.ts` and the rules in `@pt/shared`.
 *
 * - Week tabs carry the week's dates and the member's "now"; the panel opens on that week.
 * - Edit turns the shown week's sessions into framed cells. Cells change the program in place;
 *   the change is committed (one Undo step) when the trainer leaves the session card, switches
 *   week, saves or uses a tool. Structure edits — sessions and exercises added, removed, renamed,
 *   swapped, moved between prep and main — then go to the later weeks the member hasn't finished
 *   ("This week and later"), never touching a logged session or exercise; the toast says where
 *   they went and which weeks kept theirs.
 * - Moves, Auto-place, Deload, Copy this week to…, A/B weeks and the block plan are each one
 *   Undo step. Undo in the head takes back the last step; a forwarded edit comes back in two
 *   (first the later weeks, then the week itself).
 * - Save makes the next version from the version opened (`baseVersion`). A 409 means it changed
 *   elsewhere: only Reload latest gets past it, unless the server already holds these edits.
 * - When the logs can't be read (`logsMissing`) no logged week can be told from the rest: edits stay
 *   on the open week and the tools that write several weeks are held, until `retryLogs` gets them.
 * - Discard drops every unsaved edit; the page's leave guard asks before leaving with edits.
 */
export class ProgramPanel {
  #deps: ProgramPanelDeps;
  /** Today, local (YYYY-MM-DD). */
  today = $state(localDateOf(Date.now()));

  program = $state<ProgramDto | null>(null);
  loadError = $state<string | null>(null);
  loading = $state(false);
  /** The program belongs to another member (a hand-edited URL): its owner's id; nothing is shown or editable. */
  foreignOwner = $state<string | null>(null);
  clientName = $state<string | null>(null);
  /** The member, as last read or saved (the deload rule editor saves it). */
  client = $state<ClientDto | null>(null);
  /** A live program's direction as typed; `program.direction` is the saved one. */
  direction = $state("");
  directionSaving = $state(false);
  directionError = $state<string | null>(null);
  /** The direction just saved: "Saved" shows until it is typed in again. */
  directionSaved = $state(false);
  /** The trainer's goals, for the picker; null = they couldn't be read. */
  goals = $state<TrainingGoalDto[] | null>(null);
  goalSaving = $state(false);
  goalError = $state<string | null>(null);
  /** Its entry in the example library, if it is in it. */
  example = $state<ProgramExampleDto | null>(null);
  markingExample = $state(false);
  exampleError = $state<string | null>(null);
  /** The member's active program, when this one would replace it on activation. */
  replacing = $state<string | null>(null);
  logs = $state<SessionLogDto[]>([]);
  /** The logs couldn't be read: every change stays on the open week until `retryLogs` gets them. */
  logsMissing = $state(false);
  trainingDays = $state<number[]>([]);
  cardioDays = $state<number[] | null>(null);
  longRunDay = $state<number | null>(null);
  oneRepMaxes = $state<OneRepMaxes | null>(null);
  deload = $state<DeloadSettings>(DEFAULT_DELOAD);
  catalog = $state<ExerciseDto[]>([]);
  types = $state<SessionTypeDto[]>([]);
  modalities = $state<ModalityDto[]>([]);
  cardioTemplates = $state<CardioTemplatesDto | null>(null);
  hrVersions = $state<HrProfileDto[]>([]);

  /** Edit is on: the shown week's sessions are framed cells. */
  editing = $state(false);
  /** Structure edits and moves also go to the later weeks ("This week and later"). */
  later = $state(true);
  #weekIndex = $state(0);
  /** A session whose details (notes, cardio) are open. */
  openSession = $state<string | null>(null);
  /** Bumped by Discard and Undo: the block plan editor keeps its own rows, so it remounts. */
  resets = $state(0);

  /** The program as last saved (snapshot), and as at the last commit point. */
  baseline = $state("");
  #committed = $state("");
  history = $state.raw<Step[]>([]);
  deloadUndo = $state.raw<DeloadUndo>(new Map());
  /** An exercise cell that couldn't be read ("RPE abc"): named on the dock, Save held. */
  editorIssue = $state<string | null>(null);

  saving = $state(false);
  /** The last save hit a newer version: only Reload latest gets past it. */
  stale = $state(false);
  saveError = $state<string | null>(null);
  savedAt = $state<string | null>(null);
  activating = $state(false);
  /** What the last step did, with Undo when it can be taken back. */
  toast = $state<{ text: string; undo: boolean; /** Says where an edit went in the later weeks (and which kept theirs). */ forward?: boolean } | null>(null);

  constructor(deps: ProgramPanelDeps) {
    this.#deps = deps;
    if (deps.today) this.today = deps.today;
  }

  // —— derived ————————————————————————————————————————————————————————————
  readonly editable = $derived(this.program != null && this.program.status !== "archived");
  readonly weekIndex = $derived(this.program?.weeks[this.#weekIndex] ? this.#weekIndex : 0);
  readonly currentWeek = $derived(this.program?.weeks[this.weekIndex] ?? null);
  readonly logView = $derived(this.program ? programLogView(this.program as SignalProgram, this.logs) : null);
  /** Each week's dates and past / now / upcoming; null for an approved program not yet active. */
  readonly weekDates = $derived(this.program ? weekTabDates(this.program, this.logs, this.today) : null);
  readonly nowWeek = $derived(nowWeekOf(this.weekDates));
  readonly ended = $derived(this.currentWeek ? endedNote(this.weekDates, this.currentWeek.week, this.clientName) : null);
  readonly checks = logChecks(
    () => this.logView,
    () => this.program?.weeks ?? [],
  );
  readonly #doc = $derived(this.program ? snapshot(this.program) : "");
  readonly dirty = $derived(this.program != null && this.baseline !== "" && this.#doc !== this.baseline);
  /** "3 unsaved edits": the Undo steps (an edit sent to the later weeks counts once), plus the cells changed since the last one. */
  readonly edits = $derived(this.dirty ? Math.max(1, this.history.filter((h) => !h.forward).length + (this.#doc !== this.#committed ? 1 : 0)) : 0);
  readonly validation = $derived.by(() => {
    const doc = this.program ? validateProgramDoc(this.program.weeks) : { ok: true as const };
    return doc.ok && this.editorIssue ? { ok: false as const, message: this.editorIssue } : doc;
  });
  readonly alternating = $derived(this.program ? isAlternating(this.program.weeks) : false);
  readonly weekDeloaded = $derived(this.currentWeek ? isDeloaded(this.deloadUndo, this.currentWeek as ProgramWeek) : false);
  readonly copyTargets = $derived<CopyTarget[]>(this.program && this.currentWeek ? copyWeekTargets(this.program.weeks, this.currentWeek.week) : []);
  readonly canUndo = $derived(this.history.length > 0 || (this.#doc !== "" && this.#committed !== "" && this.#doc !== this.#committed));

  // —— loading ————————————————————————————————————————————————————————————
  async load(clientId: string, programId: string) {
    this.loading = true;
    this.loadError = null;
    this.foreignOwner = null;
    try {
      const r = await loadPlanProgram(this.#deps.api, clientId, programId);
      // Another member's program: its logs were read for the wrong member, so no logged week would be safe.
      if (r.program.clientId && r.program.clientId !== clientId) {
        this.program = null;
        this.foreignOwner = r.program.clientId;
        return;
      }
      this.client = r.detail.client;
      this.clientName = r.detail.client.name;
      this.replacing = r.detail.currentProgram && r.detail.currentProgram.id !== r.program.id && r.detail.currentProgram.status === "active" ? r.detail.currentProgram.name : null;
      this.trainingDays = r.detail.client.trainingDays ?? [];
      this.cardioDays = r.detail.client.cardioDays ?? null;
      this.longRunDay = r.detail.client.longRunDay ?? null;
      this.oneRepMaxes = r.detail.client.oneRepMaxes ?? null;
      this.deload = clientDeload(r.detail.client);
      this.catalog = r.exercises;
      this.types = r.sessionTypes;
      this.modalities = r.modalities;
      this.cardioTemplates = r.cardioTemplates;
      this.hrVersions = r.hrProfiles;
      this.example = r.example;
      this.goals = r.goals;
      this.#open(r.program, r.logs);
    } catch (e) {
      this.loadError = (e as Error).message || "Couldn't load this program";
    } finally {
      this.loading = false;
    }
  }

  /** Show `program` fresh: no edits, on the member's current week (or week `keep`, while the program still has it). */
  #open(program: ProgramDto, read: SessionLogDto[] | null, keep: number | null = null) {
    const logs = read ?? [];
    this.logs = logs;
    this.logsMissing = read === null && !!program.clientId;
    this.program = program;
    this.direction = program.direction ?? "";
    this.directionSaved = false;
    this.directionError = null;
    this.goalError = null;
    this.baseline = snapshot(program);
    this.#committed = this.baseline;
    this.history = [];
    this.deloadUndo = new Map();
    this.editorIssue = null;
    this.openSession = null;
    this.toast = null;
    this.saveError = null;
    this.stale = false;
    this.resets++;
    this.#weekIndex = keep != null && program.weeks[keep] ? keep : openingWeekIndex(weekTabDates(program, logs, this.today));
  }

  /** Read the logs again after a failed read; the edits stay. */
  async retryLogs() {
    const p = this.program;
    if (!p?.clientId) return;
    const logs = await this.#deps.api.sessionLogs(p.clientId, p.id).catch(() => null);
    if (!logs || this.program?.id !== p.id) return;
    this.logs = logs;
    this.logsMissing = false;
    this.toast = null;
  }

  /** Without the logs a tool that writes several weeks does nothing, and says why. */
  #held(): boolean {
    if (this.logsMissing) this.toast = { text: LOGS_HELD, undo: false };
    return this.logsMissing;
  }

  // —— commit points and Undo ———————————————————————————————————————————
  #snap = () => $state.snapshot(this.program!.weeks) as ProgramWeek[];

  /**
   * Commit what the cells changed since the last commit point: one Undo step, and the structure
   * edits on the shown week go to the later weeks (with the toast). Called on leaving a session
   * card, switching week, the tools, Undo, Done and Save.
   */
  commit() {
    if (!this.program) return;
    const now = this.#doc;
    if (now === this.#committed) return;
    const committed = JSON.parse(this.#committed) as Pick<ProgramDto, "weeks" | "phasing">;
    const wi = this.weekIndex;
    this.history = [...this.history, { doc: this.#committed, week: wi }];
    this.#committed = now;
    const before = committed.weeks[wi] as ProgramWeek | undefined;
    if (!this.later || !before || before.week !== this.program.weeks[wi]?.week) return;
    const ws = this.#snap();
    // A session still empty doesn't go forward yet: it goes, with what's in it, once it is filled.
    const shown = ws[wi];
    const was = withoutEmptySessions(before, undefined, ws.slice(wi + 1));
    const r = forwardEdits(
      ws.map((w, i) => (i === wi ? withoutEmptySessions(w, was) : w)),
      before.week,
      was,
      {
        nowWeek: this.nowWeek,
        sessionHasLogs: this.checks.sessionHasLogs,
        exerciseHasLogs: this.checks.exerciseHasLogs,
        phasing: $state.snapshot(this.program.phasing) ?? null,
        logsMissing: this.logsMissing,
      },
    );
    if (r.weeks) {
      this.history = [...this.history, { doc: now, week: wi, forward: true }];
      this.program.weeks = r.weeks.map((w, i) => (i === wi ? shown : w));
      this.#committed = this.#doc;
    }
    if (r.text) this.toast = { text: r.text, undo: r.weeks != null, forward: true };
  }

  /** Before a tool changes the program: commit the cells, then mark an Undo step. */
  #step() {
    this.commit();
    this.history = [...this.history, { doc: this.#committed, week: this.weekIndex }];
  }
  /**
   * After a tool changed the program: the new state is the commit point. A tool that changed
   * nothing (a session dropped where it was, Auto-place on placed weeks) takes its Undo step back
   * and says `same` instead, when given.
   */
  #stepped(text: string | null = null, undo = true, same: string | null = null) {
    if (this.#doc === this.history.at(-1)?.doc) {
      this.history = this.history.slice(0, -1);
      this.toast = same ? { text: same, undo: false } : null;
      return;
    }
    this.#committed = this.#doc;
    this.toast = text ? { text, undo } : null;
  }

  undo() {
    if (!this.program) return;
    this.commit();
    const last = this.history.at(-1);
    if (!last) return;
    this.history = this.history.slice(0, -1);
    const doc = JSON.parse(last.doc) as Pick<ProgramDto, "weeks" | "phasing">;
    this.program.weeks = doc.weeks;
    this.program.phasing = doc.phasing;
    this.#committed = this.#doc;
    this.#weekIndex = last.week;
    this.openSession = null;
    this.resets++;
    const w = this.program.weeks[last.week]?.week;
    this.toast = last.forward ? { text: `Undone in the later weeks. Week ${w} keeps the edit.`, undo: false } : { text: "Last change undone.", undo: false };
  }

  dismissToast() {
    this.toast = null;
  }

  // —— weeks and modes ————————————————————————————————————————————————————
  selectWeek(wi: number) {
    this.commit();
    this.openSession = null;
    this.#weekIndex = wi;
  }

  setEditing(on: boolean) {
    this.commit();
    this.editing = on && this.editable;
    if (!on) this.openSession = null;
  }

  setLater(on: boolean) {
    this.commit();
    this.later = on;
  }

  /** A/B weeks on, or off: when A and B differ the trainer picks which routine every week takes. */
  async setRotation(on: boolean) {
    if (!this.program) return;
    this.commit();
    if (this.#held()) return;
    const before = this.#snap();
    if (on || !alternatingWeeksDiffer(before)) {
      this.#step();
      this.program.weeks = setAlternating(before, on);
      this.#stepped();
      return;
    }
    const a = await this.#deps.ask(ROTATION_OFF_ASK);
    const r = this.program ? rotationOff(before, a, this.checks.hasLogs, (w) => isDeloadWeek(this.program, this.deloadUndo, w)) : null;
    if (!this.program || !r) return;
    this.#step();
    this.program.weeks = r.weeks;
    this.#stepped(r.text);
  }

  copyTo(targets: number[]) {
    if (!this.program || !this.currentWeek) return;
    this.commit();
    if (this.#held()) return;
    const r = copyWeekOnto(this.#snap(), this.currentWeek.week, targets, this.checks.hasLogs);
    if (!r.weeks) {
      this.toast = { text: r.text, undo: false };
      return;
    }
    this.#step();
    this.program.weeks = r.weeks;
    this.#stepped(r.text);
  }

  /** Deload the shown week by the member's rule, or put it back while it is still the deloaded week. */
  toggleDeload() {
    if (!this.program || !this.currentWeek) return;
    this.#step();
    const undo = new Map(this.deloadUndo);
    const wasDeloaded = this.weekDeloaded;
    const next = deloadToggle(undo, this.#snap(), this.weekIndex, $state.snapshot(this.deload) as DeloadSettings);
    if (next) this.program.weeks[this.weekIndex] = next;
    this.deloadUndo = undo;
    const n = this.currentWeek.week;
    const rule = deloadRulesText(this.deload);
    this.#stepped(wasDeloaded ? `Week ${n} is back as it was before the deload.` : `Week ${n} is a deload week: ${rule.charAt(0).toLowerCase()}${rule.slice(1)}.`, !wasDeloaded);
  }

  /** Move a session to a day and place; with "and later" the later unfinished weeks follow. */
  place(sid: string, weekday: number | null, index: number) {
    if (!this.program || !this.currentWeek) return;
    const from = this.currentWeek.week;
    const moved = this.currentWeek.sessions.find((s) => s.id === sid);
    const dayChanged = (moved?.weekday ?? null) !== weekday;
    this.#step();
    const ws = this.#snap();
    const forward = this.later && !this.logsMissing;
    this.program.weeks = placeInWeeks(ws, this.weekIndex, sid, weekday, index, forward, this.nowWeek);
    const later = forward ? forwardWeeks(ws, from, this.nowWeek) : [];
    const where = weekday ? WEEKDAY_NAMES[weekday] : "any day";
    this.#stepped(moved && dayChanged && later.length ? `Moved ${moved.name} to ${where}, also in ${weekSpan(later)}` : null);
  }

  autoPlace() {
    if (!this.program || this.#held()) return;
    this.#step();
    this.program.weeks = autoPlaceWeeks(this.#snap(), { trainingDays: this.trainingDays, cardioDays: this.cardioDays, longRunDay: this.longRunDay }, this.patternOf);
    this.#stepped("Sessions placed on the member's days, every week.", true, "Every week's sessions are already on the member's days.");
  }

  /** Add a week at the end, a copy of the last week that isn't a deload, and show it. */
  addWeek() {
    if (!this.program) return;
    const r = addProgramWeek({ weeks: this.#snap(), phasing: ($state.snapshot(this.program.phasing) as ProgramDto["phasing"]) ?? null }, (w) =>
      isDeloadWeek(this.program, this.deloadUndo, w),
    );
    if (!r) {
      this.toast = { text: `A program holds at most ${MAX_PROGRAM_WEEKS} weeks.`, undo: false };
      return;
    }
    this.#step();
    this.program.weeks = r.weeks;
    this.program.phasing = r.phasing;
    this.#weekIndex = r.weeks.length - 1;
    this.openSession = null;
    this.resets++;
    this.#stepped(`Week ${r.weeks.length} added: a copy of week ${r.from}.`);
  }

  /** Why week `week` can't be removed (logged, or the only week), or null. */
  removeWeekWhy(week: number): string | null {
    if (this.logsMissing) return "The program's logs didn't load, so no week can be removed yet.";
    return this.program ? removeWeekRefusal(this.#snap(), week, this.checks.hasLogs) : "No program.";
  }

  /** Remove week `week`; the weeks after it move up. */
  removeWeek(week: number) {
    if (!this.program) return;
    const why = this.removeWeekWhy(week);
    if (why) {
      this.toast = { text: why, undo: false };
      return;
    }
    this.#step();
    const r = removeProgramWeek({ weeks: this.#snap(), phasing: ($state.snapshot(this.program.phasing) as ProgramDto["phasing"]) ?? null }, week);
    this.program.weeks = r.weeks;
    this.program.phasing = r.phasing;
    this.#weekIndex = Math.min(this.#weekIndex, r.weeks.length - 1);
    this.openSession = null;
    this.resets++;
    this.#stepped(`Week ${week} removed. The weeks after it moved up.`);
  }

  /** The block plan's Apply rewrote the weeks. */
  applyPlan(weeks: ProgramWeek[]) {
    if (!this.program || this.#held()) return;
    this.#step();
    this.program.weeks = weeks;
    this.#stepped();
  }

  // —— sessions and exercises (structure: committed at once, so it goes forward) ——————
  addSession(kind: SessionKind): string | null {
    if (!this.program || !this.currentWeek) return null;
    this.commit();
    const next = addSession($state.snapshot(this.currentWeek) as ProgramWeek, kind, null);
    this.program.weeks[this.weekIndex] = next;
    const added = next.sessions.at(-1)!;
    this.openSession = added.id;
    // An empty session doesn't go forward (see `commit`): it reaches the later weeks once it holds an exercise.
    return added.id;
  }

  removeSession(sid: string) {
    if (!this.program || !this.currentWeek) return;
    this.commit();
    this.program.weeks[this.weekIndex] = removeSession($state.snapshot(this.currentWeek) as ProgramWeek, sid);
    if (this.openSession === sid) this.openSession = null;
    this.commit();
  }

  /** Replace a session's exercises in the shown week (remove, reorder, superset, prep ↔ main); groups are
   *  tidied on every edit. Committed at once, so a removal or a block move reaches the later weeks. */
  setExercises(sid: string, list: ProgramSessionDto["exercises"]) {
    const w = this.currentWeek;
    const si = w?.sessions.findIndex((s) => s.id === sid) ?? -1;
    if (!w || si < 0) return;
    w.sessions[si] = { ...w.sessions[si], exercises: normalizeGroups(list).map((e, i) => ({ ...e, order: i })) };
    this.commit();
  }

  /** Add a picked exercise at the end of a block, with one set to start from. */
  addExercise(sid: string, block: SessionBlock, ex: Pick<ExerciseDto, "id" | "name">) {
    const w = this.currentWeek;
    const si = w?.sessions.findIndex((s) => s.id === sid) ?? -1;
    if (!w || si < 0) return;
    const sess = addExercise(w.sessions[si], ex.id, ex.name);
    const last = sess.exercises.length - 1;
    const added = { ...addSet(sess.exercises[last]), ...(block === "prep" ? { block } : {}) };
    w.sessions[si] = { ...sess, exercises: orderByBlock(sess.exercises.map((x, i) => (i === last ? added : x))) };
  }

  labelAllWeeks(key: string, t: SessionTypeDto) {
    if (this.program && this.currentWeek) labelAllWeeks(this.logsMissing ? [this.currentWeek] : this.program.weeks, key, this.currentWeek.rotation, t);
  }

  patternOf = (exerciseId: string) => this.catalog.find((e) => e.id === exerciseId)?.movementPatterns?.[0] ?? null;

  async addToLibrary(input: ExerciseInput) {
    const created = await this.#deps.api.createExercise(input);
    this.catalog.push(created);
    return created;
  }

  async addType(input: SessionTypeInput) {
    const created = await this.#deps.api.createSessionType(input);
    this.types.push(created);
    return created;
  }

  async saveCardioTemplate(input: CardioTemplateInput): Promise<CardioTemplateDto> {
    const saved = await this.#deps.api.createCardioTemplate(input);
    if (this.cardioTemplates) this.cardioTemplates = { ...this.cardioTemplates, templates: [...this.cardioTemplates.templates, saved] };
    return saved;
  }

  // —— save, discard, reload ——————————————————————————————————————————————
  async save(): Promise<boolean> {
    // The note on where the last edit went (and which weeks kept theirs) stays in the saved toast: the
    // commit that made it often runs as Save is pressed (leaving the session card), or in Save itself.
    this.commit();
    const forwarded = this.toast?.forward ? this.toast.text : null;
    if (!this.program || !this.validation.ok || this.saving) return false;
    this.saving = true;
    this.saveError = null;
    try {
      const sent = this.#doc;
      const r = await saveProgramDoc(this.#deps.api, $state.snapshot(this.program) as ProgramDto);
      if (!r.ok) {
        this.saveError = r.error;
        this.stale = r.stale;
        return false;
      }
      // Edits made while the save was on its way stay, as unsaved edits on top of the new version.
      const p = this.program;
      const since = p && this.#doc !== sent ? { weeks: this.#snap(), phasing: $state.snapshot(p.phasing) ?? null } : null;
      this.program = since ? { ...r.program, ...since } : r.program;
      this.baseline = snapshot(r.program);
      this.#committed = this.baseline;
      this.history = [];
      this.savedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const who = this.clientName?.split(/\s+/)[0] ?? "The member";
      const portal = r.program.status === "active" ? `${who} sees it in the portal now` : null;
      this.toast = { text: [`Saved v${r.program.version}`, forwarded, portal].filter(Boolean).join(" · "), undo: false };
      this.#deps.onchange?.(r.program);
      return true;
    } finally {
      this.saving = false;
    }
  }

  discard() {
    if (!this.program || !this.baseline) return;
    const saved = JSON.parse(this.baseline) as Pick<ProgramDto, "weeks" | "phasing">;
    this.program.weeks = saved.weeks;
    this.program.phasing = saved.phasing;
    this.#committed = this.#doc;
    this.history = [];
    this.openSession = null;
    this.editorIssue = null;
    this.saveError = null;
    this.toast = { text: "Discarded every unsaved edit.", undo: false };
    this.resets++;
  }

  /** After a 409: drop the edits for the latest saved version, on the week the trainer was on. */
  async reloadLatest() {
    const p = this.program;
    if (!p) return;
    const [program, logs] = await Promise.all([this.#deps.api.program(p.id), p.clientId ? this.#deps.api.sessionLogs(p.clientId, p.id).catch(() => (this.logsMissing ? null : this.logs)) : this.logs]);
    this.#open(program, logs, this.weekIndex);
  }

  // —— direction ————————————————————————————————————————————————————————
  /** Save the direction on its own (no new version): the program's weeks and unsaved edits stay as they are. */
  async saveDirection(): Promise<boolean> {
    const p = this.program;
    if (!p || this.directionSaving) return false;
    this.directionSaving = true;
    this.directionError = null;
    try {
      const saved = await saveDirection(this.#deps.api, p.id, this.direction);
      if (this.program?.id !== saved.id) return false;
      this.program.direction = saved.direction ?? null;
      this.direction = saved.direction ?? "";
      this.directionSaved = true;
      this.#deps.onchange?.(saved);
      return true;
    } catch (e) {
      this.directionError = (e as Error).message || "Couldn't save the direction";
      return false;
    } finally {
      this.directionSaving = false;
    }
  }

  // —— training goal ——————————————————————————————————————————————————————
  /** A goal typed in the picker: the trainer's own from now on. */
  async addGoal(name: string): Promise<TrainingGoalDto> {
    const created = await this.#deps.api.createTrainingGoal(name);
    this.goals = [...(this.goals ?? []), created];
    return created;
  }

  /** Save the goal on its own (no new version), as the direction is: unsaved edits stay. A refused save puts the old goal back. */
  async saveGoal(goalId: string | null): Promise<boolean> {
    const p = this.program;
    if (!p || this.goalSaving) return false;
    const show = (g: Pick<ProgramDto, "goalId" | "goalName">) => {
      if (this.program?.id === p.id) Object.assign(this.program, { goalId: g.goalId, goalName: g.goalName });
    };
    const before = { goalId: p.goalId, goalName: p.goalName };
    this.goalSaving = true;
    this.goalError = null;
    show({ goalId, goalName: this.goals?.find((g) => g.id === goalId)?.name ?? null });
    try {
      const saved = await this.#deps.api.saveProgramGoal(p.id, goalId);
      show(saved);
      this.#deps.onchange?.(saved);
      return true;
    } catch (e) {
      show(before);
      this.goalError = (e as Error).message || "Couldn't save the goal. Try again.";
      return false;
    } finally {
      this.goalSaving = false;
    }
  }

  /** The member's deload rule changed (the rule editor beside Deload this week): the next deload uses it. */
  setClient(client: ClientDto) {
    this.client = client;
    this.deload = clientDeload(client);
  }

  // —— the example library ————————————————————————————————————————————————
  /** "Mark as an example": the saved program goes in the library, matched on goal and level. */
  async markExample(mark: ExampleMark): Promise<boolean> {
    const p = this.program;
    if (!p || !mark.goal.trim() || this.markingExample) return false;
    this.markingExample = true;
    this.exampleError = null;
    try {
      this.example = await markExample(this.#deps.api, p.id, mark);
      return true;
    } catch (e) {
      this.exampleError = (e as Error).message || "Couldn't add it to the example library";
      return false;
    } finally {
      this.markingExample = false;
    }
  }

  /** Edit an example's goal, level and note (the library card's Edit). */
  async updateExample(mark: ExampleMark): Promise<boolean> {
    const ex = this.example;
    if (!ex || !mark.goal.trim() || this.markingExample) return false;
    this.markingExample = true;
    this.exampleError = null;
    try {
      this.example = await this.#deps.api.updateExample(ex.id, { goal: mark.goal.trim(), level: mark.level, note: mark.note.trim() || null });
      return true;
    } catch (e) {
      this.exampleError = (e as Error).message || "Couldn't save the example";
      return false;
    } finally {
      this.markingExample = false;
    }
  }

  /**
   * Why Delete is off, or null when the program can go: as on the program page, a live program,
   * one with logs or one in the example library stays (the API refuses them).
   */
  readonly deleteWhy = $derived.by(() => {
    if (!this.program) return "No program.";
    if (this.program.status === "active") return "A live program can't be deleted. Activate another one first.";
    if (this.logsMissing) return "Its logs didn't load, so it can't be deleted yet.";
    if (this.logs.length > 0) return "It has logged sessions, so it stays.";
    if (this.example) return "Remove it from your examples first.";
    return null;
  });
  deleting = $state(false);
  deleteError = $state<string | null>(null);
  /** Delete the program; true when it's gone. Unsaved edits go with it. */
  async deleteProgram(): Promise<boolean> {
    const p = this.program;
    if (!p || this.deleteWhy || this.deleting) return false;
    this.deleting = true;
    this.deleteError = null;
    try {
      await this.#deps.api.deleteProgram(p.id);
      this.discard();
      return true;
    } catch (e) {
      this.deleteError = (e as Error).message || "Could not delete this program";
      return false;
    } finally {
      this.deleting = false;
    }
  }

  async removeExample() {
    const ex = this.example;
    if (!ex) return;
    this.exampleError = null;
    try {
      await this.#deps.api.deleteExample(ex.id);
      this.example = null;
    } catch (e) {
      this.exampleError = (e as Error).message || "Couldn't remove it from the example library";
    }
  }

  // —— dates ————————————————————————————————————————————————————————————
  /** "Week 1 starts on": the new start of a live program, or the start that activates an approved one. Edits stay. */
  async setStart(mode: "activate" | "change", startsOn: string) {
    const p = this.program;
    if (!p) return;
    this.commit();
    this.activating = mode === "activate";
    try {
      const next = mode === "activate" ? await this.#deps.api.setProgramStatus(p.id, "active", startsOn) : await this.#deps.api.setProgramStartsOn(p.id, startsOn);
      const mine = this.program!;
      // The weeks shown are still the ones opened, so is their version: a save made elsewhere since must conflict.
      this.program = { ...next, weeks: mine.weeks, phasing: mine.phasing, version: mine.version };
      this.replacing = null;
      this.#weekIndex = openingWeekIndex(weekTabDates(next, this.logs, this.today));
      this.#deps.onchange?.(next);
    } finally {
      this.activating = false;
    }
  }
}
