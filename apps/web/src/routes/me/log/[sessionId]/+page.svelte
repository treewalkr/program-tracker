<script lang="ts">
  import { tick } from "svelte";
  import { page } from "$app/state";
  import { beforeNavigate, invalidateAll } from "$app/navigation";
  import { refusalKey } from "$lib/portal/permissions";
  import { addDays, groupKind, isPainFlag, localDateOf, modalityMetric, movementPrep, type PortalSession, type PortalWeek } from "@pt/shared";
  import { portalApi, PortalDuplicateError, type PortalLogInput, type PortalSavedLog } from "$lib/api/portal";
  import { blocksOf, LOG_KG_MAX, repsMax, roundBreaks, roundOrder, setSkipReason, skipExercise, unskipExercise, withExtraSet, withoutExtra, MAX_SETS, SKIP_REASONS, type RoundBreak, type SkipReason } from "$lib/logSheet";
  import { EMPTY_READINESS, FLAG_NOTE_MAX, setFlagNote, toggleFlag, type ExerciseFlags, type ReadinessForm } from "$lib/logFlags";
  import LogStepper from "$lib/components/LogStepper.svelte";
  import LoadCell, { type LoadCellText } from "$lib/components/LoadCell.svelte";
  import ReadinessStrip, { type ReadinessText } from "$lib/components/log/ReadinessStrip.svelte";
  import CardioLogForm, { type CardioForm, type CardioFormText } from "$lib/components/log/CardioLogForm.svelte";
  import PrepChecklist from "$lib/components/log/PrepChecklist.svelte";
  import { cardioLogOf, type CardioFormError } from "$lib/cardioForm";
  import type { MessageKey } from "$lib/portal/messages";
  import { fmtDay, fmtShortDate, i18n, inLang, latinLang, t, weekdayName } from "$lib/portal/i18n.svelte";
  import { dayGroups, doneCount, focusSession } from "$lib/portal/week";
  import { modalityName, modalityStored } from "$lib/portal/modality";
  import { lastSetText, setParts, setTarget } from "$lib/portal/rx";
  import {
    buildPortalLog,
    cardioFormOf,
    cachedLastWeekSession,
    cachedSession,
    cellIssues,
    dateOnNewDay,
    extraRow,
    openedForm,
    openSwappedSlot,
    parsePortalDraft,
    pickedDate,
    draftWrite,
    portalDraftJson,
    portalDraftKey,
    portalWeekCacheJson,
    readPortalDraft,
    PORTAL_WEEK_CACHE_KEY,
    PORTAL_WEEK_DTO_CACHE_KEY,
    sameForm,
    saveSummary,
    setLoad,
    swappedOut,
    touchedExercises,
    type CellIssue,
    type PortalLogForm,
    type PortalRow,
  } from "$lib/portal/logForm";
  import PortalBar from "$lib/portal/PortalBar.svelte";
  import CoachLogSummary from "$lib/portal/CoachLogSummary.svelte";
  import RestTimer, { restActive } from "$lib/portal/RestTimer.svelte";
  import { restOf } from "$lib/portal/restTimer";
  import { PortalTimeoutError, SAVE_TIMEOUT_MS, withTimeout } from "$lib/portal/timeout";
  import { saveRefusal } from "$lib/portal/saveRefusal";
  import { duplicateAction, mayHaveLanded, replacingLog } from "$lib/portal/saveRetry";
  import Button from "$lib/ui/Button.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import BackButton from "$lib/ui/BackButton.svelte";
  import Note from "$lib/ui/Note.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import InputNote from "$lib/ui/InputNote.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";
  import { showLoad, showWeight, units, weightCells, weightStepIn } from "$lib/units.svelte";

  let { data } = $props();
  /** Weight cells in the member's unit (kg passes straight through). */
  const kgCells = weightCells();
  const wUnit = $derived(units.weight === "lb" ? t("log.lb") : t("log.kg"));
  const me = $derived(data.portal.kind === "signedIn" ? data.portal.me : null);

  const sessionId = $derived(page.params.sessionId ?? "");
  /** The phone's day: read again when a session loads and when the page is looked at again. */
  let today = $state(localDateOf(Date.now()));

  let week = $state<PortalWeek | null>(null);
  /** The session is one of last week's still-unlogged ones (the grace window), not this week's. */
  let lastWeek = $state(false);
  let session = $state<PortalSession | null>(null);
  /** Where this session's draft is kept: the member's own key. */
  const draftKey = $derived(me && session ? portalDraftKey(me.client.id, session.id) : null);
  let loadState = $state<"loading" | "ready" | "missing" | "failed">("loading");

  let rows = $state<PortalRow[]>([]);
  let cardio = $state<CardioForm>(cardioFormOf(null));
  let readiness = $state<ReadinessForm>({ ...EMPTY_READINESS });
  let notes = $state("");
  let flags = $state<ExerciseFlags>({});
  /** Movement-prep items ticked: a checklist, never sets. */
  let prepDone = $state<string[]>([]);
  /** The first change to the form (ISO): Save minus this is how long the session took. */
  let startedAt = $state<string | null>(null);
  /** A skipped exercise's rows as they were, so Undo skip brings back what was typed. */
  let beforeSkip = $state<Record<string, PortalRow[]>>({});
  let date = $state(localDateOf(Date.now()));
  let current = $state(0);
  let restored = $state(false);
  /** The coach changed the session since the draft: what still matched was kept. */
  let merged = $state(false);
  /**
   * This page may remove the stored draft: it restored one, or wrote one this visit.
   * A draft it couldn't use is never deleted behind the member's back.
   */
  let ownsDraft = false;
  /** Another tab changed this session's draft: this one stops writing until reloaded. */
  let otherTab = $state(false);
  /** The draft as this tab last wrote it, or found it on opening the session: the compare in compare-and-set. */
  let lastDraft: string | null = null;
  /** The last save attempt may have reached the server (a timeout, a 5xx): a 409 on the member's own log is resent as a replace. */
  let lastSaveLost = false;
  /** Opened from this phone's copy of the week: the connection dropped. */
  let offline = $state(false);
  /** RPE is optional: hidden until asked for, so kg and reps share one row on a phone. */
  let showRpe = $state(false);
  let feelOpen = $state(false);
  /** "Skip or pain?" opened on this card. Paging closes it, unless the card has a skip or pain to show. */
  let issuesOpen = $state(false);

  /** Set after a save was refused for a cell: from then on the cells still to fix are ringed live. */
  let cellsChecked = $state(false);
  let saving = $state(false);
  let error = $state<string | null>(null);
  /** The save was refused because the coach changed the session or program: the error line reloads it. */
  let behind = $state(false);
  let saved = $state<{ log: PortalSavedLog; sets: number; replaced: boolean; skipped: boolean; pain: boolean; prep?: { done: number; total: number } | null } | null>(null);
  let undoing = $state(false);
  let undone = $state(false);
  /** The page's polite status line: "Saved", "Removed". */
  let announce = $state("");

  const cardioSession = $derived(session?.kind === "cardio");
  const byCoach = $derived(session?.log?.loggedBy === "trainer");
  const byYou = $derived(session?.log?.loggedBy === "client");
  const blocks = $derived(blocksOf(rows));
  const block = $derived(blocks[Math.min(current, blocks.length - 1)] ?? null);
  /** The form as the page opened it — nothing touched yet, so nothing worth a draft. */
  /** The form as the page opened it — the client's own saved log, else the plan. */
  const freshForm = (s: PortalSession): PortalLogForm => openedForm(s, week, today);
  const pristine = $derived(session ? freshForm(session).rows : []);
  const touched = $derived(touchedExercises(pristine, rows));
  const issues = $derived(cellsChecked && session && !cardioSession ? cellIssues(session, rows) : []);
  /** A set's cell errors by field, as the cells show them. */
  const cellErrors = (r: PortalRow) => Object.fromEntries(issues.filter((i) => i.key === r.key).map((i) => [i.field, cellErrorText(i, !!r.extra)])) as Partial<Record<CellIssue["field"], string>>;
  const cellErrorText = (i: CellIssue, extra: boolean) =>
    i.kind === "whole"
      ? t("log.wholeOnly")
      : i.kind === "range"
        ? i.field === "weight"
          ? t("log.kgRange", { max: Math.floor(showWeight(LOG_KG_MAX)).toLocaleString("en-US"), unit: wUnit })
          : t(i.field === "rpe" ? "log.rpeRange" : i.timed ? "log.secondsRange" : "log.repsRange")
        : i.field === "weight" ? t("log.kgCell") : i.timed ? t(extra ? "log.secondsCellExtra" : "log.secondsCell") : t(extra ? "log.repsCellExtra" : "log.repsCell");
  /** The save bar's line: what the first set to fix is missing, and how many are missing the same. */
  const issueLine = $derived.by(() => {
    const first = issues[0];
    if (!first) return "";
    if (first.kind !== "missing") {
      const r = rows.find((x) => x.key === first.key);
      return r ? t("log.fixCell", { name: r.name, n: r.setNumber, problem: cellErrorText(first, !!r.extra) }) : "";
    }
    const n = issues.filter((i) => i.kind === "missing" && i.field === first.field && i.timed === first.timed).length;
    if (first.field === "weight") return n === 1 ? t("log.needKgOne") : t("log.needKg", { n });
    if (first.timed) return n === 1 ? t("log.needSecondsOne") : t("log.needSeconds", { n });
    return n === 1 ? t("log.needRepsOne") : t("log.needReps", { n });
  });
  const exerciseOf = (peId: string) => session?.exercises.find((e) => e.id === peId) ?? null;
  /** The exercise as this form logs it: a saved log's own, when the coach has swapped the slot since. */
  const loggedRow = (peId: string) => rows.find((r) => r.programExerciseId === peId);
  const nameOf = (peId: string) => loggedRow(peId)?.name ?? exerciseOf(peId)?.exerciseName ?? "";
  const swappedAt = (peId: string) => {
    const r = loggedRow(peId);
    return !!r && swappedOut(r);
  };
  /**
   * The card's sets as they're done on the floor. A superset or circuit runs round by
   * round under a "Set N" header (extras last, under their own); a single exercise as built.
   * Display order only: the rows, drafts and the save keep their build order.
   */
  const rounds = $derived.by(() => {
    if (!block) return [];
    const shown = (block.group ? roundOrder(block.rows) : block.rows).filter((r) => !r.exerciseSkip);
    if (!block.group) return [{ key: "all", brk: null as RoundBreak | null, rows: shown }];
    const breaks = roundBreaks(shown);
    const out: { key: string; brk: RoundBreak | null; rows: PortalRow[] }[] = [];
    for (const r of shown) {
      const brk = breaks.get(r.key);
      if (brk || out.length === 0) out.push({ key: brk ? (brk.kind === "extra" ? "extra" : `round-${brk.n}`) : "all", brk: brk ?? null, rows: [] });
      out[out.length - 1].rows.push(r);
    }
    return out;
  });
  /** "Circuit · 3 rounds" over a group card's title. */
  const groupKicker = $derived.by(() => {
    if (!block?.group) return "";
    const n = Math.max(1, ...block.rows.filter((r) => !r.extra).map((r) => r.setNumber));
    const kind = groupKind(block.memberIds.length) === "Circuit" ? t("log.circuit") : t("log.superset");
    return `${kind} · ${n === 1 ? t("log.roundsOne") : t("log.rounds", { n })}`;
  });
  /** Every exercise on a card, as the Next button names it: "SkiErg + Wall Ball". */
  const blockName = (b: { memberIds: string[] }) => b.memberIds.map((id) => nameOf(id)).join(" + ");
  /** Movement prep: a checklist above the main sets, never counted. */
  const prepItems = $derived(
    session && !cardioSession
      ? movementPrep(session.exercises).map((e) => ({ id: e.id, name: e.exerciseName, rx: setParts(e.prescribedSets, t)[0], lang: latinLang(e.exerciseName) }))
      : [],
  );
  /** "Save · 12 sets · prep 3/4" on a session with prep, "Save as not done" once every exercise is skipped; the plain label otherwise. */
  const summary = $derived(session ? saveSummary(session, { rows, prepDone }) : null);
  const saveLabel = $derived(
    summary?.skipped
      ? t("log.saveSkipped")
      : summary?.prep
        ? summary.sets === 0
          ? t("log.needMain")
          : t("log.saveWithPrep", { n: summary.sets, done: summary.prep.done, total: summary.prep.total })
        : t("log.save"),
  );
  /** The rest this exercise prescribes (a superset: its first member's), for the timer. */
  const blockRest = $derived(block ? restOf(block.memberIds.flatMap((id) => exerciseOf(id)?.prescribedSets ?? [])) : null);
  // never before the week (the server refuses it), never in the future
  const minDate = $derived(week ? week.startDate : today);
  const maxDate = $derived(week && week.endDate < today ? week.endDate : today);

  function fresh(s: PortalSession) {
    const f = freshForm(s);
    rows = f.rows;
    cardio = f.cardio;
    readiness = f.readiness;
    notes = f.notes;
    flags = f.flags;
    prepDone = f.prepDone ?? [];
    startedAt = null;
    beforeSkip = {};
    date = f.date;
    current = 0;
    cellsChecked = false;
  }

  async function load(id: string) {
    loadState = "loading";
    today = localDateOf(Date.now());
    // the recap links straight to the next session: same page, fresh state
    saved = null;
    undone = false;
    announce = "";
    error = null;
    behind = false;
    restored = false;
    merged = false;
    otherTab = false;
    ownsDraft = false;
    lastDraft = null;
    lastSaveLost = false;
    showRpe = false;
    feelOpen = false;
    let w: PortalWeek | null;
    let last = false;
    try {
      const dto = await portalApi.week();
      w = dto.weeks.find((x) => x.loggable) ?? null;
      offline = false;
      // kept on this phone, so a dropped connection mid-workout can still open the session
      try {
        if (w && me) localStorage.setItem(PORTAL_WEEK_CACHE_KEY, portalWeekCacheJson(w, me.client.id));
      } catch {
        // storage full or private mode: no offline copy, nothing else changes
      }
      // not in this week: last week's open sessions are loggable too (the home page's "Last week" list)
      if (!w?.sessions.some((x) => x.id === id) && dto.lastWeek?.sessions.some((x) => x.id === id)) {
        w = dto.lastWeek;
        last = true;
      }
    } catch {
      const cached = me ? cachedSession(readStored(PORTAL_WEEK_CACHE_KEY), id, today, me.client.id) : null;
      // the home page's copy also holds last week's open sessions
      const cachedLast = !cached && me ? cachedLastWeekSession(readStored(PORTAL_WEEK_DTO_CACHE_KEY), id, today, me.client.id) : null;
      const found = cached ?? cachedLast;
      if (!found) {
        loadState = "failed";
        return;
      }
      w = found.week;
      last = !cached;
      offline = true;
    }
    lastWeek = last;
    const s = w?.sessions.find((x) => x.id === id) ?? null;
    week = w;
    session = s;
    if (!s) {
      loadState = "missing";
      return;
    }
    fresh(s);
    const raw = storedDraft(id);
    lastDraft = raw;
    const draft = parsePortalDraft(raw, rows, cardioFormOf(s.cardio));
    if (draft && !sameForm(draft, freshForm(s))) {
      rows = draft.rows;
      cardio = draft.cardio;
      readiness = draft.readiness;
      notes = draft.notes;
      flags = draft.flags;
      prepDone = draft.prepDone ?? [];
      startedAt = draft.startedAt ?? null;
      date = draft.date >= minDate && draft.date <= maxDate ? draft.date : freshForm(s).date;
      restored = true;
      merged = draft.merged;
      ownsDraft = true;
    }
    // a restored draft or a saved log may already carry a skip or pain: never hide it
    issuesOpen = flaggedAt(0);
    loadState = "ready";
    void clearSaveBar();
  }

  /**
   * A short phone can't fit the page's head, the coach's note and a whole first set above the Save bar: on the first
   * screen and on paging to a card, nudge the page down the few pixels that bring Set 1 clear of the bar, so it is there
   * to see and tap. Never up, never on a page the member has already scrolled.
   */
  async function clearSaveBar(paged = false) {
    await tick();
    if ((!paged && window.scrollY > 0) || !window.matchMedia("(max-width: 699px)").matches) return;
    const set = document.querySelector(".ex .set");
    const bar = document.querySelector(".savebar");
    if (!set || !bar) return;
    const over = set.getBoundingClientRect().bottom - bar.getBoundingClientRect().top;
    if (over > 0) window.scrollBy({ top: over + 8, behavior: "instant" });
  }

  /** This member's stored draft for the session (an older build's moves to their key). */
  function storedDraft(id: string): string | null {
    if (!me) return null;
    try {
      return readPortalDraft(localStorage, me.client.id, id);
    } catch {
      return null;
    }
  }

  function readStored(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  $effect(() => {
    void load(sessionId);
  });

  // Autosave the half-filled form on this phone; a save or "start over" clears it.
  /** The draft as it should be stored now: the form's JSON, or null when nothing was touched. */
  const draftNow = $derived.by(() => {
    if (loadState !== "ready" || !session || saved || byCoach) return undefined;
    const form = { rows, cardio, readiness, notes, date, flags, startedAt, prepDone };
    // untouched prefill is not a draft: write nothing until the first real edit
    return sameForm(form, freshForm(session)) ? null : portalDraftJson(form);
  });

  /**
   * Write (or clear) the stored draft now, compare-and-set: nothing when the form hasn't changed
   * since this tab last wrote it, and never over a draft another tab changed since (a frozen
   * background tab never missed a storage event's worth of entries). Never clears one this page
   * didn't restore or write.
   */
  function writeDraft(json: string | null | undefined) {
    if (json === undefined || !draftKey || otherTab) return;
    try {
      const step = draftWrite(json, localStorage.getItem(draftKey), lastDraft);
      if (step === "skip") return;
      if (step === "conflict") {
        otherTab = true;
        return;
      }
      if (json) {
        localStorage.setItem(draftKey, json);
        ownsDraft = true;
        lastDraft = json;
      } else if (ownsDraft) {
        localStorage.removeItem(draftKey);
        lastDraft = null;
      }
    } catch {
      // storage full or private mode: the form still works, it just won't survive a reload
    }
  }

  $effect(() => {
    const json = draftNow;
    if (json && !startedAt) startedAt = new Date().toISOString();
    const timer = setTimeout(() => writeDraft(json), 400);
    return () => clearTimeout(timer);
  });

  // The last edit before leaving, locking the phone or a 401 redirect is written at once, not 400 ms later.
  const flushDraft = () => writeDraft(draftNow);
  beforeNavigate(flushDraft);

  /** Back on a page left open: the last edit is written on leaving; on return, the day may have turned. */
  function onVisibility() {
    if (document.visibilityState === "hidden") return flushDraft();
    const now = localDateOf(Date.now());
    if (now === today) return;
    if (loadState === "ready" && session && !saved && !byCoach) {
      date = dateOnNewDay(session, week, { rows, cardio, readiness, notes, date, flags, startedAt, prepDone }, today, now);
    }
    today = now;
  }

  /** Another tab wrote or cleared this session's draft: stop overwriting it, offer a reload. */
  function onStorage(e: StorageEvent) {
    if (!draftKey || e.key !== draftKey || e.storageArea !== localStorage) return;
    otherTab = true;
  }

  function startOver() {
    if (!session) return;
    try {
      if (draftKey) localStorage.removeItem(draftKey);
      lastDraft = null;
    } catch {
      // private mode: nothing was kept
    }
    fresh(session);
    restored = false;
    merged = false;
    issuesOpen = flaggedAt(0);
  }

  function addSet(peId: string) {
    const last = [...rows].reverse().find((r) => r.programExerciseId === peId);
    if (!last) return;
    rows = withExtraSet(rows, peId, (n) => extraRow(last, n));
  }

  function toggleSkip(peId: string) {
    if (rows.some((r) => r.programExerciseId === peId && r.exerciseSkip)) {
      rows = openSwappedSlot(session!, unskipExercise(rows, peId, beforeSkip[peId]), peId, flags);
      const { [peId]: _gone, ...rest } = beforeSkip;
      beforeSkip = rest;
    } else {
      beforeSkip = { ...beforeSkip, [peId]: rows.filter((r) => r.programExerciseId === peId) };
      rows = skipExercise(rows, peId);
    }
  }
  const skipReasonOf = (peId: string) => rows.find((r) => r.programExerciseId === peId)?.exerciseSkip ?? null;
  const hurtOn = (peId: string) => flags[peId]?.kind === "pain";
  /** This card's skips and pain, as the tags under its title name them. */
  const cardIssues = $derived(
    !block
      ? []
      : block.memberIds.flatMap((peId) => [
          ...(skipReasonOf(peId) ? [{ peId, kind: "skip" as const }] : []),
          ...(hurtOn(peId) ? [{ peId, kind: "pain" as const }] : []),
        ]),
  );
  /** The card's exercises that can take another set: not skipped, under the cap. */
  const addable = $derived(!block ? [] : block.memberIds.filter((peId) => !skipReasonOf(peId) && rows.filter((r) => r.programExerciseId === peId).length < MAX_SETS));
  const flaggedAt = (i: number) => (blocks[i]?.memberIds ?? []).some((peId) => skipReasonOf(peId) || hurtOn(peId));
  /** Page to a card: its "Skip or pain?" panel starts closed unless something on it is flagged. */
  function goTo(i: number) {
    current = i;
    issuesOpen = flaggedAt(i);
    void clearSaveBar(true);
  }
  /** The bottom "Next exercise": the reader (and the eye) start again at the new exercise's name. */
  async function nextExercise() {
    goTo(current + 1);
    await tick();
    const title = document.getElementById("ex-title");
    title?.scrollIntoView({ block: "start" });
    title?.focus({ preventScroll: true });
  }
  /** A tag opens the panel at its exercise's row. */
  async function openIssue(peId: string) {
    issuesOpen = true;
    await tick();
    const row = document.getElementById(`issue-${peId}`);
    if (!row) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
    row.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }
  const toggleMissed = (key: string) => (rows = rows.map((r) => (r.key === key ? { ...r, skipped: !r.skipped } : r)));

  const CELL_ID: Record<CellIssue["field"], string> = { weight: "kg", reps: "reps", rpe: "rpe" };
  /** Page to the first cell that stops the save, scroll it into view, ring it, and put the cursor there. */
  async function jumpToIssue() {
    const first = issues[0];
    if (!first) return;
    // the RPE cells may be folded away
    if (first.field === "rpe") showRpe = true;
    const at = blocks.findIndex((b) => b.memberIds.includes(first.programExerciseId));
    if (at >= 0 && at !== current) goTo(at);
    await tick();
    const el = document.getElementById(`${CELL_ID[first.field]}-${first.key}`);
    if (!el) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    el.focus({ preventScroll: true });
  }

  async function save() {
    if (!session || saving) return;
    error = null;
    behind = false;
    cardioProblem = null;
    const built = buildPortalLog(session, { rows, cardio, readiness, notes, date, flags, startedAt, prepDone }, byYou);
    if ("error" in built) {
      if ("sets" in built) {
        cellsChecked = true;
        await jumpToIssue();
        return;
      }
      if (built.error === "nothing") {
        error = summary?.prep ? t("log.needMain") : t("log.nothing");
        return;
      }
      cardioProblem = built.error === "activity" ? "modality" : built.error;
      error = cardioErrorText(cardioProblem);
      return;
    }
    // the draft is on the phone before the request leaves: a 401 redirect or a closed tab keeps every entry
    flushDraft();
    saving = true;
    // over the member's own log: replace the one this page saw, never a newer one a late save would overwrite
    let input = byYou && session.log ? replacingLog(built.input, session.log.id) : built.input;
    let resent = false;
    try {
      for (;;) {
        try {
          const log = await withTimeout((signal) => portalApi.log(input, { signal }), SAVE_TIMEOUT_MS);
          done(log, built, input.onDuplicate === "replace");
          return;
        } catch (e) {
          // the earlier attempt may have landed: its log is the member's own, and what's on screen wins
          if (e instanceof PortalDuplicateError && duplicateAction(e.existing, { lastSaveLost, resent }) === "replace") {
            input = replacingLog(input, e.existing.id);
            resent = true;
            continue;
          }
          saveFailed(e, built.skipped);
          return;
        }
      }
    } finally {
      saving = false;
    }
  }

  function saveFailed(e: unknown, skipped: boolean) {
    // only a save that could have reached the server counts as maybe landed; offline it never left
    if (mayHaveLanded(e, navigator.onLine !== false)) lastSaveLost = true;
    const refused = refusalKey(e);
    if (refused) {
      // the coach turned logging off while this page was open: say so (the draft stays on the
      // phone), then pick up the new permissions — the gate takes the member back to their week
      error = t(refused);
      void invalidateAll();
    } else if (e instanceof PortalDuplicateError) {
      // someone logged it meanwhile: show who, from fresh data
      error = e.existing.loggedBy === "trainer" ? t("log.byCoach") : t("log.byYou", { date: fmtShortDate(e.existing.date) });
      if (session) session = { ...session, log: { id: e.existing.id, loggedBy: e.existing.loggedBy, date: e.existing.date } };
    } else if (e instanceof PortalTimeoutError) {
      error = t("log.timeout");
    } else {
      // the server refused the save itself: say what it refused, never "check your connection"
      const refusal = (e as { status?: unknown }).status === 422 ? saveRefusal((e as Error).message, skipped) : null;
      error = t(refusal?.key ?? "log.error");
      behind = !!refusal?.changed;
    }
  }

  /** The save landed: the draft goes, the recap shows. */
  function done(log: PortalSavedLog, built: { sets: number; input: PortalLogInput; skipped: boolean }, replaced: boolean) {
    if (!session) return;
    try {
      if (draftKey) localStorage.removeItem(draftKey);
      lastDraft = null;
    } catch {
      // private mode: nothing was kept
    }
    lastSaveLost = false;
    const { cardio: done, flags: noted } = built.input;
    // a session not done because of pain says the same as a cardio one
    const pain = !!done?.pain?.reported || done?.skipped?.reason === "pain" || (built.skipped && !!noted?.some(isPainFlag));
    saved = { log, sets: built.sets, prep: built.skipped ? null : (summary?.prep ?? null), replaced, skipped: built.skipped, pain };
    undone = false;
    window.scrollTo({ top: 0 });
    void focusRecap();
  }

  /**
   * The Save (or Undo) button just went away with the form: put the screen reader on what
   * replaced it, and say it in the status line that's always there (a region born with its
   * text often goes unread).
   */
  async function focusRecap() {
    announce = undone ? t("log.undone") : savedSkipped ? t("log.savedSkipped") : t("log.saved");
    await tick();
    document.getElementById("recap-title")?.focus();
  }

  async function undo() {
    if (!saved || undoing) return;
    undoing = true;
    try {
      await portalApi.deleteLog(saved.log.id);
      undone = true;
      void focusRecap();
    } catch (e) {
      const refused = refusalKey(e);
      error = refused ? t(refused) : t("log.error");
      if (refused) void invalidateAll();
    } finally {
      undoing = false;
    }
  }

  const readinessText: ReadinessText = $derived({
    title: t("log.readiness"),
    optional: t("log.optional"),
    hint: t("log.readinessHint"),
    scale: {
      energy: { label: t("log.energy"), low: t("log.energyLow"), high: t("log.energyHigh") },
      sleep: { label: t("log.sleep"), low: t("log.sleepLow"), high: t("log.sleepHigh") },
      soreness: { label: t("log.soreness"), low: t("log.sorenessLow"), high: t("log.sorenessHigh") },
    },
    valueLabel: (label, v, max) => t("log.scaleValue", { label, v, max }),
  });
  const CARDIO_ERROR_KEY: Record<CardioFormError, MessageKey> = {
    modality: "log.cardioNeedsActivity",
    duration: "log.cardioNeedsDuration",
    durationRange: "log.cardioDurationRange",
    durationUnreadable: "log.cardioDurationUnreadable",
    intervalUnreadable: "log.cardioIntervalUnreadable",
    rpe: "log.cardioNeedsRpe",
    maxHr: "log.cardioMaxHr",
    avgHrRange: "log.cardioAvgHrRange",
    maxHrRange: "log.cardioMaxHrRange",
    distanceRange: "log.cardioDistanceRange",
    caloriesRange: "log.cardioCaloriesRange",
    intervalRange: "log.cardioIntervalRange",
  };
  const cardioText: CardioFormText = $derived({
    modality: t("cardio.activity"),
    modalityPlaceholder: t("cardio.activityPlaceholder"),
    duration: t("cardio.duration"),
    durationHint: t("cardio.durationHint"),
    underPlan: t("cardio.underPlan"),
    rpe: t("cardio.rpe"),
    rpeHint: t("cardio.rpeHint"),
    rpeFeel: [t("rpe.feel1"), t("rpe.feel2"), t("rpe.feel3"), t("rpe.feel4"), t("rpe.feel5")],
    distance: t("cardio.distance"),
    avgHr: t("cardio.avgHr"),
    maxHr: t("cardio.maxHr"),
    pain: t("cardio.pain"),
    painNote: t("cardio.painNote"),
    painSafety: t("cardio.painSafety"),
    more: t("cardio.more"),
    calories: t("cardio.calories"),
    intervals: t("cardio.intervals"),
    intervalsHint: t("cardio.intervalsHint"),
    rep: t("cardio.rep"),
    time: t("cardio.time"),
    pace: t("cardio.pace"),
    speed: t("cardio.speed"),
    split: t("cardio.split"),
    load: t("cardio.load"),
    skip: t("cardio.skip"),
    skipped: t("cardio.skipped"),
    skipReason: t("cardio.skipReason"),
    undoSkip: t("cardio.undoSkip"),
    reasons: { time: t("log.reason.time"), pain: t("log.reason.pain"), equipment: t("log.reason.equipment"), other: t("log.reason.other") },
    modalityError: t("log.cardioNeedsActivity"),
    maxHrError: t("log.cardioMaxHr"),
    minutes: t("cardio.min"),
    types: {
      warmup: t("iv.warmup"),
      work: t("iv.work"),
      active_recovery: t("iv.active_recovery"),
      passive_recovery: t("iv.passive_recovery"),
      cooldown: t("iv.cooldown"),
    },
    repOf: t("cardio.repOf"),
    optional: t("log.optional"),
    distanceUnits: { km: t("cardio.km"), mi: t("cardio.mi") },
    errors: Object.fromEntries(Object.entries(CARDIO_ERROR_KEY).map(([k, key]) => [k, t(key)])) as Record<CardioFormError, string>,
    junkTime: t("input.junkTime"),
    timePlaceholder: t("input.timePlaceholder"),
    rangeWords: { between: t("input.between"), atLeast: t("input.atLeast"), atMost: t("input.atMost") },
    paceWords: { perKm: t("unit.perKm"), perMi: t("unit.perMi"), per500m: t("unit.per500m"), kmh: t("unit.kmh"), mph: t("unit.mph") },
    kcal: t("unit.kcal"),
    // the member sees load as a plain number; AU is the coach's word
    loadUnit: "",
    stepWords: { up: t("input.increase"), down: t("input.decrease") },
  });
  /** The cardio field the last save was missing: ringed in the form as well as named by the save bar. */
  let cardioProblem = $state<CardioFormError | null>(null);
  const cardioErrorText = (e: CardioFormError) => t(CARDIO_ERROR_KEY[e]);
  // A corrected field clears its error: once a save named a problem, it's re-checked as the form changes.
  $effect(() => {
    if (!cardioProblem) return;
    const built = cardioLogOf(cardio);
    const now = "error" in built ? built.error : null;
    if (now === cardioProblem) return;
    cardioProblem = now;
    error = now ? cardioErrorText(now) : null;
  });

  /** The load cell's words for one set: BW or kg, and the switch named for the set. */
  const loadText = (r: PortalRow): LoadCellText => ({
    unit: wUnit,
    added: t("log.addedUnit", { unit: wUnit }),
    load: t("log.load"),
    bodyweight: t("log.bodyweight"),
    bw: t("log.bw"),
    addLoad: t("log.addLoad", { unit: wUnit }),
    toBw: t("log.toBw", { name: r.name, n: r.setNumber }),
    toLoad: t("log.toLoad", { name: r.name, n: r.setNumber }),
  });

  /** A bodyweight move's kg is added weight. */
  const onBodyweight = (r: PortalRow) => !swappedOut(r) && !!exerciseOf(r.programExerciseId)?.bodyweight;

  /** "Target 6–8 reps · 100 kg · RPE 8" — the plan beside the cells, always with its unit. */
  function targetOf(r: PortalRow): string {
    const ex = exerciseOf(r.programExerciseId);
    const ps = ex?.prescribedSets.find((s) => s.setNumber === r.setNumber);
    if (!ps || r.extra || swappedOut(r)) return "";
    const [, ...rest] = setParts([ps], t);
    return [`${t("log.target")} ${setTarget(ps, t)}`, ...rest.filter((p) => !p.startsWith(t("rx.rest", { t: "" }).trim()))].join(" · ");
  }
  /** "Today · Tue 24 Nov", "Yesterday · Mon 23 Nov", "Fri 21 Nov". */
  const dateChip = $derived(date === today ? `${t("week.today")} · ${fmtDay(date)}` : date === addDays(today, -1) ? `${t("log.yesterday")} · ${fmtDay(date)}` : fmtDay(date));
  /** A mouse click on the hidden input lands in a date segment; open the calendar instead. Touch opens it natively. */
  function openPicker(e: MouseEvent) {
    try {
      (e.currentTarget as HTMLInputElement).showPicker?.();
    } catch {
      // not allowed here (no user gesture, or a cross-origin frame): the keyboard still works
    }
  }
  const feelSummary = $derived(
    (["energy", "sleep", "soreness"] as const)
      .filter((k) => readiness[k] != null)
      .map((k) => `${readinessText.scale[k].label} ${readiness[k]}`)
      .join(" · "),
  );
  /** The week as it stands after this save: how far along, and what's next. */
  const after = $derived.by(() => {
    // last week's list holds only its open sessions: "n of m" would miscount, so no week summary there
    if (!saved || !week || !session || lastWeek) return null;
    const id = session.id;
    const log = { id: saved.log.id, loggedBy: "client" as const, date: saved.log.date, ...(savedSkipped ? { skipped: true } : {}) };
    const w: PortalWeek = { ...week, sessions: week.sessions.map((s) => (s.id === id ? { ...s, log } : s)) };
    const next = focusSession(w, today);
    const day = next ? (dayGroups(w, today).find((g) => g.sessions.some((s) => s.id === next.id)) ?? null) : null;
    const when = !day ? "" : day.weekday === 0 ? t("week.anyDay") : day.isToday ? t("week.today") : weekdayName(day.weekday);
    return { done: doneCount(w), total: w.sessions.length, next, when };
  });
  /** The save said "didn't do it": noted, never counted as done. */
  const savedSkipped = $derived(!!saved?.skipped);
  const savedLine = $derived(
    !saved ? "" : savedSkipped ? t("log.savedSkippedLine") : cardioSession ? t("log.savedCardio") : saved.sets === 1 ? t("log.savedOneSet") : t("log.savedSets", { n: saved.sets }),
  );
</script>

<svelte:head><title>{session?.name ?? t("app.title")} · Program Tracker</title></svelte:head>

<svelte:window ononline={() => (offline = false)} onstorage={onStorage} onpagehide={flushDraft} />
<svelte:document onvisibilitychange={onVisibility} />

<PortalBar coach={me?.trainer.name ?? null} />

<div class="back-row">
  <BackButton fallback="/me" label={t("log.back")} />
  {#if loadState === "ready" && session && !saved && !byCoach}
    <!-- the date as a chip on the back link's line: Set 1 starts on the first screen. The native
         picker sits over it; "Today" stays in words so back-dating is never a surprise. -->
    <label class="date-chip">
      <span aria-hidden="true">{dateChip}</span>
      <Icon name="chevron" />
      <input
        class="tnum"
        type="date"
        bind:value={() => date, (v) => (date = pickedDate(v, date))}
        min={minDate}
        max={maxDate}
        lang={i18n.locale}
        aria-label={t("log.date")}
        onclick={openPicker}
      />
    </label>
  {/if}
</div>

<p class="sr-only" role="status">{announce}</p>

{#if loadState === "loading"}
  <div class="sk" aria-hidden="true">
    <Skeleton shape="line" w="60%" h="26px" />
    <Skeleton h="120px" />
    <Skeleton h="220px" />
  </div>
  <p class="sr-only" role="status">{t("week.loading")}</p>
{:else if loadState === "failed"}
  <div class="empty" role="alert">
    <p class="empty-title">{t("week.error")}</p>
    <Button onclick={() => load(sessionId)}>{t("week.retry")}</Button>
  </div>
{:else if loadState === "missing" || !session}
  <div class="empty"><p class="empty-title">{t("log.notFound")}</p></div>
{:else if saved}
  <!-- After save: one calm confirmation, Undo beside it, then back to the week. -->
  <section class="recap" aria-labelledby="recap-title">
    {#if undone}
      <h1 id="recap-title" tabindex="-1">{t("log.undone")}</h1>
      <a class="btn primary done-btn" href="/me">{t("log.done")}</a>
    {:else}
      {#if savedSkipped}
        <h1 id="recap-title" tabindex="-1">{t("log.savedSkipped")}</h1>
      {:else}
        <span class="tick" aria-hidden="true"><Icon name="check" /></span>
        <h1 id="recap-title" tabindex="-1">{t("log.saved")}</h1>
      {/if}
      <p class="recap-line">{session.name} · {savedLine}{#if saved.prep} · {t("log.prepRecap", { done: saved.prep.done, total: saved.prep.total })}{/if} · {fmtDay(saved.log.date)}</p>
      {#if saved.pain}<p class="safety" role="note">{t("cardio.painSafety")}</p>{/if}
      {#if after}
        <div class="week-now">
          <p class="count tnum">{t("log.weekCount", { done: after.done, total: after.total })}</p>
          <div class="bar" aria-hidden="true"><span style:width={`${(after.done / Math.max(1, after.total)) * 100}%`}></span></div>
          {#if after.next}
            <!-- the next session takes this one's place in history: "‹ This week" from there is this week, not this saved form.
                 Prefixed, since the root layout re-follows an unprefixed link as a plain push. -->
            <p class="next-line">
              <span class="next-k">{t("log.nextUp")}</span>
              <a href={inLang(`/me/log/${after.next.id}`)} data-sveltekit-replacestate lang={latinLang(after.next.name)}>{after.next.name}</a>{#if after.when}<span class="next-when">{" · "}{after.when}</span>{/if}
            </p>
          {:else}
            <p class="next-line">{t("log.weekDone")}</p>
          {/if}
        </div>
      {/if}
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      <div class="recap-actions">
        <a class="btn primary done-btn" href="/me">{t("log.done")}</a>
        {#if !saved.replaced}
          <Button onclick={undo} disabled={undoing}><Icon name="undo" />{undoing ? t("log.undoing") : t("log.undo")}</Button>
        {/if}
      </div>
    {/if}
  </section>
{:else}
  <!-- novalidate: a prescribed 12 s or 7.5 kg is off the steppers' step, and the browser would
       silently refuse it; buildPortalLog is the one gate. -->
  <form class="log" novalidate onsubmit={(e) => { e.preventDefault(); void save(); }}>
    <div class="head">
      <h1 lang={latinLang(session.name)}>{session.name}</h1>
    </div>

    {#if session.notes}
      <!-- the coach's word on the whole session, before any set -->
      <p class="session-note"><span>{t("session.coachNote")}</span> {session.notes}</p>
    {/if}

    {#if byCoach}
      <!-- the coach's log, read back: theirs to change, so no form and no save -->
      <CoachLogSummary {session} coach={me?.trainer.name ?? null} />
    {:else if byYou && session.log}
      <!-- D5: the member's edit clears the coach's reviewed mark; the coach's note stays -->
      <Note tone="warn" role="note">{t(session.log.entry?.reviewedAt ? "log.byYouReviewed" : "log.byYou", { date: fmtShortDate(session.log.date) })}</Note>
    {/if}
    {#if offline}
      <Note tone="warn" role="status">{t("log.offline")}</Note>
    {/if}
    {#if otherTab}
      <Note tone="warn" role="status" class="draft">
        <span>{t("log.otherTab")}</span>
        <button type="button" class="link-btn" onclick={() => load(sessionId)}>{t("log.otherTabReload")}</button>
      </Note>
    {/if}
    {#if restored}
      <Note tone="ok" role="note" class="draft">
        <span>{merged ? t("log.draftMerged") : t("log.draftRestored")}</span>
        <button type="button" class="link-btn" onclick={startOver}>{t("log.discard")}</button>
      </Note>
    {/if}

    {#if !byCoach}
      <!-- How they felt going in: optional, folded, first — before the work, as it happened. -->
      <details class="feel" bind:open={feelOpen}>
        <summary>
          <span class="sub-h">{t("log.readiness")}</span>
          <span class="opt">{feelSummary || t("log.optional")}</span>
          <Icon name="chevron" />
        </summary>
        <ReadinessStrip bind:value={readiness} variant="touch" text={readinessText} />
      </details>

      {#if prepItems.length > 0}
        <PrepChecklist items={prepItems} bind:done={prepDone} variant="touch" title={t("log.prep")} tag={t("log.prepTag")} />
      {/if}

      {#if cardioSession}
        <CardioLogForm bind:value={cardio} text={cardioText} variant="touch" problem={cardioProblem} metric={modalityMetric(cardio.modality || session.cardio?.modality)} plannedSec={cardioFormOf(session.cardio).durationSec} showModality={(m) => modalityName(m, i18n.locale)} storeModality={modalityStored} notes={notesField} />
      {:else if block}
        <section class="ex" aria-labelledby="ex-title">
          <div class="pager">
            <button type="button" class="pg" aria-label={t("log.prev")} disabled={current === 0} onclick={() => goTo(current - 1)}>
              <Icon name="chevron" />
            </button>
            <p class="pg-pos tnum" aria-live="polite">{t("log.exercise", { n: current + 1, total: blocks.length })}</p>
            <button type="button" class="pg next" aria-label={t("log.next")} disabled={current >= blocks.length - 1} onclick={() => goTo(current + 1)}>
              <Icon name="chevron" />
            </button>
          </div>
          <div class="steps" aria-hidden="true">
            {#each blocks as b, i (b.key)}
              {@const done = b.memberIds.some((id) => touched.has(id) || flags[id])}
              <span class:on={i === current} class:done>{#if done}<Icon name="check" />{/if}</span>
            {/each}
          </div>

          {#if groupKicker}<p class="kicker">{groupKicker}</p>{/if}
          <h2 id="ex-title" tabindex="-1">
            {#each block.memberIds as peId, i (peId)}
              {#if i > 0}<span class="plus">{" + "}</span>{/if}<span lang={latinLang(nameOf(peId))}>{nameOf(peId)}</span>
            {/each}
          </h2>
          {#if cardIssues.length > 0}
            <!-- what's flagged stays in sight while the panel is shut; a tap opens it at that exercise -->
            <ul class="tags">
              {#each cardIssues as is (`${is.kind}-${is.peId}`)}
                {@const label = `${is.kind === "skip" ? t("log.tagSkipped") : t("log.tagPain")}${block.memberIds.length > 1 ? ` · ${nameOf(is.peId)}` : ""}`}
                <li>
                  <button type="button" class="tag" aria-controls="issues-panel" onclick={() => openIssue(is.peId)}>
                    <Pill tone={is.kind === "pain" ? "bad" : "neutral"}>{label}</Pill>
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
          {#each block.memberIds as peId (peId)}
            {@const ex = exerciseOf(peId)}
            {#if !ex}
              <p class="cue">{t("log.removedSince", { name: nameOf(peId) })}</p>
            {:else if swappedAt(peId)}
              <!-- the target, cue and last time are the new exercise's: none of them speak about these sets -->
              <p class="cue">{t("log.swappedSince", { was: nameOf(peId), now: ex.exerciseName })}</p>
            {:else}
            {#if ex?.notes}<p class="cue"><span>{t("session.coachNote")}</span> {ex.notes}</p>{/if}
            {#if ex?.last}
              <!-- a reference to beat or match, not a suggestion: the coach sets the load -->
              <p class="last"><span>{t("log.last", { date: fmtShortDate(ex.last.date) })}{#if block.memberIds.length > 1}{" · "}<span lang={latinLang(ex.exerciseName)}>{ex.exerciseName}</span>{/if}</span> <span class="tnum">{lastSetText(ex.last, t)}</span></p>
            {/if}
            {/if}
          {/each}

          <button type="button" class="rpe-toggle" aria-expanded={showRpe} aria-controls="rpe-def" onclick={() => (showRpe = !showRpe)}>
            {showRpe ? t("log.rpeHide") : t("log.rpeShow")}
          </button>
          {#if showRpe}<p class="rpe-def" id="rpe-def">{t("log.rpeDef")}</p>{/if}

          <ol class="sets">
            {#each rounds as g (g.key)}
              {#if g.brk}
                <li class="round">
                  <h3 class="round-h">{g.brk.kind === "extra" ? t("log.extraSets") : t("log.set", { n: g.brk.n })}</h3>
                  <ol class="sets">
                    {#each g.rows as r (r.key)}{@render setItem(r, true)}{/each}
                  </ol>
                </li>
              {:else}
                {#each g.rows as r (r.key)}{@render setItem(r, false)}{/each}
              {/if}
            {/each}
          </ol>
          {#if block.memberIds.length === 1}
            {#each addable as peId (peId)}
              <button type="button" class="add" onclick={() => addSet(peId)}><Icon name="plus" />{t("log.addSet")}</button>
            {/each}
          {:else if addable.length > 0}
            <!-- a group: one "Add a set" line, a name per exercise, instead of a stack of links -->
            <div class="adds" role="group" aria-label={t("log.addSet")}>
              <span class="adds-k" aria-hidden="true"><Icon name="plus" />{t("log.addSet")}</span>
              {#each addable as peId (peId)}
                {@const name = nameOf(peId)}
                <button type="button" class="add add-ex" aria-label={`${t("log.addSet")} · ${name}`} lang={latinLang(name)} onclick={() => addSet(peId)}>{name}</button>
              {/each}
            </div>
          {/if}

          <!-- What didn't go to plan, in the coach's own vocabulary: a skip (with a reason) or pain.
               Rarely needed, so one quiet link under the sets; the tags above keep anything flagged in sight. -->
          <button type="button" class="issues-toggle" aria-expanded={issuesOpen} aria-controls="issues-panel" onclick={() => (issuesOpen = !issuesOpen)}>
            {t("log.issues")}<Icon name="chevron" />
          </button>
          {#if issuesOpen}
            <div class="issues-panel" id="issues-panel">
              {#each block.memberIds as peId (peId)}
                {@const ex = exerciseOf(peId)}
                {@const skip = skipReasonOf(peId)}
                {@const hurt = hurtOn(peId)}
                {@const named = block.memberIds.length > 1}
                <div class="issues" id={`issue-${peId}`} role={named ? "group" : undefined} aria-labelledby={named ? `issue-${peId}-name` : undefined}>
                  {#if named}<p class="issue-name" id={`issue-${peId}-name`} lang={latinLang(nameOf(peId))}>{nameOf(peId)}</p>{/if}
                  <div class="issue-btns">
                    <button type="button" class="chip" aria-pressed={!!skip} onclick={() => toggleSkip(peId)}>{skip ? t("log.unskip") : t("log.skip")}</button>
                    <button type="button" class="chip" class:bad={hurt} aria-pressed={hurt} onclick={() => (flags = toggleFlag(flags, peId, "pain"))}>{t("log.hurt")}</button>
                  </div>
                  {#if skip}
                    <p class="issue-note">{t("log.skippedNote")}</p>
                    <div class="reasons" role="group" aria-label={t("log.skipWhy")}>
                      <span class="reasons-k">{t("log.skipWhy")}</span>
                      {#each SKIP_REASONS as reason (reason)}
                        <button type="button" class="chip sm" aria-pressed={skip.reason === reason} onclick={() => (rows = setSkipReason(rows, peId, skip.reason === reason ? null : (reason as SkipReason)))}>{t(`log.reason.${reason}`)}</button>
                      {/each}
                    </div>
                  {/if}
                  {#if hurt}
                    <InputField
                      label={t("log.hurtWhere")}
                      hint={t("log.hurtHint")}
                      maxlength={FLAG_NOTE_MAX}
                      bind:value={() => flags[peId]?.note ?? "", (v) => (flags = setFlagNote(flags, peId, v))}
                    />
                  {/if}
                </div>
              {/each}
            </div>
          {/if}

          {#if blockRest || restActive(session.id)}
            <!-- one timer for the whole session: paging to an exercise without a rest keeps a running one on screen -->
            <RestTimer seconds={blockRest ?? 0} session={session.id} />
          {/if}

          {#if current < blocks.length - 1}
            <button type="button" class="btn next-ex" onclick={nextExercise}>
              <span>{t("log.next")} · {blockName(blocks[current + 1])}</span>
              <Icon name="chevron" />
            </button>
          {/if}
        </section>
        <!-- a reminder, not a gate: under the sets, so the first set is on the first screen -->
        <p class="warmups">{prepItems.length > 0 ? t("log.mainWork") : t("log.warmups")}</p>
      {/if}

      {#if !cardioSession}{@render notesField()}{/if}

      <div class="savebar">
        <div role="alert" class="alerts">
          {#if issues.length > 0}
            <button type="button" class="err err-btn" onclick={jumpToIssue}>
              {issueLine}<Icon name="chevron" />
            </button>
          {:else if error && behind}
            <button type="button" class="err err-btn" onclick={() => (flushDraft(), load(sessionId))}>{error}<Icon name="chevron" /></button>
          {:else if error}<p class="err">{error}</p>{/if}
        </div>
        <button type="submit" class="btn primary save" disabled={saving || (!!summary?.prep && summary.sets === 0 && !summary.skipped)}>{saving ? t("log.saving") : saveLabel}</button>
      </div>
    {/if}
  </form>
{/if}

{#snippet setItem(r: PortalRow, inRound: boolean)}
  {@const i = rows.findIndex((x) => x.key === r.key)}
  {@const target = targetOf(r)}
  {@const errors = cellErrors(r)}
  <li class="set">
    <div class="set-head">
      <!-- the row's name over its target: in a round the header says the set, so the row names the exercise -->
      <span class="set-id">
        {#if inRound}
          <span class="set-n" lang={latinLang(r.name)}>{r.name}</span>
        {:else}
          <span class="set-n">{t("log.set", { n: r.setNumber })}</span>
        {/if}
        {#if target}<span class="set-rx">{target}</span>{/if}
      </span>
      {#if r.extra}
        <button type="button" class="rm" aria-label={inRound ? t("log.removeSetEx", { name: r.name, n: r.setNumber }) : t("log.removeSet", { n: r.setNumber })} onclick={() => (rows = withoutExtra(rows, r.key))}><Icon name="x" /></button>
      {:else}
        <button type="button" class="missed-btn" aria-pressed={!!r.skipped} aria-label={inRound ? t("log.missedLabelEx", { name: r.name, n: r.setNumber }) : t("log.missedLabel", { n: r.setNumber })} onclick={() => toggleMissed(r.key)}>{t("log.missed")}</button>
      {/if}
    </div>
    {#if r.skipped}
      <p class="missed-note">{t("log.missedNote")}</p>
    {:else}
    <div class="cells">
      {#if !r.timed}
        <!-- the load held or added: BW is none. kg is stored; the member sees and types their own unit -->
        <LoadCell
          bind:value={() => kgCells.get(r.key, rows[i].weight, r.rx?.targetWeightKg), (v) => (rows[i].weight = kgCells.set(r.key, v))}
          mode={r.load}
          onmode={(m) => (rows = setLoad(rows, r.key, m))}
          added={onBodyweight(r)}
          id={`kg-${r.key}`}
          error={errors.weight}
          errorId={`kg-${r.key}-err`}
          text={loadText(r)}
          label={`${r.name} ${t("log.set", { n: r.setNumber })}, ${onBodyweight(r) ? t("log.addedUnit", { unit: wUnit }) : wUnit}`} step={weightStepIn()} min={0} max={units.weight === "lb" ? 1300 : 600} from={r.rx?.targetWeightKg != null ? showLoad(r.rx.targetWeightKg) : null} />
      {/if}
      <LogStepper
        id={`reps-${r.key}`}
        error={errors.reps}
        errorId={`reps-${r.key}-err`}
        bind:value={rows[i].reps}
        label={`${r.name} ${t("log.set", { n: r.setNumber })}, ${r.timed ? t("log.seconds") : t("log.reps")}`}
        unit={r.timed ? t("log.seconds") : t("log.reps")}
        step={r.timed ? 5 : 1}
        min={0}
        max={repsMax(r)}
        inputmode="numeric"
      />
      {#if showRpe}
        <LogStepper id={`rpe-${r.key}`} error={errors.rpe} errorId={`rpe-${r.key}-err`} bind:value={rows[i].rpe} label={`${r.name} ${t("log.set", { n: r.setNumber })}, RPE`} unit={`${t("log.rpe")} · ${t("log.optional")}`} step={0.5} min={1} max={10} from={r.rx?.targetRpe ?? 7} />
      {/if}
    </div>
    {/if}
  </li>
{/snippet}

{#snippet notesField()}
  <InputNote label={t("log.notes")} rows={3} maxlength={2000} placeholder={cardioSession ? t("cardio.notesPlaceholder") : t("log.notesPlaceholder")} bind:value={notes} />
{/snippet}

<style>
  /* The old 44px row: the button's touch target fits inside it. */
  .back-row { margin-top: 4px; min-height: 44px; }

  .sk { display: grid; gap: 14px; margin-top: 12px; }
  .sk :global(.skeleton) { display: block; }

  /* the narrow log sheet: LogStepper's 44px steppers key off this container */
  .log { container: logform / inline-size; display: grid; grid-template-columns: minmax(0, 1fr); gap: 18px; margin-top: 8px; }
  .head { display: grid; gap: 12px; }
  .back-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 12px; }
  .date-chip {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 12px 0 14px;
    font: 500 14px/1.2 var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    background: var(--well);
    border: 1px solid var(--line);
    border-radius: 99px;
  }
  .date-chip :global(svg) { flex: none; width: 14px; height: 14px; color: var(--muted); }
  .date-chip:focus-within { outline: 2px solid var(--blue); outline-offset: 2px; }
  /* the real field, invisible, over the whole chip: its tap opens the phone's own picker */
  .date-chip input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0;
    font-size: 16px;
    opacity: 0;
    border: 0;
    appearance: none;
    cursor: pointer;
  }
  .date-chip input:disabled { cursor: default; }
  h1 { margin: 0; font: 600 24px/1.25 var(--font-ui); letter-spacing: -0.01em; text-wrap: balance; }
  .log :global(.draft) { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .link-btn {
    min-height: 44px;
    padding: 0 4px;
    font: 500 14px/1 var(--font-ui);
    color: inherit;
    background: none;
    border: 0;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }

  .ex { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
  .pager { display: flex; align-items: center; gap: 8px; }
  .pg {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    color: var(--ink);
    background: var(--well);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    cursor: pointer;
  }
  .pg :global(svg) { width: 18px; height: 18px; transform: rotate(90deg); }
  .pg.next :global(svg) { transform: rotate(-90deg); }
  .pg:disabled { color: var(--faint); cursor: default; opacity: 0.6; }
  .pg-pos { flex: 1; margin: 0; text-align: center; font-size: 14px; color: var(--muted); }
  /* where you are, and a tick on every exercise you've changed */
  .steps { display: flex; gap: 4px; }
  .steps span {
    flex: 1;
    display: grid;
    place-items: center;
    height: 16px;
    border-radius: 4px;
    background: var(--well-2);
  }
  .steps span.done { color: var(--good); background: var(--good-bg); box-shadow: inset 0 0 0 1px var(--good-line); }
  .steps span.on { box-shadow: inset 0 0 0 2px var(--ink); }
  .steps span.on:not(.done) { background: var(--surface); }
  .steps span :global(svg) { width: 12px; height: 12px; }
  .rpe-def { margin: 0; font-size: 13px; color: var(--muted); text-wrap: pretty; }
  .rpe-toggle {
    justify-self: start;
    min-height: 44px;
    margin: -8px 0 -12px -4px;
    padding: 0 4px;
    font: 500 14px/1 var(--font-ui);
    color: var(--blue);
    background: none;
    border: 0;
    cursor: pointer;
  }
  h2 { margin: 4px 0 0; font: 600 20px/1.3 var(--font-ui); text-wrap: balance; }
  .plus { color: var(--muted); font-weight: 400; }
  .kicker { margin: 4px 0 -8px; font: 600 13px/1.3 var(--font-ui); color: var(--muted); }
  .cue { margin: 0; font-size: 14px; }
  .session-note { margin: 0; padding: 12px 16px; font-size: 16px; background: var(--well); border-radius: var(--radius); text-wrap: pretty; }
  .session-note span { font-weight: 600; color: var(--muted); }
  .warmups { margin: -6px 0 0; font-size: 13px; color: var(--muted); }
  .cue span { font-weight: 600; color: var(--muted); }
  .last { margin: 0; font-size: 14px; }
  .last > span:first-child { color: var(--muted); }
  .last .tnum { font-weight: 600; }

  /* skip or pain: tags under the title, a quiet link under the sets, the chips in a panel */
  .tags { display: flex; flex-wrap: wrap; gap: 0 4px; margin: -8px 0 -10px -6px; padding: 0; list-style: none; }
  .tag { display: inline-flex; align-items: center; max-width: 100%; min-height: 44px; padding: 0 6px; background: none; border: 0; border-radius: var(--radius); cursor: pointer; }
  .tag :global(.pill) { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: 13px; }
  .issues-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    justify-self: start;
    min-height: 44px;
    margin: -8px 0 -4px -4px;
    padding: 0 4px;
    font: 500 14px/1 var(--font-ui);
    color: var(--blue);
    background: none;
    border: 0;
    cursor: pointer;
  }
  .issues-toggle :global(svg) { width: 14px; height: 14px; transition: transform 150ms ease-out; }
  .issues-toggle[aria-expanded="true"] :global(svg) { transform: rotate(180deg); }
  .issues-panel { display: grid; gap: 14px; padding: 12px; background: var(--well); border-radius: var(--radius); }
  .issues-panel .issues + .issues { padding-top: 14px; border-top: 1px solid var(--line); }
  .issue-name { margin: 0; font: 600 14px/1.3 var(--font-ui); }
  .issues-panel .chip:not([aria-pressed="true"]) { background: var(--surface); }
  .issues { display: grid; gap: 10px; }
  .issue-btns, .reasons { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .chip {
    min-height: 44px;
    padding: 0 14px;
    font: 500 14px/1 var(--font-ui);
    color: var(--ink);
    background: var(--well);
    border: 1px solid var(--line);
    border-radius: 99px;
    cursor: pointer;
  }
  .chip[aria-pressed="true"] { color: var(--surface); background: var(--ink); border-color: var(--ink); }
  .chip.bad[aria-pressed="true"] { color: var(--bad); background: var(--bad-bg); border-color: var(--bad); }
  .chip.sm { min-height: 40px; padding: 0 12px; }
  .reasons-k { width: 100%; font-size: 13px; color: var(--muted); }
  .issue-note { margin: 0; font-size: 14px; color: var(--muted); }
  /* 44px to hit, pulled into the row's margins so it sits on the name's line and its word
     lines up with the fields' right edge */
  .missed-btn {
    min-height: 44px;
    margin: -12px -8px -12px 0;
    padding: 0 8px;
    font: 500 13px/1 var(--font-ui);
    color: var(--muted);
    background: none;
    border: 1px solid transparent;
    border-radius: var(--radius);
    cursor: pointer;
  }
  .missed-btn[aria-pressed="true"] { color: var(--ink); background: var(--well-2); border-color: var(--line); }
  .missed-note { margin: 0; font-size: 14px; color: var(--muted); }

  .sets { display: grid; margin: 0; padding: 0; list-style: none; }
  .set { display: grid; gap: 8px; padding: 12px 0; border-top: 1px solid var(--line-soft); }
  .set-head { display: flex; align-items: flex-start; gap: 8px; min-height: 24px; }
  .set-n { font: 600 16px/1.3 var(--font-ui); }
  /* a group card's round: the tinted band is the divider, so no rule above it */
  .round + .round { margin-top: 12px; }
  .round-h { margin: 4px 0 0; padding: 6px 10px; font: 600 14px/1.3 var(--font-ui); background: var(--well); border-radius: var(--radius); }
  .round .set:first-child { border-top: 0; }
  .set-id { display: grid; gap: 2px; min-width: 0; }
  .set-id + .missed-btn, .set-id + .rm { margin-left: auto; }
  .set-rx { font: 400 13px/1.35 var(--font-ui); font-variant-numeric: tabular-nums; color: var(--muted); }
  .rm {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin: -12px -14px -12px 0;
    color: var(--muted);
    background: none;
    border: 0;
    cursor: pointer;
  }
  .rm :global(svg) { width: 16px; height: 16px; }
  /* both heads are one label line tall (the BW switch sits on the load label's baseline), so the fields line up */
  .cells { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 10px 12px; }
  /* too narrow for two steppers side by side (an SE, or any phone at 175 % zoom and up): kg over reps, full width */
  @container logform (max-width: 299px) {
    .cells { grid-template-columns: minmax(0, 1fr); }
    .ex { padding-inline: 10px; }
  }
  @container logform (min-width: 520px) {
    .cells { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
  /* the card's text links (Log RPE, Add a set, Skip or pain?) share the content's left edge: their 4px padding hangs outside it */
  .add {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    justify-self: start;
    min-height: 44px;
    margin-left: -4px;
    padding: 0 4px;
    font: 500 16px/1 var(--font-ui);
    color: var(--blue);
    background: none;
    border: 0;
    cursor: pointer;
  }
  .add :global(svg) { width: 16px; height: 16px; }
  .adds { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 14px; }
  .adds-k { display: inline-flex; align-items: center; gap: 6px; font: 500 14px/1.3 var(--font-ui); color: var(--muted); }
  .adds-k :global(svg) { width: 14px; height: 14px; }
  .add-ex { min-width: 44px; margin-left: 0; justify-content: center; }
  /* a group names every exercise: wrap rather than widen the card */
  .next-ex { justify-content: space-between; gap: 12px; min-height: 48px; padding-block: 10px; font-size: 16px; line-height: 1.35; text-align: left; white-space: normal; }
  .next-ex :global(svg) { flex: none; width: 16px; height: 16px; transform: rotate(-90deg); }

  .feel { border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
  .feel summary {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 48px;
    padding: 0 16px;
    cursor: pointer;
    list-style: none;
  }
  .feel summary::-webkit-details-marker { display: none; }
  .feel summary .opt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
  .feel summary :global(svg) { flex: none; width: 16px; height: 16px; color: var(--muted); transition: transform 150ms ease-out; }
  .feel[open] summary :global(svg) { transform: rotate(180deg); }
  .feel :global(.readiness) { padding: 4px 16px 16px; }
  .sub-h { margin: 0; font: 600 16px/1.3 var(--font-ui); }
  .opt { font-weight: 400; color: var(--muted); }

  /* one green action, always in reach: sticky over the safe area. It sits in the form's flow, so the end of the page needs no
     extra padding; --savebar-h is what it covers at the foot of the screen (padding + the button), and the page's
     scroll-padding keeps a focused or scrolled-to field clear of it. */
  .savebar {
    position: sticky;
    bottom: 0;
    display: grid;
    gap: 8px;
    margin: 0 -16px;
    padding: var(--savebar-pad, 12px) 16px calc(var(--savebar-pad, 12px) + env(safe-area-inset-bottom));
    background: var(--bg);
    border-top: 1px solid var(--line);
  }
  .save { justify-content: center; width: 100%; min-height: var(--savebar-btn, 52px); font-size: 16px; font-weight: 600; }
  .err { margin: 0; font-size: 14px; font-weight: 500; color: var(--bad); }
  .alerts:empty { display: none; }
  .err-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    margin: -8px 0;
    padding: 0;
    font-family: var(--font-ui);
    text-align: left;
    background: none;
    border: 0;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .err-btn :global(svg) { flex: none; width: 14px; height: 14px; transform: rotate(-90deg); }
  /* the missing kg cell: ringed, not just red-bordered, so it's found at arm's length */
  .log :global(.lstep.invalid .lstep-input) { box-shadow: 0 0 0 2px var(--bad); position: relative; z-index: 1; }

  .recap { display: grid; justify-items: start; gap: 12px; margin-top: 10vh; }
  .tick {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    border-radius: 99px;
    color: var(--good);
    background: var(--good-bg);
    border: 1px solid var(--good-line);
  }
  .tick :global(svg) { width: 24px; height: 24px; }
  /* the one authored moment: the circle settles, then the tick draws itself */
  .tick { animation: tick-pop 420ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .tick :global(path) { stroke-dasharray: 24; animation: tick-draw 380ms 160ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  @keyframes tick-pop { from { transform: scale(0.72); } }
  @keyframes tick-draw { from { stroke-dashoffset: 24; } }
  .week-now { display: grid; gap: 8px; width: 100%; padding: 12px 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
  .count { margin: 0; font-weight: 600; }
  .bar { height: 6px; border-radius: 99px; background: var(--well-2); overflow: hidden; }
  .bar span { display: block; height: 100%; border-radius: 99px; background: var(--good); }
  .next-line { margin: 0; font-size: 14px; color: var(--muted); }
  .next-k { margin-right: 6px; font-weight: 600; color: var(--ink); }
  .next-line a { display: inline-block; padding: 12px 0; margin: -12px 0; font-weight: 500; }
  .recap-line { margin: 0; color: var(--muted); }
  .recap-actions { display: grid; gap: 10px; width: 100%; margin-top: 12px; }
  .recap-actions :global(.btn) { justify-content: center; min-height: 48px; font-size: 16px; }
  .done-btn { justify-content: center; min-height: 48px; font-size: 16px; width: 100%; }

  .empty { display: grid; justify-items: center; gap: 8px; margin-top: 16px; padding: 40px 16px; text-align: center; border: 1px dashed var(--line); border-radius: var(--radius); }
  .empty-title { margin: 0; font-weight: 600; }

  @media (prefers-reduced-motion: reduce) {
    .feel summary :global(svg), .issues-toggle :global(svg) { transition: none; }
    .tick, .tick :global(path) { animation: none; }
  }
  /* the page scrolls under the bar: a field focused or scrolled to lands above it, not behind it */
  :global(:root:has(.log)) {
    --savebar-pad: 12px;
    --savebar-btn: 52px;
    --savebar-h: calc(var(--savebar-btn) + 2 * var(--savebar-pad) + 1px + env(safe-area-inset-bottom, 0px));
    scroll-padding-bottom: calc(var(--savebar-h) + 12px);
  }
  /* A short phone (an SE or mini with Safari's bars up): the bar takes a tenth of the screen, so tighten the stack above
     the first set until it fits whole above the bar. Touch targets stay 44px. */
  @media (max-height: 720px) and (max-width: 699px) {
    :global(:root:has(.log)) { --savebar-pad: 6px; --savebar-btn: 48px; }
    .log { gap: 10px; }
    .head { gap: 6px; }
    h1 { font-size: 22px; }
    .session-note { padding: 8px 14px; }
    .ex { gap: 6px; padding-block: 10px; }
    .steps { display: none; }
    h2 { margin-top: 0; }
    .set { padding-block: 8px; }
    .cells { gap: 8px 12px; }
  }
  @media (min-width: 700px) {
    .savebar { margin: 0; border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow-overlay-up); bottom: 12px; }
  }
  .safety { margin: 0; padding: 10px 14px; border-left: 3px solid var(--warn); background: var(--warn-bg); color: var(--warn-ink); font: 500 15px/1.5 var(--font-ui); text-align: left; text-wrap: pretty; }
</style>
