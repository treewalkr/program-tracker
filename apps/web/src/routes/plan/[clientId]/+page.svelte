<script lang="ts">
  import FeedbackDock from "$lib/feedback/FeedbackDock.svelte";
  import { tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { goto } from "$app/navigation";
  import { createLeaveGuard } from "$lib/leaveGuard.svelte";
  import LeaveGuard from "$lib/ui/LeaveGuard.svelte";
  import { appPath } from "$lib/portal/lang";
  import { page } from "$app/state";
  import { featureOn } from "$lib/access";
  import { planChatModeOf } from "$lib/api/auth";
  import { GoalList } from "$lib/goalList.svelte";
  import { retryGoal } from "$lib/trainingGoals";
  import { roleEntries } from "$lib/roleGates";
  import { BRIEF_PARAMS, programHref, readBriefLink, type BriefLink } from "$lib/planRoutes";
  import { api } from "$lib/api";
  import type {
    ChatMessageDto,
    ClientDto,
    CoachingRuleDto,
    ExerciseDto,
    GenerationDto,
    InstructionTemplateDto,
    LlmNoteDto,
    LlmVerdictDto,
    NoteAnchorDto,
    PreferencesDto,
    ProgramDto,
    ProgramExampleDto,
    ProviderDto,
    SessionLogDto,
    SignalDto,
  } from "$lib/api/types";
  import {
    FEED_ONLY_KINDS,
    landingChips,
    localDateOf,
    landingGreeting,
    landingStarters,
    planIntent,
    planStage,
    planStartsLater,
    planThreadState,
    selectExamples,
    weekRangeLabel,
    type PlanIntent,
    type SignalProgram,
    type SlotChange,
    type WeeksChoice,
    blockLength,
  } from "@pt/shared";
  import {
    applyChatTurn,
    findBuildingChild,
    fmtElapsed,
    renderMarkdown,
    stripDraftNotice,
    submitBuild,
    submitChatTurn,
    versionRows,
    versionStamps,
    versionView,
    type VersionStamp as Stamp,
  } from "$lib/chatRefine";
  import { STARTERS, defaultBlockWeeks, generateSubtitle, ledgerRows, pendingProgram, recentLogCount, starterMode } from "$lib/generateForm";
  import { fmtWeightRound } from "$lib/units.svelte";
  import { isLivePending, latestValidatedDraft, revisionChain } from "$lib/generation";
  import { askNotifyPermission, generationWatch } from "$lib/draftWatch";
  import { DraftEditor } from "$lib/draftEditor.svelte";
  import { draftCheckSummary, draftSessionTags } from "$lib/draftReview";
  import { effectivePreferences } from "$lib/preferences";
  import { roleLabels } from "$lib/roleLabelStore.svelte";
  import { nextMonday } from "$lib/startDate";
  import { loadPlanBrief, loadPlanCanvas, loadPlanChat } from "$lib/pageLoads";
  import { handDraftKey } from "$lib/plan/handDraft";
  import { canRemember, chainTip, draftFollowUps, planTimeline, proposalStates, ruleLead, threadRules } from "$lib/plan/thread";
  import { activeRulesFor, ruleDecided, upsertRule } from "$lib/plan/rules";
  import { textAnchor } from "$lib/notes";
  import { briefAsk, briefCheck, briefDefaults, briefEvidence, briefGoalId, briefGoalName, briefPreview, briefSchemes, briefSetup, briefTemplates, fillPlan, periodContextLine, schemeAsk, sendBrief, upcomingWeek, weeksPhrase, type BriefScheme, type HandStart, type PlanBrief } from "$lib/plan/brief";
  import { planShell } from "$lib/plan/shell.svelte";
  import { planPin, type PlanPin as PlanPinState } from "$lib/plan/pin";
  import { memberPick, type ModelPick } from "$lib/plan/modelPick";
  import { clearDraft, readDraft, writeDraft } from "$lib/localDraft";
  import { liftFeedback } from "$lib/feedback/lift";
  import { anchorToast } from "$lib/toastAnchor";
  import Composer from "$lib/ui/Composer.svelte";
  import SuggestChips, { type SuggestChip } from "$lib/ui/SuggestChips.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Note from "$lib/ui/Note.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import Verdict from "$lib/components/Verdict.svelte";
  import ChatProposal from "$lib/components/ChatProposal.svelte";
  import VersionStamp from "$lib/components/VersionStamp.svelte";
  import DraftBanner from "$lib/components/DraftBanner.svelte";
  import ModelMenu, { modelName, strongerModel } from "$lib/components/plan/ModelMenu.svelte";
  import PlanPin from "$lib/components/plan/PlanPin.svelte";
  import ProgramsPicker from "$lib/components/plan/ProgramsPicker.svelte";
  import PlanLanding from "$lib/components/plan/PlanLanding.svelte";
  import PlanMemberSwitcher from "$lib/components/plan/PlanMemberSwitcher.svelte";
  import PlanSignals from "$lib/components/plan/PlanSignals.svelte";
  import BriefCard from "$lib/components/plan/BriefCard.svelte";
  import DraftCard from "$lib/components/plan/DraftCard.svelte";
  import PlanCanvas, { focusCanvasHead, focusCanvasHeadSoon } from "$lib/components/plan/PlanCanvas.svelte";
  import ReviewCard from "$lib/components/plan/ReviewCard.svelte";
  import ProgramPanel from "$lib/components/plan/ProgramPanel.svelte";
  import HandDraft from "$lib/components/plan/HandDraft.svelte";
  import HandTurn, { type HandCardDraft, type HandOutcome } from "$lib/components/plan/HandTurn.svelte";
  import { catalogPatternOf } from "$lib/examples";
  import StartDateDialog from "$lib/components/StartDateDialog.svelte";
  import LearnedRule from "$lib/components/LearnedRule.svelte";
  import NoteEditor from "$lib/components/NoteEditor.svelte";
  import SelectionNote from "$lib/components/SelectionNote.svelte";
  import ClientDeloadRule from "$lib/components/ClientDeloadRule.svelte";
  import LinkButton from "$lib/ui/LinkButton.svelte";
  import OverflowMenu, { type OverflowItem } from "$lib/ui/OverflowMenu.svelte";

  /**
   * One member's plan chat. The conversation is the member's one thread, shared with Draft chat
   * (`chat_messages`); New chat clears it as Draft chat's Clear does. A question goes to Q&A; a
   * request for a draft opens a brief card (block, week or fill), which Generate sends through
   * the existing draft endpoints. The draft lands whole (no streaming): a progress card with
   * elapsed time and Cancel, then the draft card, which opens the canvas beside the chat
   * (`?draft=<generationId>`, so a reload reopens it). With a draft open, messages go to the chat
   * turn on it: a change comes back as a proposal, Build makes the next version. Review & approve
   * brings up the review card in the chat (the canvas stays on the weeks): Reject, Save as draft,
   * or Approve and then Activate with the day Week 1 starts; each decision shows as a line in the
   * thread.
   */
  const shell = planShell();
  const id = $derived(page.params.clientId ?? "");
  const thread = $derived(shell.thread(id));
  const firstName = $derived(thread?.client.name.split(/\s+/)[0] ?? "this member");

  let loadedFor = $state<string | null>(null);
  let loadError = $state<string | null>(null);
  let messages = $state<ChatMessageDto[]>([]);
  let gens = $state<GenerationDto[]>([]);
  let providers = $state<ProviderDto[]>([]);
  let client = $state<ClientDto | null>(null);
  let current = $state<ProgramDto | null>(null);
  let programs = $state<ProgramDto[]>([]);
  let signals = $state<SignalDto[]>([]);
  let verdicts = $state<Record<string, LlmVerdictDto | null>>({});
  const loading = $derived(loadedFor !== id);

  let providerId = $state("");
  let model = $state("");
  let effort = $state("");

  let text = $state("");
  /** Members with a question in flight, by when it was sent: a switch mid-reply leaves the other member free. */
  let sendingAt = $state<Record<string, number>>({});
  const sending = $derived(id in sendingAt);
  const sentAt = $derived(sendingAt[id] ?? 0);
  let now = $state(Date.now());
  let sendError = $state<string | null>(null);
  let textarea = $state<HTMLTextAreaElement | null>(null);
  let scrollEl = $state<HTMLDivElement | null>(null);

  const rateable = (m: ChatMessageDto) => m.role === "assistant" && (m.kind === "chat" || m.kind === "proposal");

  /* ---------------- local turns: briefs and hand-built starts (browser only) ---------------- */

  /**
   * A turn kept in the browser until it becomes a generation: a brief card (with the request that
   * opened it), or a hand-built start that a later step builds. Per member, for this visit.
   */
  type BriefTurn = {
    type: "brief";
    id: string;
    clientId: string;
    at: string;
    prompt: string | null;
    brief: PlanBrief;
    state: "open" | "sending" | "sent" | "superseded";
    /** The generation the last Generate made. */
    generationId: string | null;
    /** Week mode: the week the request named, when it isn't the upcoming one. */
    asked: number | null;
    /** The goal it was sent with, by name: the locked card keeps it when the program's goal changes later. */
    sentGoal?: string | null;
    /** The brief as it opened (its inputs landed): differs once the trainer edits it (the leave guard). */
    baseline?: string;
  };
  type HandTurn = { type: "hand"; id: string; clientId: string; at: string; prompt: string; start: HandStart };
  /** The review card of a draft chain (keyed by its first version): it follows the chain's newest version. */
  type ReviewTurn = { type: "review"; id: string; clientId: string; at: string; rootId: string };
  type LocalTurn = BriefTurn | HandTurn | ReviewTurn;
  let turns = $state<LocalTurn[]>([]);
  const mine = $derived(turns.filter((t) => t.clientId === id));
  /** Per member: a draft decided in this visit keeps its chain (and the decision lines) in the thread from this time. */
  let keepFrom = $state<Record<string, string>>({});
  /** A brief sent before any message was stored: drafts from then on belong in the thread (a minute's slack for clock skew). */
  const since = $derived.by(() => {
    // A review card shows a draft already in the thread: it doesn't move the thread's start.
    const first = mine.find((t) => t.type !== "review");
    return [first ? new Date(Date.parse(first.at) - 60_000).toISOString() : null, keepFrom[id] ?? null].filter((x): x is string => !!x).sort()[0] ?? null;
  });

  /* ---------------- the brief's inputs (loaded when the first brief opens) ---------------- */

  let briefFor = $state<string | null>(null);
  /** The member whose inputs are loading: a switch mid-load starts the other member's own load. */
  let briefLoadingFor = $state<string | null>(null);
  let logs = $state<SessionLogDto[]>([]);
  let own = $state<InstructionTemplateDto[]>([]);
  let prefs = $state<PreferencesDto[]>([]);
  let examples = $state<ProgramExampleDto[]>([]);
  let lastChoice = $state<WeeksChoice>("same");
  let schemeList = $state<BriefScheme[]>([]);
  /** The trainer's training goals (the account's, not the member's): one list for the briefs, the hand draft and the program panel. */
  const goals = new GoalList(api);
  $effect(() => goals.watch());
  const roles = $derived(roleEntries(page.data.session));
  const templates = $derived(briefTemplates(own));
  /** The member's sessions a week and training days (read-only on a block brief), and today (its start date starts from it). */
  const profile = $derived({ sessionsPerWeek: client?.sessionsPerWeek ?? null, trainingDays: [...(client?.trainingDays ?? [])].sort((a, b) => a - b), today: localDateOf(Date.now()) });
  const learned = $derived(effectivePreferences(prefs, id));

  async function ensureBriefInputs(clientId: string) {
    if (briefFor === clientId || briefLoadingFor === clientId) return;
    briefLoadingFor = clientId;
    try {
      const res = await loadPlanBrief(api, clientId, goals);
      if (clientId !== id) return;
      logs = res.logs;
      own = res.templates;
      prefs = res.preferences;
      examples = res.examples;
      lastChoice = res.weeksChoice;
      schemeList = briefSchemes(res.schemes, res.hiddenPresets);
      briefFor = clientId;
    } catch (err) {
      if (clientId === id) sendError = (err as Error).message || "Couldn't load the brief's inputs";
    } finally {
      if (briefLoadingFor === clientId) briefLoadingFor = null;
    }
  }

  // An open brief whose inputs are another member's (a switch away and back): load this member's.
  $effect(() => {
    const clientId = id;
    if (briefFor === clientId || briefLoadingFor === clientId) return;
    if (!turns.some((t) => t.type === "brief" && t.clientId === clientId && t.state === "open")) return;
    untrack(() => void ensureBriefInputs(clientId));
  });

  /* ---------------- unsent text and the model pick ---------------- */

  /* Unsent text is kept per member (the same key as Draft chat: one conversation per member). */
  const textKey = (clientId: string) => `pt.chat.text.${clientId}`;
  /* The trainer's own model pick is remembered on this device, shared with Draft chat. */
  const PICK_KEY = "pt.chat.model";
  /** Member whose saved text is in the composer; guards saving under the wrong id mid-switch. */
  let textFor = $state("");

  $effect(() => {
    if (id === textFor) return;
    textFor = id;
    text = readDraft<string>(textKey(id))?.data ?? "";
    sendError = null;
  });

  $effect(() => {
    const t = text;
    if (!textFor || textFor !== id) return;
    if (t.trim()) writeDraft(textKey(id), t);
    else clearDraft(textKey(id));
  });

  /** The trainer's own pick (saved on the device); the pickers show it unless they follow a draft. */
  let ownPick: ModelPick = { providerId: "", model: "", effort: "" };
  function restorePick(list: ProviderDto[]) {
    const pick = readDraft<ModelPick>(PICK_KEY)?.data;
    const p = pick && list.find((x) => x.id === pick.providerId);
    ownPick = p
      ? { providerId: p.id, model: pick.model && p.models.includes(pick.model) ? pick.model : "", effort: pick.effort && p.effortLevels?.includes(pick.effort) ? pick.effort : "" }
      : { providerId: list.find((x) => x.configured)?.id ?? list[0]?.id ?? "", model: "", effort: "" };
    ({ providerId, model, effort } = ownPick);
  }
  /** The trainer picks in the menu: their own pick, saved on the device; a draft under review is theirs to pick for from now on. */
  function pickByHand(part: Partial<ModelPick>) {
    ({ providerId, model, effort } = { providerId, model, effort, ...part });
    ownPick = { providerId, model, effort };
    writeDraft<ModelPick>(PICK_KEY, ownPick);
    if (target) followed.set(target.id, null);
  }
  const providerLabel = (pid: string) => providers.find((p) => p.id === pid)?.label ?? pid;

  /* ---- the model pickers follow the draft under review, once per draft per visit (`memberPick`) ---- */
  /** Drafts the pickers followed on this visit: null once the trainer picked on it (their own pick shows). */
  const followed = new Map<string, ModelPick | null>();
  $effect(() => {
    const t = target;
    if (loading || !providers.length) return;
    untrack(() => {
      const r = memberPick(t, ownPick, followed, providers);
      if (r.follow) followed.set(r.follow.id, r.follow.pick);
      ({ providerId, model, effort } = r.pick);
    });
  });

  /* ---------------- load ---------------- */

  // Load (and reload on a member switch) the conversation, drafts, member and providers in one round.
  $effect(() => {
    const clientId = id;
    untrack(() => load(clientId));
  });

  async function load(clientId: string) {
    loadError = null;
    try {
      const res = await loadPlanChat(api, clientId);
      if (clientId !== id) return; // switched again meanwhile
      messages = res.messages;
      gens = res.generations;
      client = res.detail?.client ?? null;
      current = res.detail?.currentProgram ?? null;
      programs = res.detail?.programs ?? [];
      signals = res.notifications.filter((s) => s.clientId === clientId && !FEED_ONLY_KINDS.has(s.kind));
      rules = res.rules;
      view = null;
      draftWeekShown = null;
      if (!providers.length) {
        providers = res.providers;
        restorePick(res.providers);
      }
      loadedFor = clientId;
    } catch (err) {
      if (clientId !== id) return;
      loadError = (err as Error).message || "Couldn't load this conversation";
      loadedFor = clientId;
    }
  }

  /** Retry after a failed load: the skeleton shows while it reads again. */
  function retryLoad() {
    loadedFor = null;
    void load(id);
  }

  // Verdicts for the rateable replies, in one call per batch (never one per message).
  $effect(() => {
    const missing = messages.filter((m) => rateable(m) && !(m.id in verdicts)).map((m) => m.id);
    if (missing.length === 0) return;
    for (const mid of missing) verdicts[mid] = null;
    api
      .llmVerdicts(missing)
      .then((found) => {
        for (const v of found) verdicts[v.subjectId] = v;
      })
      .catch(() => {});
  });

  /* ---------------- learned rules, notes on replies ---------------- */

  /** The trainer's coaching rules (one list, read with the conversation). */
  let rules = $state<CoachingRuleDto[]>([]);
  /** Per member: rules learned or decided on this visit, which stay in the thread whatever became of them. */
  let rulesHere = $state<Record<string, string[]>>({});
  const hereSet = $derived(new Set(rulesHere[id] ?? []));
  const memberRules = $derived(activeRulesFor(rules, id));
  /** "Remember this for next time?" per built version's message. */
  let remember = $state<Record<string, { busy: boolean; error: string | null; asked: boolean }>>({});

  /** A rule learned or decided on this visit: its card stays in the thread whatever became of it. */
  function keepHere(clientId: string, rule: CoachingRuleDto) {
    ({ rules, here: rulesHere } = ruleDecided(rules, rulesHere, clientId, rule));
  }

  /**
   * One short line for screen readers. The thread's live region skips rule cards and note editors
   * (they would read out as whole forms), so what became of them is said here instead.
   */
  let said = $state("");
  function say(line: string) {
    said = "";
    void tick().then(() => (said = line));
  }

  /** Kept or dismissed in the thread: the card stays, and the change is said. */
  function ruleChanged(clientId: string, rule: CoachingRuleDto) {
    keepHere(clientId, rule);
    say(rule.status === "retired" ? "Rule dismissed." : rule.status === "active" ? `Rule kept for ${rule.clientId ? firstName : "all members"}.` : "Rule saved.");
  }

  /** A rule the AI just proposed: its card joins the thread, scrolled into view. */
  function ruleLearned(clientId: string, rule: CoachingRuleDto) {
    keepHere(clientId, rule);
    say("Rule suggested. Keep it for this member or all members, or dismiss it.");
    void tick().then(() => document.querySelector<HTMLElement>(`[data-rule="${rule.id}"]`)?.scrollIntoView({ block: "nearest" }));
  }

  async function rememberThis(m: ChatMessageDto) {
    if (!m.generationId) return;
    const clientId = id;
    remember[m.id] = { busy: true, error: null, asked: false };
    try {
      const rule = await api.extractChatRule({ generationId: m.generationId });
      remember[m.id] = { busy: false, error: null, asked: true };
      ruleLearned(clientId, rule);
      // The link is gone: focus the new card's heading.
      await tick();
      document.querySelector<HTMLElement>(`[data-rule="${rule.id}"] h3`)?.focus({ preventScroll: true });
    } catch (err) {
      remember[m.id] = { busy: false, error: (err as Error).message || "Could not learn from this", asked: false };
    }
  }

  /** The open note on a reply (one at a time): on a chat reply, or on the draft text a version came with. */
  let noteOn = $state<{ host: string; subjectKind: "chat_message" | "generation"; subjectId: string; anchor: NoteAnchorDto } | null>(null);

  /** "Note on this" on selected words: `m:<message id>` (a reply, or a built version's text) or `g:<draft id>` (a draft card's rationale). */
  function noteOnSelection(host: string, words: string) {
    const [kind, key] = [host.slice(0, 1), host.slice(2)];
    const m = kind === "m" ? messages.find((x) => x.id === key) : null;
    // A draft card's text is its newest version's: the key is the card's (it outlives a new version).
    const g = kind === "g" ? chainTip(gens, key) : null;
    const content = m ? (m.kind === "draft" ? stripDraftNotice(m.content) : m.content) : (g?.draft?.rationale ?? "");
    const anchor = textAnchor(content, words);
    if (!anchor || (!m && !g)) return;
    // Words about a version are a note on that version, so it can be applied to the draft.
    const onDraft = m ? (m.kind === "draft" && m.generationId ? m.generationId : null) : g!.id;
    noteOn = onDraft ? { host, subjectKind: "generation", subjectId: onDraft, anchor } : { host, subjectKind: "chat_message", subjectId: m!.id, anchor };
  }

  /** Apply to this draft: only a note on the newest version, while nothing else is changing it. */
  const noteApplies = $derived.by(
    () => !!noteOn && noteOn.subjectKind === "generation" && noteOn.subjectId === target?.id && target.status === "validated" && !busy && !editor.busy,
  );

  /** The note goes down the revision path: the next version opens in the canvas, its line in the thread. */
  async function applyNote(note: LlmNoteDto) {
    const clientId = id;
    const child = await api.applyNote(note.id);
    if (child.status !== "validated") throw new Error(child.error ?? `Revision ${child.status}`);
    if (clientId !== id) return;
    gens = [child, ...gens.filter((g) => g.id !== child.id)];
    view = null;
    void openDraft(child.id);
    void shell.refresh(clientId);
  }

  /** A rule edited, retired, added or deleted under a brief's Read rules: the list (and every card reading it) follows. */
  function ruleEdited(change: { rule: CoachingRuleDto } | { deleted: string }) {
    if ("deleted" in change) {
      rules = rules.filter((r) => r.id !== change.deleted);
      say("Rule deleted.");
      return;
    }
    rules = upsertRule(rules, change.rule);
    say(change.rule.status === "retired" ? "Rule retired. No draft gets it now." : "Rule saved.");
  }

  /** "Save note as template" on a brief: the trainer's own rule, added to the brief's chips. */
  async function saveTemplate(input: { name: string; content: string }) {
    const tpl = await api.createInstructionTemplate(input);
    own = [...own, tpl];
    return tpl;
  }

  /** Manage templates in a brief: an edit shows in every brief's chips at once. */
  async function editTemplate(tid: string, input: { name: string; content: string }) {
    const tpl = await api.updateInstructionTemplate(tid, input);
    own = own.map((t) => (t.id === tid ? tpl : t));
    say(`Template “${tpl.name}” saved.`);
  }
  /** A deleted template is off in every open brief; its baseline drops it too, so the leave guard sees no edit (a sent brief keeps what it sent). */
  async function deleteTemplate(tid: string) {
    const gone = own.find((t) => t.id === tid);
    await api.deleteInstructionTemplate(tid);
    own = own.filter((t) => t.id !== tid);
    for (const t of turns) {
      if (t.type !== "brief" || t.state !== "open") continue;
      t.brief.selected = t.brief.selected.filter((x) => x !== tid);
      if (t.baseline) {
        const base = JSON.parse(t.baseline) as PlanBrief;
        t.baseline = JSON.stringify({ ...base, selected: base.selected.filter((x) => x !== tid) });
      }
    }
    say(`Deleted the template “${gone?.name ?? ""}”. It is off in every brief.`);
  }

  /* ---- P9 items 16/23: leaving the chat page with an edited, unsent brief asks first ---- */
  /** An open brief the trainer changed and hasn't sent (any member: briefs live for this visit). */
  const briefEdited = () => turns.find((t): t is BriefTurn => t.type === "brief" && t.state === "open" && !!t.baseline && JSON.stringify(t.brief) !== t.baseline) ?? null;
  const briefGuard = createLeaveGuard({
    dirty: () => !!briefEdited(),
    // Another member's chat is the same page: the brief stays where it is.
    keeps: (to) => /^\/plan\/[^/]+\/?$/.test(appPath(to)),
    prompt: () => {
      const t = briefEdited();
      const who = shell.thread(t?.clientId)?.client.name.split(" ")[0] ?? firstName;
      return {
        title: "Leave with an unsent brief?",
        body: `Your changes to ${who}'s brief aren't sent. Leaving drops them; the chat and its drafts stay.`,
        leaveLabel: "Leave without sending",
      };
    },
  });

  /* ---------------- drafts: the canvas, the editor, builds ---------------- */

  /** From 921px the canvas sits beside the chat; below, it is a sheet over it. */
  const wide = new MediaQuery("min-width: 921px");
  /** The header has room for the Programs picker's word, not only its count. */
  const roomy = new MediaQuery("min-width: 521px");
  /** The narrowest phones: Programs moves into the header's ⋯ menu, so the first name fits. */
  const tiny = new MediaQuery("max-width: 359px");
  let programsOpen = $state(false);
  /** The chat column's width: beside an open canvas the header is narrow too, and Programs shrinks to its icon. */
  let talkW = $state(0);
  let catalogById = $state(new Map<string, ExerciseDto>());
  let catalogLoaded = false;
  /** Version shown in the canvas; null = the one in the URL (else the latest). */
  let view = $state<number | null>(null);
  let draftWeekShown = $state<number | null>(null);
  type Build = { messageId: string; parentGenerationId: string; startedAt: number; childId: string | null; cancelling: boolean };
  /** Builds running, per member: a build keeps going after a switch, but its pin, Cancel and canvas row stay in its member's chat. */
  let builds = $state<Record<string, Build>>({});
  /** This member's running build. */
  const building = $derived(builds[id] ?? null);
  let cancelling = $state<string | null>(null);

  /** The draft chat turns revise: the newest written AI draft. */
  const target = $derived(latestValidatedDraft(gens));
  const draftParam = $derived(page.url.searchParams.get("draft"));
  /** The chain the canvas shows: the newest written version of the linked draft's chain. */
  const tip = $derived(draftParam && !loading ? chainTip(gens, draftParam) : null);
  const chain = $derived(tip ? revisionChain(gens, tip.id) : []);
  const latest = $derived(chain.length);
  const linkedVersion = $derived(draftParam ? chain.findIndex((g) => g.id === draftParam) + 1 : 0);
  const shown = $derived(view !== null && view <= latest ? view : linkedVersion || latest);
  const vview = $derived(tip ? versionView(gens, tip.id, shown, catalogById, roleLabels.all, draftWeekShown) : null);
  const vrows = $derived(versionRows(chain));
  const stamps = $derived(versionStamps(messages, gens));
  const canvasOpen = $derived(!!vview);
  /** With the canvas open the header names the version in it ("Block draft v3 · not approved"), as a Build or hand edit moves it on. */
  const headerDetail = $derived(
    vview && thread
      ? planThreadState({ program: thread.program, generation: { kind: vview.generation.kind ?? "block", status: vview.generation.status, version: shown, createdAt: vview.generation.createdAt } }).detail
      : null,
  );
  const busy = $derived(sending || building !== null);
  /** Messages revise a draft only while the newest one (the draft chat turns revise) is open in the canvas. */
  const revising = $derived(canvasOpen && !!tip && tip.id === target?.id);

  /* ---------------- the program panel (`?program=<id>`) ---------------- */

  /** A saved program open in the canvas in place of a draft; its own panel, reload-safe. A draft in the URL wins, while it exists. */
  const programParam = $derived(loading || tip ? null : page.url.searchParams.get("program"));
  let programOpener: HTMLElement | null = null;
  /** "Open program": the program panel takes the canvas (a draft there closes). */
  async function showProgram(programId: string) {
    const at = document.activeElement;
    programOpener = at instanceof HTMLElement && at !== document.body ? at : null;
    const url = new URL(page.url);
    url.searchParams.delete("draft");
    // The hand draft gives way too: it is kept on this device, so nothing is lost.
    url.searchParams.delete("hand");
    url.searchParams.set("program", programId);
    await goto(url, { replaceState: true, noScroll: true, keepFocus: true });
    await tick();
    // The panel loads first (a Copy's or Save's button is gone by then): its head takes focus once it shows.
    focusCanvasHeadSoon("program-panel");
  }
  /** Close it (the panel asks first when it holds unsaved edits); focus goes back to its opener, else (opened from the URL) to the composer. */
  async function closeProgram() {
    const url = new URL(page.url);
    url.searchParams.delete("program");
    await goto(url, { replaceState: true, noScroll: true, keepFocus: true });
    if (page.url.searchParams.has("program")) return; // kept editing
    const back = programOpener;
    const was = programOpener?.dataset.open;
    programOpener = null;
    await tick();
    // A banner's Open program hides while its program is open: its new button takes the focus back.
    const el = back?.isConnected ? back : was ? document.querySelector<HTMLElement>(`[data-open="${CSS.escape(was)}"]`) : null;
    if (el?.getClientRects().length) el.focus();
    else textarea?.focus();
  }
  /** "Fill remaining weeks with AI" in the panel: the fill brief opens in the chat (a phone's sheet closes first, to show it). */
  async function fillFromProgram() {
    if (!wide.current) await closeProgram();
    if (!wide.current && programParam) return; // kept editing
    void openBrief(null, { mode: "fill", targetWeek: null, note: "" });
    await tick();
    const brief = [...document.querySelectorAll<HTMLElement>(".thread section.brief:not(.locked)")].at(-1);
    const head = brief?.querySelector<HTMLElement>("h3");
    if (!brief || !head) return;
    if (scrollEl) scrollEl.scrollTop += brief.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top - 8;
    head.tabIndex = -1;
    head.focus({ preventScroll: true });
  }
  /** Saved, re-dated or activated in the panel: the banners and the thread list follow. */
  function programChanged(p: ProgramDto) {
    programs = programs.some((x) => x.id === p.id) ? programs.map((x) => (x.id === p.id ? p : x)) : [p, ...programs];
    if (current?.id === p.id || p.status === "active") current = p;
    void shell.refresh(id);
  }

  /* ---------------- the hand-built draft (`?hand=blank|paste`) ---------------- */

  /** A draft built by hand in the canvas, kept on this device until it is saved; reload-safe. */
  /** Paste notes needs paste import (this account's features): off, every paste start opens a blank draft instead. */
  const pasteOn = $derived(featureOn(page.data.session, "imports"));
  /** "Remember this for next time?" asks the AI to write a rule: AI writing only. */
  const aiOn = $derived(featureOn(page.data.session, "aiDrafts"));
  const handParam = $derived.by(() => {
    const hand = loading ? null : (page.url.searchParams.get("hand") as "blank" | "paste" | null);
    return hand === "paste" && !pasteOn ? "blank" : hand;
  });
  let handScheme = $state<string | null>(null);
  let handOpener: HTMLElement | null = null;
  /** The hand draft as its chat cards show it (the canvas reports it), and what became of each card's draft. */
  let handInfo = $state<HandCardDraft | null>(null);
  let handOutcomes = $state<Record<string, HandOutcome>>({});
  /** Saved or thrown away: the member's open blank and paste cards say so; a later card starts afresh. */
  function settleHandCards(outcome: HandOutcome) {
    for (const t of turns) if (t.type === "hand" && t.clientId === id && (t.start === "blank" || t.start === "paste") && !handOutcomes[t.id]) handOutcomes[t.id] = outcome;
    handInfo = null;
  }
  /** A blank draft kept on this device from an earlier visit, offered on the landing. */
  let handKept = $state(false);
  $effect(() => {
    handKept = !!id && !handParam && !!readDraft(handDraftKey(id));
  });
  /** Open the hand draft in the canvas (a draft or program there closes); `scheme` starts a new blank one on it. */
  async function openHand(asked: "blank" | "paste", scheme: string | null = null) {
    const start = asked === "paste" && !pasteOn ? "blank" : asked;
    const at = document.activeElement;
    if (!(at instanceof HTMLElement && at.closest("#hand-draft"))) handOpener = at instanceof HTMLElement && at !== document.body ? at : null;
    handScheme = scheme;
    const url = new URL(page.url);
    url.searchParams.delete("draft");
    url.searchParams.delete("program");
    url.searchParams.set("hand", start);
    view = null;
    await goto(url, { replaceState: true, noScroll: true, keepFocus: true });
  }
  async function closeHand(to: string | null = null) {
    const url = new URL(page.url);
    url.searchParams.delete("hand");
    handScheme = null;
    if (to) url.searchParams.set("program", to);
    await goto(url, { replaceState: true, noScroll: true, keepFocus: true });
    const back = handOpener;
    handOpener = null;
    await tick();
    if (to) focusCanvasHeadSoon("program-panel");
    else if (back?.isConnected && back.getClientRects().length) back.focus();
    else textarea?.focus();
  }
  /** Saved: as a draft it opens in the program panel; with fill the AI writes the rest, its card in the chat. */
  function handSaved(p: ProgramDto, fill: number[] | null, savedFor: string) {
    // Saved after the trainer moved to another member: that member's list and thread pick it up there.
    if (savedFor !== id) return void shell.refresh(savedFor);
    settleHandCards({ saved: p });
    programs = [p, ...programs.filter((x) => x.id !== p.id)];
    void shell.refresh(id);
    if (!fill || !providerId) {
      if (fill) sendError = "No AI model is set up, so the draft is saved without the fill.";
      return void closeHand(p.id);
    }
    const weeks = fill;
    void closeHand();
    const clientId = id;
    sendError = null;
    askNotifyPermission();
    void launch(clientId, api.fillProgram({ clientId, programId: p.id, providerId, model: model || undefined, effort: effort || undefined }), weeks, {
      waiting: () => true,
      onrow: () => {},
      onfail: (message) => {
        if (clientId === id) sendError = message;
      },
    });
  }

  $effect(() => {
    shell.canvasOpen = canvasOpen || !!programParam || !!handParam;
    return () => (shell.canvasOpen = false);
  });

  // The canvas, the review card and an example copy read the catalogue (movement patterns, names), loaded the first time one shows.
  $effect(() => {
    if (!(canvasOpen || turns.some((t) => t.type === "review" || (t.type === "hand" && t.start === "example"))) || catalogLoaded) return;
    catalogLoaded = true;
    loadPlanCanvas(api)
      .then((list) => (catalogById = new Map(list.map((e) => [e.id, e]))))
      .catch(() => (catalogLoaded = false));
  });

  /** Hand edits on the latest version of the draft chat turns revise; other chains are read-only. */
  const editor = new DraftEditor({
    api,
    target: () => (busy || !tip || tip.id !== target?.id ? null : tip),
    lockReason: () =>
      tip?.status === "approved"
        ? "Approved drafts can't be edited. Draft again to change it."
        : tip?.status === "rejected"
          ? "Rejected drafts can't be edited. Draft again to change it."
          : sending
            ? "Editing pauses while the chat answers"
            : tip && tip.id !== target?.id
              ? "Only the newest draft can be edited"
              : null,
    onsaved: ({ generation, message, version }) => {
      gens = [generation, ...gens.filter((g) => g.id !== generation.id)];
      messages = messages.some((m) => m.id === message.id) ? messages.map((m) => (m.id === message.id ? message : m)) : [...messages, message];
      // Show the new version at once, so the canvas stays editable (and its cells mounted) while the URL catches up.
      view = version;
      void openDraft(generation.id).then(() => (view = null));
      void shell.refresh(id);
    },
    onplan: (generation) => {
      gens = [generation, ...gens];
      view = null;
      void openDraft(generation.id);
    },
  });

  /** What opened the canvas, so closing it puts focus back there. */
  let canvasOpener: HTMLElement | null = null;

  /** Open a draft in the canvas at the trainer's request: focus goes to its heading (or `focus`, a selector in it). */
  async function showDraft(genId: string, focus: string | null = null) {
    const at = document.activeElement;
    canvasOpener = at instanceof HTMLElement && at !== document.body ? at : null;
    await openDraft(genId);
    await tick();
    const el = focus ? document.querySelector<HTMLElement>(`#plan-canvas ${focus}`) : null;
    if (el) el.focus();
    else focusCanvasHead();
  }

  /**
   * Open (or move) the canvas onto a draft version; the URL keeps it across a reload. A draft takes
   * the canvas from the program panel, which asks first when it holds unsaved edits (its leave guard).
   */
  async function openDraft(genId: string | null) {
    const url = new URL(page.url);
    if (genId || url.searchParams.has("draft")) url.searchParams.delete("program");
    // A draft takes the canvas from the hand draft too (kept on this device, so nothing is lost).
    if (genId) url.searchParams.delete("hand");
    if (genId) url.searchParams.set("draft", genId);
    else url.searchParams.delete("draft");
    if (url.search === page.url.search) return;
    await goto(url, { replaceState: true, noScroll: true, keepFocus: true });
  }

  /** Close the canvas; focus goes back to what opened it unless `refocus` is off (the caller moves it). */
  function closeCanvas(refocus = true) {
    view = null;
    editor.setSelecting(false);
    const back = canvasOpener;
    canvasOpener = null;
    // Focus goes back to what opened the canvas, else to Show draft in the header.
    void openDraft(null)
      .then(() => tick())
      .then(() => {
        if (!refocus) return;
        const el = back?.isConnected && back.getClientRects().length ? back : document.querySelector<HTMLElement>(".plan-head .draft-toggle");
        el?.focus();
      });
  }

  /** The draft's card took over from the brief (Generate unmounts its button): focus goes there, unless the trainer moved on. */
  function focusDraftCard(genId: string) {
    const at = document.activeElement;
    if (at && at !== document.body && at.isConnected && !at.closest("section.brief")) return;
    void tick().then(() => document.querySelector<HTMLElement>(`[data-gen="${genId}"] .dcard`)?.focus());
  }

  function pickVersion(v: number) {
    view = null;
    const g = chain[v - 1];
    if (g) void openDraft(g.id);
  }

  // Elapsed time on the thinking row and a running build.
  $effect(() => {
    if (!sending && !building) return;
    now = Date.now();
    const t = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(t);
  });

  /** Running drafts this page didn't start (a reload, another tab): wait on the app's one poll. */
  const following = new Set<string>();
  $effect(() => {
    for (const g of gens) {
      if (!isLivePending(g) || following.has(g.id) || g.parentGenerationId) continue;
      following.add(g.id);
      const clientId = g.clientId;
      void generationWatch.follow(g.id, { clientId, clientName: thread?.client.name ?? "", href: `/plan/${clientId}`, linkDraft: true }).then((row) => {
        following.delete(g.id);
        if (row && clientId === id) settle(row);
      });
    }
  });

  /** A draft settled: put the row in place; a written draft opens in the canvas. */
  function settle(row: GenerationDto, open = false) {
    gens = gens.some((g) => g.id === row.id) ? gens.map((g) => (g.id === row.id ? row : g)) : [row, ...gens];
    const turn = turns.find((t): t is BriefTurn => t.type === "brief" && t.generationId === row.id);
    if (turn && row.status === "cancelled") turn.state = "open";
    if (row.status === "cancelled" && !row.parentGenerationId) cancelledHere[row.clientId] = row.id;
    // A phone keeps the chat and the card: the header's Draft toggle opens the sheet.
    // A program open beside the chat stays: the draft waits on its card and the pin.
    if (row.status === "validated" && open && wide.current && !programParam) void openDraft(row.id);
    void shell.refresh(row.clientId);
  }

  /* ---------------- briefs ---------------- */

  const liveProgram = $derived(current?.status === "active" ? current : null);
  /** The live program's length and today's block week: a week brief drafts the week after it. */
  const liveWeeks = $derived(liveProgram ? { plannedWeeks: liveProgram.weeks.length, currentWeek: thread?.program?.week ?? 1 } : null);
  const fill = $derived(fillPlan(liveProgram, logs));
  const pending = $derived(pendingProgram(gens, programs));
  const matched = $derived(
    client
      ? selectExamples(examples, { goals: client.goals ?? null, daysPerWeek: client.sessionsPerWeek ?? null, level: client.experience ?? null }, { excludeProgramId: current?.id ?? null, limit: 2 }).map((e) => e.program.name)
      : [],
  );

  function checkOf(t: BriefTurn) {
    return briefCheck(t.brief, { templates, providerId, fill: t.brief.mode === "fill" ? fill : null, setup: briefSetup(t.brief, schemeList) });
  }

  function ledgerOf(t: BriefTurn) {
    if (!client || briefFor !== id) return null;
    const weekMode = t.brief.mode === "week" ? t.brief.targetWeek : null;
    return ledgerRows({
      clientId: id,
      client,
      current,
      pending,
      weekMode,
      plannedWeeks: (current && blockLength(current)) || 4,
      recentLogs: recentLogCount(logs),
      periodContext: periodContextLine(current, logs, weekMode),
      templates: checkOf(t).rules,
      learned,
      matchedExamples: matched,
      goal: briefGoalName(t.brief, current, goals.list),
      // plan chat only: the program opens here, never on the old program page
      programLink: (p) => programHref(planChatModeOf(page.data.session), p),
    });
  }

  function leadOf(t: BriefTurn): string {
    const b = t.brief;
    const plannedWeeks = (current && blockLength(current)) || 4;
    if (b.mode === "fill") {
      return fill.writes.length
        ? `Writes ${firstName}'s ${weekRangeLabel(fill.writes)} in full from ${weekRangeLabel(fill.kept) || "the block plan"}, following the block plan.`
        : "Every week is yours or logged: nothing left to fill.";
    }
    return generateSubtitle({ firstName, current, weekMode: b.mode === "week" ? b.targetWeek : null, plannedWeeks, recentLogs: recentLogCount(logs) });
  }

  function sourceOf(t: BriefTurn): string {
    if (t.brief.mode !== "block") return liveProgram ? `adds to ${liveProgram.name} · live` : "";
    return current ? "from the logs" : "from the intake";
  }

  /** Open a brief card for a "plan this" request (or a training signal). Older open briefs are replaced. */
  async function openBrief(prompt: string | null, ask: { mode: PlanBrief["mode"]; targetWeek: number | null; note: string; templateHint?: string | null; asked?: number }) {
    const clientId = id;
    // A week brief drafts the upcoming week only (the API refuses any other); the week asked for stays, to say so.
    const asked = ask.mode === "week" ? (ask.asked ?? ask.targetWeek) : null;
    if (ask.mode === "week") ask = { ...ask, targetWeek: liveWeeks ? upcomingWeek(liveWeeks) : null };
    for (const t of turns) if (t.type === "brief" && t.clientId === clientId && t.state === "open") t.state = "superseded";
    const turn: BriefTurn = {
      type: "brief",
      id: `brief-${Date.now()}`,
      clientId,
      at: new Date().toISOString(),
      prompt,
      brief: briefDefaults({ mode: ask.mode, current: ask.mode === "block" ? current : liveProgram, lastChoice, templates, note: ask.note, templateHint: ask.templateHint, targetWeek: ask.targetWeek, profile }),
      state: "open",
      generationId: null,
      asked,
    };
    turns = [...turns, turn];
    if (prompt && text.trim() === prompt.trim()) text = "";
    // P9 item 24: focus lands on the new brief's heading (the composer gave it up), so a keyboard or screen reader starts there.
    void tick().then(() => document.querySelector<HTMLElement>(`[data-brief="${turn.id}"] h3`)?.focus({ preventScroll: true }));
    await ensureBriefInputs(clientId);
    // The inputs landed: Weeks and the hinted rule start from them, unless the trainer already changed them.
    const live = turns.find((t) => t.id === turn.id);
    if (live?.type === "brief" && live.state === "open") {
      const fresh = briefDefaults({ mode: ask.mode, current: ask.mode === "block" ? current : liveProgram, lastChoice, templates, note: ask.note, templateHint: ask.templateHint, targetWeek: ask.targetWeek, profile });
      if (live.brief.choice === turn.brief.choice) live.brief.choice = fresh.choice;
      if (live.brief.selected.length === 0) live.brief.selected = fresh.selected;
      live.baseline = JSON.stringify(live.brief);
    }
  }

  /** Generate: send the brief; the draft card shows progress until the draft lands. */
  /** `over`: the model for this send only (Retry with a stronger model); the picker keeps its own. */
  type ModelOver = { providerId: string; model: string };
  async function go(turnId: string, over: ModelOver | null = null) {
    const turn = turns.find((t): t is BriefTurn => t.type === "brief" && t.id === turnId);
    if (!turn || turn.state === "sending") return;
    const check = checkOf(turn);
    if (check.blocked) return;
    const clientId = turn.clientId;
    sendError = null;
    delete cancelledHere[clientId];
    turn.state = "sending";
    turn.sentGoal = briefGoalName(turn.brief, turn.brief.mode === "block" ? current : liveProgram, goals.list);
    const cells = turn.brief.mode === "block" ? Array.from({ length: turn.brief.weeks }, (_, i) => i + 1) : turn.brief.mode === "week" ? [turn.brief.targetWeek ?? 0] : [...fill.writes];
    askNotifyPermission();
    let request: Promise<GenerationDto>;
    try {
      request = sendBrief(api, turn.brief, { clientId, current: turn.brief.mode === "block" ? current : liveProgram, check, model: over ? { ...over, effort } : { providerId, model, effort } });
    } catch (err) {
      turn.state = "open";
      sendError = (err as Error).message;
      return;
    }
    await launch(clientId, request, cells, {
      waiting: () => turn.state === "sending",
      onrow: (row) => {
        turn.generationId = row.id;
        turn.state = row.status === "cancelled" ? "open" : "sent";
      },
      onfail: (message) => {
        turn.state = "open";
        if (clientId === id) sendError = message;
      },
    });
  }

  /** Draft card cells per draft: the weeks its brief writes, known before the draft lands (a retry's card keeps its own). */
  let cellsByGen = $state<Record<string, number[]>>({});

  /**
   * Follow a sent draft request: its card shows as soon as its row exists (the row is written a
   * moment after the request starts), then the draft settles in place. A dropped request finds the
   * row it made, as Generate does.
   */
  async function launch(
    clientId: string,
    request: Promise<GenerationDto>,
    cells: number[],
    hooks: { waiting: () => boolean; onrow: (row: GenerationDto) => void; onfail: (message: string) => void },
  ) {
    const startedAt = Date.now();
    // Rows this page already knew aren't this request's; the slack covers clock skew, as `since` does.
    const known = new Set(clientId === id ? gens.map((g) => g.id) : []);
    const mineRow = (g: GenerationDto) => !known.has(g.id) && !g.parentGenerationId && Date.parse(g.createdAt) >= startedAt - 60_000;
    let claimed = false;
    const claim = (row: GenerationDto) => {
      cellsByGen[row.id] ??= cells;
      hooks.onrow(row);
      if (claimed) return;
      claimed = true;
      if (clientId === id) {
        gens = [row, ...gens.filter((g) => g.id !== row.id)];
        focusDraftCard(row.id);
      }
      // The sidebar row reads "writing…" while it runs.
      void shell.refresh(clientId);
    };
    const held = generationWatch.watch(request, { clientId, clientName: thread?.client.name ?? "", href: `/plan/${clientId}`, linkDraft: true });
    void (async () => {
      for (let i = 0; i < 6 && !claimed && hooks.waiting(); i++) {
        await new Promise((r) => setTimeout(r, i === 0 ? 400 : 1000));
        try {
          const row = (await api.generations(clientId)).find((g) => g.status === "pending" && mineRow(g));
          if (row && !claimed && hooks.waiting()) claim(row);
        } catch {
          // the held request reports real failures
        }
      }
    })();
    try {
      const row = await held;
      claim(row);
      if (clientId === id) settle(row, true);
    } catch (err) {
      try {
        const row = (await api.generations(clientId)).find(mineRow) ?? null;
        if (row) {
          claim(row);
          return;
        }
      } catch {
        // fall through to the error below
      }
      hooks.onfail((err as Error).message || "The draft didn't start");
    }
  }

  async function cancelDraft(g: GenerationDto) {
    if (cancelling) return;
    cancelling = g.id;
    try {
      const row = await api.cancelGeneration(g.id);
      settle(row);
    } catch (err) {
      sendError = (err as Error).message || "Couldn't cancel";
    } finally {
      cancelling = null;
    }
  }

  /** Try again: re-send the brief that made this draft (as it stands), else the instructions it was sent with. */
  let retrying = false;
  async function retry(g: GenerationDto, over: ModelOver | null = null) {
    if (retrying) return;
    const turn = turns.find((t): t is BriefTurn => t.type === "brief" && t.generationId === g.id);
    // Its goal may have been archived since: the block then takes the program's (`retryGoal`).
    if (turn ? turn.brief.goalId : g.goalId) {
      const clientId = id;
      retrying = true;
      await goals.refresh();
      retrying = false;
      if (clientId !== id) return;
    }
    if (turn) {
      turn.brief.goalId = retryGoal(goals.list, turn.brief.goalId);
      turn.state = "open";
      void go(turn.id, over);
    } else {
      void retryStored(g, over);
    }
  }

  /** Try again after a reload (or on an older failed card): the same kind of draft, from the instructions it was sent with. */
  async function retryStored(g: GenerationDto, over: ModelOver | null = null) {
    if (!providerId && !over) {
      sendError = "No AI model is set up.";
      return;
    }
    const clientId = id;
    sendError = null;
    askNotifyPermission();
    const m = { providerId: over?.providerId ?? providerId, model: (over?.model ?? model) || undefined, effort: effort || undefined, instructions: g.instructions ?? undefined };
    const weeks = cellsByGen[g.id];
    let request: Promise<GenerationDto>;
    if (g.kind === "fill") {
      if (!g.basedOnProgramId) return changeBrief(g);
      request = api.fillProgram({ clientId, programId: g.basedOnProgramId, ...m });
    } else if (g.kind === "week") {
      request = api.generate({ clientId, basedOnProgramId: g.basedOnProgramId, targetWeek: g.targetWeek ?? undefined, ...m });
    } else {
      request = api.generate({ clientId, basedOnProgramId: g.basedOnProgramId, plannedWeeks: weeks?.length || defaultBlockWeeks(current), direction: g.direction ?? undefined, goalId: retryGoal(goals.list, g.goalId), ...m });
    }
    const cells = weeks ?? (g.kind === "week" && g.targetWeek ? [g.targetWeek] : g.kind === "fill" ? [...fill.writes] : []);
    await launch(clientId, request, cells, {
      waiting: () => true,
      onrow: () => {},
      onfail: (message) => {
        if (clientId === id) sendError = message;
      },
    });
  }

  /** Change the brief: reopen the one that made this draft, else open a fresh one of its kind. */
  function changeBrief(g: GenerationDto) {
    const turn = turns.find((t): t is BriefTurn => t.type === "brief" && t.generationId === g.id);
    if (turn) {
      for (const t of turns) if (t.type === "brief" && t.clientId === turn.clientId && t.state === "open") t.state = "superseded";
      turn.state = "open";
      return;
    }
    void openBrief(null, { mode: g.kind === "week" ? "week" : g.kind === "fill" ? "fill" : "block", targetWeek: g.targetWeek, note: "" });
  }

  /* ---------------- sending a message ---------------- */

  /**
   * Send: with the newest draft open in the canvas, every message goes to the chat turn on it (a
   * question gets an answer, a change a proposal). Otherwise a question goes to Q&A and a request
   * for a draft opens a brief, which offers "Change this draft instead" when a draft exists.
   */
  function send(input: string, intent: PlanIntent = planIntent(input)) {
    const message = input.trim();
    if (!message || sending) return;
    if (revising) void ask(message, target);
    else if (intent === "ask" && !schemeAsk(message)) void ask(message);
    else plan(message);
  }

  /** "Change this draft instead": a brief's one-tap switch sends its words as a change to the newest draft. */
  function reviseInstead(turnId: string) {
    const turn = turns.find((t) => t.id === turnId);
    if (!turn || turn.type === "review" || !turn.prompt || !target) return;
    turns = turns.filter((t) => t.id !== turnId);
    void openDraft(target.id);
    void ask(turn.prompt, target);
  }

  /** A "plan this" request: a brief, or the hand-built start it names (a later step). */
  function plan(message: string) {
    const a = briefAsk(message, liveWeeks);
    if (a.kind === "hand") {
      turns = [...turns, { type: "hand", id: `hand-${Date.now()}`, clientId: id, at: new Date().toISOString(), prompt: message, start: a.start }];
      if (text.trim() === message) text = "";
      // Beside the chat it opens at once; on a phone the reply's card opens it, as the mock does.
      if ((a.start === "blank" || a.start === "paste") && !matchMedia("(max-width: 920px)").matches) void openHand(a.start);
      return;
    }
    void openBrief(message, a);
  }

  async function ask(message: string, on: GenerationDto | null = null) {
    if (!providerId) {
      sendError = "No AI model is set up.";
      return;
    }
    sendError = null;
    const clientId = id;
    const optimistic: ChatMessageDto = {
      id: `pending-${Date.now()}`,
      role: "trainer",
      kind: on ? "revision" : "chat",
      content: message,
      generationId: null,
      createdAt: new Date().toISOString(),
    };
    messages = [...messages, optimistic];
    if (text.trim() === message) text = "";
    sendingAt[clientId] = Date.now();
    try {
      const res = await submitChatTurn(api, {
        clientId,
        target: on,
        message,
        providerId: providerId || undefined,
        model: model || undefined,
        effort: effort || undefined,
      });
      // The thread row moves on whichever member is open now; the reply itself shows on their page.
      void shell.refresh(clientId);
      if (clientId !== id) return;
      ({ messages, gens } = applyChatTurn({ messages: messages.filter((m) => m.id !== optimistic.id), gens }, res));
      lastAsk = on ? null : { clientId, text: message, after: res.messages[res.messages.length - 1]?.id ?? null };
    } catch (err) {
      if (clientId !== id) {
        // Switched away meanwhile: keep the words as that member's unsent text, unless they typed more since.
        if (!readDraft<string>(textKey(clientId))?.data?.trim()) writeDraft(textKey(clientId), message);
        return;
      }
      messages = messages.filter((m) => m.id !== optimistic.id);
      if (!text.trim()) text = message;
      sendError = (err as Error).message || "Send failed";
    } finally {
      delete sendingAt[clientId];
      if (clientId === id) tick().then(() => textarea?.focus());
    }
  }

  /** The last plain question sent from here, so its answer offers "Draft instead". */
  let lastAsk = $state<{ clientId: string; text: string; after: string | null } | null>(null);

  /** "Just ask": a brief or hand start's one-tap switch sends the same words as a question. */
  function justAsk(turnId: string) {
    const turn = turns.find((t) => t.id === turnId);
    if (!turn || turn.type === "review" || !turn.prompt) return;
    turns = turns.filter((t) => t.id !== turnId);
    void ask(turn.prompt);
  }

  /** "Draft instead": the answer's one-tap switch opens a brief from the same words. */
  function draftInstead() {
    if (!lastAsk) return;
    const words = lastAsk.text;
    lastAsk = null;
    plan(words);
  }

  /* ---------------- proposals and builds (as Draft chat) ---------------- */

  const states = $derived(proposalStates(messages, target?.id ?? null, building?.messageId ?? null));
  const tagsFor = (genId: string | null | undefined) => draftSessionTags(gens.find((g) => g.id === genId)?.draft?.weeks[0]?.sessions ?? []);
  const nextVersion = (parentId: string) => revisionChain(gens, parentId).length + 1;

  async function build(m: ChatMessageDto) {
    if (!m.proposal || busy) return;
    sendError = null;
    const clientId = id;
    const parentGenerationId = m.proposal.parentGenerationId;
    builds[clientId] = { messageId: m.id, parentGenerationId, startedAt: Date.now(), childId: null, cancelling: false };
    /** This build, while it is still the member's (not one started after it). */
    const mine = () => (builds[clientId]?.messageId === m.id ? builds[clientId] : null);
    void openDraft(parentGenerationId);
    const poll = setInterval(async () => {
      try {
        const child = findBuildingChild(await api.generations(clientId), parentGenerationId);
        const b = mine();
        if (child && b) b.childId = child.id;
      } catch {
        // polling is best-effort; the build request reports real failures
      }
    }, 3000);
    try {
      const req = submitBuild(api, { messageId: m.id, providerId: providerId || undefined, model: model || undefined, effort: effort || undefined });
      askNotifyPermission();
      generationWatch.watch(req.then((r) => r.generation), { clientId, clientName: thread?.client.name ?? "", href: `/plan/${clientId}`, linkDraft: true }).catch(() => {});
      const res = await req;
      if (clientId !== id) return;
      ({ messages, gens } = applyChatTurn({ messages, gens }, res));
      [messages, gens] = await Promise.all([api.chatMessages(clientId), api.generations(clientId)]);
      view = null;
      if (res.generation) void openDraft(res.generation.id);
      void shell.refresh(clientId);
    } catch (err) {
      if (clientId === id) sendError = (err as Error).message || "Build failed";
    } finally {
      clearInterval(poll);
      if (mine()) delete builds[clientId];
    }
  }

  /** Cancel this member's build: one request, however often it is pressed ("Cancelling…" until the build ends). */
  async function cancelBuild() {
    const clientId = id;
    const b = builds[clientId];
    if (!b || b.cancelling) return;
    if (!b.childId) {
      sendError = "Still starting. Try Cancel again in a few seconds.";
      return;
    }
    const messageId = b.messageId;
    b.cancelling = true;
    try {
      await api.cancelGeneration(b.childId);
    } catch (err) {
      const still = builds[clientId];
      if (still?.messageId === messageId) still.cancelling = false;
      if (clientId === id) sendError = (err as Error).message;
    }
  }

  /** Not this: the proposal stays unbuilt (for this visit; nothing is stored) and the composer takes focus for what to do instead. */
  let dismissed = $state<Record<string, true>>({});
  function dismiss(m: ChatMessageDto) {
    dismissed[m.id] = true;
    void tick().then(() => textarea?.focus());
  }

  /** Adjust: put the request that produced this proposal back in the composer. */
  function adjust(m: ChatMessageDto) {
    void api.recordLlmSignal({ subjectKind: "chat_message", subjectId: m.id, signal: "proposal_adjusted" }).catch(() => {});
    const i = messages.findIndex((x) => x.id === m.id);
    for (let j = i - 1; j >= 0; j--) {
      if (messages[j].role === "trainer") {
        text = messages[j].content;
        break;
      }
    }
    textarea?.focus();
  }

  /** A change row in a version stamp: show that version and point at the row. */
  async function pickChange(c: SlotChange, s: Stamp) {
    await openDraft(s.generationId);
    view = null;
    if (c.week != null) draftWeekShown = c.week;
    await tick();
    const day = document.querySelector<HTMLElement>(`#plan-canvas .session-slot[data-day="${c.day}"]`);
    const row = c.afterSlot != null ? day?.querySelector<HTMLElement>(`.exrow[data-slot="${c.afterSlot}"]`) : null;
    const el = row ?? day;
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (row) {
      row.classList.add("flash");
      setTimeout(() => row.classList.remove("flash"), 1600);
    }
  }

  /* ---------------- review, approve, reject, activate ---------------- */

  let approving = $state(false);
  /** Why the last approve or reject was refused, for that version only. */
  let decideError = $state<{ id: string; message: string } | null>(null);
  let rejecting = $state(false);
  /** The approved program the start dialog is open for. */
  let startFor = $state<ProgramDto | null>(null);
  /** A review card is on screen (the "waiting for your review" pin folds away, giving a phone's review room). */
  let reviewsOnScreen = $state<Record<string, boolean>>({});
  const reviewOnScreen = $derived(Object.values(reviewsOnScreen).some(Boolean));
  /** The canvas, for the review card's Compare. */
  let canvasEl = $state<ReturnType<typeof PlanCanvas> | null>(null);
  /** The dialog stays mounted after it closes (it hands focus back as it closes). */
  let dialogProgram = $state<ProgramDto | null>(null);
  $effect(() => {
    if (startFor) dialogProgram = startFor;
  });
  let activating = $state(false);
  /** Per draft chain (its first version's id): the review card's "Plans to start". */
  let plannedStart = $state<Record<string, string>>({});
  /** The canvas's Plan tab or week (the review card's links switch it). */
  let canvasTab = $state<"week" | "plan">("week");

  /** The program the canvas's chain was approved into (the live program, for a week or fill). */
  const tipProgram = $derived(tip?.approvedProgramId ? (programs.find((p) => p.id === tip.approvedProgramId) ?? null) : null);
  const tipChecks = $derived(
    tip?.draft && client ? draftCheckSummary(tip.draft, client.sessionsPerWeek, catalogById, client, tip.kind === "block") : { warn: 0, firstWeek: null },
  );
  /** A week or fill writes into the live program: it is applied, never "live" (the program already was). */
  const decision = $derived<{ status: "approved" | "live" | "rejected" | "applied"; programHref: string | null; written?: string } | null>(
    !tip
      ? null
      : tip.status === "rejected"
        ? { status: "rejected", programHref: null }
        : tip.status === "approved" && tipProgram && tip.kind !== "block"
          ? {
              status: "applied",
              programHref: `/plan/${id}?program=${tipProgram.id}`,
              written: `${tip.kind === "fill" ? weekRangeLabel(tip.draft?.weeks.filter((w) => !w.locked).map((w) => w.week) ?? []) : `Week ${tip.targetWeek ?? ""}`} written into “${tipProgram.name}”`,
            }
          : tip.status === "approved" && tipProgram
            ? { status: tipProgram.status === "active" ? "live" : "approved", programHref: `/plan/${id}?program=${tipProgram.id}` }
            : null,
  );

  const rootOf = (genId: string) => revisionChain(gens, genId)[0]?.id ?? genId;
  /** The goal a draft's block takes, by name; a week's or fill's is its program's. */
  function goalNameOf(g: GenerationDto, basis: ProgramDto | null, made: ProgramDto | null): string | null {
    if (made) return made.goalName ?? null;
    if (g.kind !== "block") return basis?.goalName ?? null;
    if (!g.goalId) return null;
    return goals.nameOf(g.goalId) ?? programs.find((p) => p.goalId === g.goalId)?.goalName ?? null;
  }
  // A review opened before any brief (a reload): a goal no program of the member's names needs the list, once.
  $effect(() => {
    if (goals.list) return;
    const unnamed = turns.some((t) => {
      const g = t.type === "review" ? chainTip(gens, t.rootId) : null;
      return g?.kind === "block" && !!g.goalId && !programs.some((p) => p.goalId === g.goalId);
    });
    if (unnamed) void goals.ensure();
  });
  const programOf = (g: GenerationDto | null) => (g?.approvedProgramId ? (programs.find((p) => p.id === g.approvedProgramId) ?? null) : null);

  /**
   * Review & approve: the chain's review card in the chat (added once, at the end of the thread),
   * scrolled to and focused. From 921px the draft stays open beside it, on the week with the first
   * check; on a phone the sheet closes so the card shows.
   */
  async function openReview(genId: string | null = tip?.id ?? null) {
    if (!genId) return;
    const clientId = id;
    const rootId = rootOf(genId);
    const g = chainTip(gens, genId);
    if (!g?.draft) return;
    if (!turns.some((t) => t.type === "review" && t.clientId === clientId && t.rootId === rootId)) {
      // A block brief's Starts carries over to Plans to start.
      const briefTurn = turns.find((t): t is BriefTurn => t.type === "brief" && t.generationId === rootId && t.brief.mode === "block");
      plannedStart[rootId] ??= briefTurn?.brief.startsOn || nextMonday(localDateOf(Date.now()));
      turns = [...turns, { type: "review", id: `review-${rootId}`, clientId, at: new Date().toISOString(), rootId }];
    }
    if (wide.current) {
      const first = client ? draftCheckSummary(g.draft, client.sessionsPerWeek, catalogById, client, g.kind === "block").firstWeek : null;
      if (first !== null && tip?.id !== g.id) draftWeekShown = first;
      if (tip?.id !== g.id) await openDraft(g.id);
    } else if (canvasOpen) {
      closeCanvas(false);
    }
    await tick();
    // After the thread's own scroll to its newest line: the card's top comes into view.
    requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>(`[data-review="${rootId}"]`);
      if (!card) return;
      // Only the thread scrolls (scrollIntoView would move the page under the header too).
      if (scrollEl) {
        const top = card.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop - 8;
        scrollEl.scrollTo({ top, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }
      card.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
    });
  }

  /** The review card's links: the canvas on that chain's newest version, at a week or on the Plan tab. */
  function canvasAt(g: GenerationDto, week: number | null, plan = false) {
    canvasTab = plan ? "plan" : "week";
    if (week !== null) draftWeekShown = week;
    view = null;
    void showDraft(g.id, plan ? "#ptab" : week !== null ? `#wtab-${week}` : null);
  }

  /**
   * After a decision the button pressed is gone (Approve, Reject draft, Activate): focus goes to the
   * next step, `act`, in that chain's review card, else the canvas foot, else the banner. Only when
   * focus was lost or is still on the decision, never when the trainer has moved on.
   */
  async function focusNext(rootId: string, act: "activate" | "open" | "again") {
    await tick();
    const at = document.activeElement;
    const card = document.querySelector<HTMLElement>(`[data-review="${rootId}"]`);
    if (at && at !== document.body && at.isConnected && !card?.contains(at) && !at.closest("#plan-canvas, .pin")) return;
    const el =
      card?.querySelector<HTMLElement>(`[data-act="${act}"]`) ??
      document.querySelector<HTMLElement>(`#plan-canvas [data-act="${act}"]`) ??
      document.querySelector<HTMLElement>(`.pin [data-act="${act}"]`);
    el?.focus();
  }

  /** A draft decided here keeps its chain in the thread, even with no message before it. */
  function keepChain(clientId: string, g: GenerationDto) {
    const root = revisionChain(gens, g.id)[0] ?? g;
    const from = new Date(Date.parse(root.createdAt) - 60_000).toISOString();
    if (!keepFrom[clientId] || from < keepFrom[clientId]) keepFrom[clientId] = from;
  }

  /** Approve; with `startsOn` (a block's "Plans to start") it goes live on that date too. Without, it stays a draft program. */
  async function approve(g: GenerationDto | null = tip, startsOn: string | null = null) {
    if (!g || approving || rejecting) return;
    const clientId = id;
    approving = true;
    decideError = null;
    try {
      const p = await api.approveGeneration(g.id);
      if (clientId !== id) return;
      keepChain(clientId, g);
      programs = [p, ...programs.filter((x) => x.id !== p.id)];
      gens = gens.map((x) => (x.id === g.id ? { ...x, status: "approved", approvedProgramId: p.id } : x));
      // A week or fill was written into the live program: it is the new version of it.
      if (g.kind !== "block" && current?.id === p.id) current = p;
      void shell.refresh(clientId);
      if (g.kind === "block" && startsOn && p.status === "draft") {
        approving = false;
        // Approved but not live: the card says so, with why and its Activate now.
        return void activate(startsOn, p).catch((err) => {
          if (clientId !== id) return;
          decideError = { id: g.id, message: `Approved, but it didn't go live: ${(err as Error).message || "could not activate it"}` };
          void focusNext(rootOf(g.id), "activate");
        });
      }
      void focusNext(rootOf(g.id), g.kind === "block" ? "activate" : "open");
    } catch (err) {
      decideError = { id: g.id, message: (err as Error).message || "Could not apply this draft" };
    } finally {
      approving = false;
    }
  }

  async function reject(g: GenerationDto | null, reason: string) {
    if (!g || rejecting || approving) return;
    const clientId = id;
    rejecting = true;
    decideError = null;
    try {
      const row = await api.rejectGeneration(g.id, reason || undefined);
      if (clientId !== id) return;
      keepChain(clientId, g);
      gens = gens.map((x) => (x.id === row.id ? row : x));
      void shell.refresh(clientId);
      void focusNext(rootOf(g.id), "again");
    } catch (err) {
      decideError = { id: g.id, message: (err as Error).message || "Could not reject this draft" };
    } finally {
      rejecting = false;
    }
  }

  /** Draft again after a reject: the brief that made the draft opens in the chat again. */
  function draftAgain(g: GenerationDto | null = tip) {
    if (!g) return;
    const root = revisionChain(gens, g.id)[0] ?? g;
    if (tip && rootOf(tip.id) === root.id) closeCanvas(false);
    changeBrief(root);
    // The reopened brief: focus its heading, in view.
    void tick().then(() => {
      const brief = [...document.querySelectorAll<HTMLElement>(".thread section.brief:not(.locked)")].at(-1);
      const head = brief?.querySelector<HTMLElement>("h3");
      if (!brief || !head) return;
      if (scrollEl) scrollEl.scrollTop += brief.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top - 8;
      head.tabIndex = -1;
      head.focus({ preventScroll: true });
    });
  }

  /** Activate asks when Week 1 starts first (StartDateDialog), on the date the review card planned. */
  function askStart(p: ProgramDto | null = tipProgram) {
    if (p && p.status === "draft") startFor = p;
  }
  const startInitial = $derived.by(() => {
    const g = dialogProgram ? gens.find((x) => x.approvedProgramId === dialogProgram?.id && x.kind === "block") : null;
    return g ? (plannedStart[rootOf(g.id)] ?? null) : null;
  });

  /** Make the approved program live from `startsOn`; the program live until now moves to the archive. */
  async function activate(startsOn: string, p0: ProgramDto | null = startFor) {
    if (!p0) return;
    const clientId = id;
    activating = true;
    try {
      const p = await api.setProgramStatus(p0.id, "active", startsOn);
      startFor = null;
      if (decideError && gens.some((x) => x.id === decideError?.id && x.approvedProgramId === p.id)) decideError = null;
      if (clientId !== id) return;
      programs = programs.map((x) => (x.id === p.id ? p : x.status === "active" ? { ...x, status: "archived" as const } : x));
      current = p;
      void shell.refresh(clientId);
      const g = gens.find((x) => x.approvedProgramId === p.id);
      // After the dialog has handed focus back (to a button that is gone now).
      void tick().then(() => focusNext(g ? rootOf(g.id) : "", "open"));
    } finally {
      activating = false;
    }
  }

  /* ---------------- New chat, signals, the landing ---------------- */

  // The sidebar lists this member's archived programs (opening them here) and searches what was said.
  $effect(() => {
    shell.programs = loading ? null : { clientId: id, list: programs };
    shell.openProgram = (pid: string) => void showProgram(pid);
    shell.said = loading ? null : { clientId: id, text: messages.map((m) => m.content).join("\n") };
    return () => {
      shell.programs = null;
      shell.openProgram = null;
      shell.said = null;
    };
  });

  // The sidebar's New chat clears this member's conversation.
  $effect(() => {
    shell.clear = clearChat;
    shell.canClear = !loading && !busy && (messages.length > 0 || mine.length > 0);
    return () => {
      shell.clear = null;
      shell.canClear = false;
    };
  });

  /** Programs moves into the ⋯ menu on the narrowest phones, and on any phone while the Draft toggle shares the header, so the name fits. */
  const programsFolded = $derived(tiny.current || (!roomy.current && (canvasOpen || (!!target && !loading))));
  /** The header's ⋯ menu: Programs when it is folded away, and Clear chat (New chat's action), saying what stays. */
  const moreItems = $derived<OverflowItem[]>([
    ...(programsFolded && programs.length ? [{ label: `Programs (${programs.length})…`, icon: "layers" as const, onselect: () => (programsOpen = true) }] : []),
    {
      label: "Clear chat",
      description: busy ? "Wait for the reply or build to finish." : messages.length || mine.length ? "Removes the messages. The draft, programs and rules stay." : "Nothing to clear yet.",
      disabled: !shell.canClear,
      confirm: {
        title: "Clear this chat?",
        text: `The messages go. ${target ? "The draft and its versions, " : ""}${firstName}'s programs and your rules stay.`,
        action: "Clear chat",
      },
      onselect: () => void clearChat().then(() => tick()).then(() => textarea?.focus()),
    },
  ]);

  async function clearChat() {
    try {
      await api.clearChat(id);
      messages = await api.chatMessages(id);
      turns = turns.filter((t) => t.clientId !== id);
      lastAsk = null;
      sendError = null;
      void shell.refresh(id);
    } catch (err) {
      sendError = (err as Error).message || "Couldn't clear the chat";
    }
  }

  let snoozing = $state<string | null>(null);
  let snoozeErrors = $state<Record<string, string>>({});
  async function snooze(s: SignalDto) {
    snoozing = s.id;
    snoozeErrors[s.id] = "";
    try {
      await api.snoozeSignal(s.id, new Date(Date.now() + 7 * 86400_000).toISOString());
      signals = signals.filter((x) => x.id !== s.id);
    } catch (err) {
      snoozeErrors[s.id] = (err as Error).message || "try again";
    } finally {
      snoozing = null;
    }
  }

  function signalGo(s: SignalDto) {
    if (s.targetWeek) void openBrief(`Generate week ${s.targetWeek}`, { mode: "week", targetWeek: s.targetWeek, note: s.prefillNote ?? "" });
    else void openBrief("Draft next block", { mode: "block", targetWeek: null, note: s.prefillNote ?? "", templateHint: s.templateHint ?? null });
  }

  /* ---------------- a brief opened from a link (`?brief=…`, lib/planRoutes.ts) ---------------- */

  /** Plan chat only sends the old generate links here (Generate week 5, a fill, a block with a note or template). */
  const briefLink = $derived(readBriefLink(page.url.searchParams));
  /** The URL whose brief already opened: the effects below can run again before replaceState lands. */
  let briefLinkOpened: string | null = null;
  // Its inputs load first (templates for the template chip, the logs a fill keeps), then it opens once.
  $effect(() => {
    if (briefLink && !loading && thread) void ensureBriefInputs(id);
  });
  $effect(() => {
    const link = briefLink;
    if (!link || loading || !thread || !client || briefFor !== id) return;
    const href = page.url.href;
    if (briefLinkOpened === href) return;
    briefLinkOpened = href;
    untrack(() => void openBriefLink(link));
  });
  async function openBriefLink(link: BriefLink) {
    const url = new URL(page.url);
    for (const k of BRIEF_PARAMS) url.searchParams.delete(k);
    // A fill fills the live program: the one in ?program= (open beside it), or the live one when none is named.
    const fillable = link.mode !== "fill" || (!!liveProgram && (url.searchParams.get("program") ?? liveProgram.id) === liveProgram.id);
    // On a phone the program panel would cover the brief: the brief wins.
    if (link.mode === "fill" && fillable && !wide.current) url.searchParams.delete("program");
    if (fillable) {
      if (link.mode === "week") void openBrief(`Generate week ${link.week}`, { mode: "week", targetWeek: link.week, note: link.note, templateHint: link.tpl });
      else if (link.mode === "block") void openBrief("Draft next block", { mode: "block", targetWeek: null, note: link.note, templateHint: link.tpl });
      else void openBrief(null, { mode: "fill", targetWeek: null, note: "" });
    }
    // Opened: a reload mustn't open a second one.
    await goto(url, { replaceState: true, noScroll: true, keepFocus: true });
  }

  const timeline = $derived(planTimeline(messages, gens, since, programs, threadRules(rules, id, hereSet), hereSet));
  const empty = $derived(timeline.length === 0 && mine.length === 0 && !sending);

  // Keep the newest line in view.
  $effect(() => {
    void timeline.length;
    void mine.length;
    void sending;
    void followAt;
    tick().then(() => {
      if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
    });
  });

  const ctx = $derived(
    thread
      ? {
          firstName,
          stage: planStage(thread),
          programName: thread.program?.name ?? null,
          week: thread.program?.week ?? null,
          plannedWeeks: thread.program?.plannedWeeks ?? null,
          sessionsPerWeek: thread.client.sessionsPerWeek,
          startsOn: planStartsLater(thread.program),
          draft: thread.program?.status === "draft",
        }
      : null,
  );
  const chips = $derived(ctx ? landingChips(ctx).filter((c) => pasteOn || c.key !== "paste") : []);
  const greeting = $derived(ctx ? landingGreeting(ctx) : "");
  const starters = $derived(ctx ? landingStarters(ctx) : []);
  const placeholder = $derived(revising ? "Ask about the draft, or describe a change" : `Ask about ${firstName}, or say what to plan`);

  /** The draft being written for this member (from a brief, here or in another tab). */
  const writing = $derived(gens.find((g) => isLivePending(g) && !g.parentGenerationId) ?? null);
  const DRAFT_WORDS = { block: "the next block", week: "week", fill: "the rest of the block" } as const;

  /* ---------------- the pin (above the thread, and on the landing) ---------------- */

  /** Per member: a draft cancelled on this visit (its brief kept), until the next one is sent. */
  let cancelledHere = $state<Record<string, string>>({});
  /** The pin above the thread: a build or a draft being written, a draft to review, a draft program to activate, a cancel, else the live program. */
  const pin = $derived.by(() => {
    if (loading) return null;
    const what = writing
      ? writing.kind === "week"
        ? `week ${writing.targetWeek ?? ""}`.trim()
        : writing.kind === "fill" && fill.writes.length
          ? weeksPhrase(fill.writes).toLowerCase()
          : DRAFT_WORDS[writing.kind ?? "block"]
      : null;
    return planPin({
      firstName,
      building: building ? { next: nextVersion(building.parentGenerationId) } : null,
      writing: what ? { what } : null,
      target,
      gens,
      programs,
      cancelled: !!cancelledHere[id] && !writing,
      busy: !empty,
    });
  });
  /** "Is live" has nothing to say while the panel shows that program; "ready · Review" folds away while a review card is on screen. */
  const shownPin = $derived(
    pin && !(pin.key === "live" && pin.program?.id === programParam) && !(pin.key === "ready" && reviewOnScreen) ? pin : null,
  );
  /** The pin's Cancel: the build, else the draft being written. */
  function cancelPinned() {
    if (building) void cancelBuild();
    else if (writing) void cancelDraft(writing);
  }
  const targetVersion = $derived(target ? revisionChain(gens, target.id).length : 0);

  /** The follow-up chips sit under the thread's last row when it is the newest draft's (its card or a new version). */
  const followAt = $derived.by(() => {
    if (!target) return null;
    const last = rows[rows.length - 1];
    if (!last || last.type !== "item") return null;
    const chain = new Set(revisionChain(gens, target.id).map((g) => g.id));
    const it = last.item;
    if (it.type === "draft") return it.card && chainTip(gens, it.generation.id)?.id === target.id ? it.id : null;
    if (it.type === "event" || it.type === "rule") return null;
    return it.message.kind === "draft" && it.message.generationId && chain.has(it.message.generationId) ? it.id : null;
  });
  const followChips = $derived<SuggestChip[]>(
    target
      ? [
          ...draftFollowUps(target.draft).map((label, i) => ({ key: `f${i}`, label })),
          { key: "review", label: "Review & approve", icon: "check" as const, go: true },
        ]
      : [],
  );

  /** A follow-up chip: its words go to the chat turn on the newest draft (an answer, or a proposal to build). */
  function followUp(c: SuggestChip) {
    if (!target || c.href) return;
    if (c.key === "review") return void openReview(target.id);
    void ask(c.label, target);
  }

  /** Watch progress: the running draft's card (or, for a build, the canvas with its building row). */
  function watchProgress() {
    if (building) {
      void showDraft(building.parentGenerationId);
      return;
    }
    if (!writing) return;
    const card = document.querySelector<HTMLElement>(`[data-gen="${writing.id}"] .dcard`);
    card?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    card?.focus({ preventScroll: true });
  }

  function fillComposer(s: string) {
    text = s;
    tick().then(() => textarea?.focus());
  }

  type Row = { type: "item"; at: string; item: (typeof timeline)[number] } | { type: "local"; at: string; turn: LocalTurn };
  const rows = $derived<Row[]>(
    [...timeline.map((item) => ({ type: "item" as const, at: item.at, item })), ...mine.map((turn) => ({ type: "local" as const, at: turn.at, turn }))].sort((a, b) => a.at.localeCompare(b.at)),
  );
  /** What a start offered from another start's card says in the thread. */
  const HAND_PROMPTS: Record<HandStart, string> = {
    blank: "Start a blank draft",
    copy: "Copy the last block",
    example: "Start from an example",
    paste: "Paste notes",
    scheme: "Compare periodization schemes",
  };
</script>

{#snippet chatComposer(raised: boolean)}
  <Composer
    bind:value={text}
    bind:textarea
    {placeholder}
    label={`Message about ${firstName}`}
    busy={sending}
    {raised}
    onsend={(t) => send(t)}
    attachLabel="Paste notes"
    attachTitle="Paste notes: turn a plan you wrote into a draft"
    onattach={pasteOn ? () => openHand("paste") : undefined}
  >
    {#snippet tools()}
      {#if providers.length}<ModelMenu
          {providers}
          bind:providerId={() => providerId, (v) => pickByHand({ providerId: v })}
          bind:model={() => model, (v) => pickByHand({ model: v })}
          bind:effort={() => effort, (v) => pickByHand({ effort: v })}
          up={!raised}
        />{/if}
    {/snippet}
  </Composer>
{/snippet}

{#snippet followRow(key: string)}
  {#if followAt === key && followChips.length}
    <div class="follow"><SuggestChips chips={followChips} align="start" label="Next steps on the draft" disabled={busy} onpick={(c) => followUp(c)} /></div>
  {/if}
{/snippet}

{#snippet errorNote()}
  {#if sendError}<div class="send-error"><Note tone="bad">{sendError}</Note></div>{/if}
{/snippet}

{#snippet landingNotice()}
  {#if handKept}
    <div class="banner">
      <DraftBanner tone="waiting" title="A draft you started by hand" text={`It's kept on this device, not saved for ${firstName} yet.`}>
        {#snippet actions()}<Button small variant="primary" onclick={() => openHand("blank")}>Open it</Button>{/snippet}
      </DraftBanner>
    </div>
  {/if}
  {#if shownPin}<div class="banner">{@render pinBanner(shownPin)}</div>{/if}
  {@render errorNote()}
{/snippet}

{#snippet pinBanner(p: PlanPinState)}
  <PlanPin
    pin={p}
    openProgramId={programParam}
    {activating}
    cancelling={building ? building.cancelling : !!writing && cancelling === writing.id}
    onwatch={watchProgress}
    oncancel={building || writing ? cancelPinned : undefined}
    onreview={() => target && openReview(target.id)}
    onopen={(pid) => showProgram(pid)}
    onactivate={(prog) => (startFor = prog)}
  />
{/snippet}

{#snippet lineOpen(programId: string | null | undefined)}
  {@const p = programId ? programs.find((x) => x.id === programId) : null}
  {#if p && p.id !== programParam}<span class="line-open"><LinkButton onclick={() => showProgram(p.id)} data-open={p.id}>Open program<span class="sr-only">: {p.name}</span></LinkButton></span>{/if}
{/snippet}

{#snippet landingSignals()}
  <PlanSignals {signals} {snoozing} errors={snoozeErrors} ongo={signalGo} onsnooze={snooze} />
{/snippet}

{#snippet aiMark()}
  <span class="mark" aria-hidden="true"><Icon name="sparkle" /></span>
{/snippet}

{#snippet justAskButton(turnId: string)}
  <div class="switch">
    <Button small variant="ghost" onclick={() => justAsk(turnId)}>{#snippet icon()}<Icon name="comment" />{/snippet}Just ask</Button>
  </div>
{/snippet}

{#snippet replyNote(host: string)}
  {#if noteOn?.host === host}
    {@const n = noteOn}
    {#key n.anchor}
      <div class="reply-note" aria-live="off">
        <NoteEditor
          subjectKind={n.subjectKind}
          subjectId={n.subjectId}
          anchor={n.anchor}
          clientId={id}
          clientName={firstName}
          noun={n.subjectKind === "generation" ? "this draft" : "this reply"}
          {rules}
          onapply={noteApplies ? applyNote : undefined}
          onlearned={(r) => ruleLearned(id, r)}
          onclose={() => (noteOn = null)}
        />
      </div>
    {/key}
  {/if}
{/snippet}

{#snippet ruleItem(rule: CoachingRuleDto)}
  <div class="m ai" data-rule={rule.id} aria-live="off">
    {@render aiMark()}
    <div class="ai-body">
      <div class="text">{ruleLead(rule, firstName)}</div>
      <div class="rule-card">
        <LearnedRule {rule} clientId={id} clientName={firstName} activeRules={memberRules} onchange={(r) => ruleChanged(id, r)} />
      </div>
    </div>
  </div>
{/snippet}

{#snippet deloadCard()}
  {#if client}<ClientDeloadRule section {client} onchange={(c) => (client = c)} />{/if}
{/snippet}

{#snippet message(m: ChatMessageDto)}
  {#if m.kind === "edit"}
    <div class="m sys"><Icon name="pencil" /><span>{m.content}</span></div>
  {:else if m.role === "trainer"}
    <div class="m you"><div class="bubble">{m.content}</div></div>
  {:else if m.kind === "error"}
    <div class="m ai">{@render aiMark()}<div class="ai-body"><Note tone="bad">{m.content}</Note></div></div>
  {:else if m.kind === "draft"}
    {@const body = stripDraftNotice(m.content)}
    {@const stamp = stamps.get(m.id)}
    {@const r = remember[m.id]}
    <div class="m ai">
      {@render aiMark()}
      <div class="ai-body">
        {#if body}<div class="text md" data-quote="m:{m.id}">{@html renderMarkdown(body)}</div>{/if}
        {#if stamp}
          <div class="stamp"><VersionStamp {stamp} onpick={(c) => pickChange(c, stamp)} /></div>
          <div class="switch">
            <Button small onclick={() => showDraft(stamp.generationId)}>{#snippet icon()}<Icon name="layers" />{/snippet}Open v{stamp.version}</Button>
          </div>
        {/if}
        {#if r?.asked || (aiOn && canRemember(m, gens, messages, rules, id))}
          <p class="remember">
            {#if r?.asked}
              <span class="muted"><Icon name="sparkle" />Rule suggested below. Keep it, change the wording or dismiss it.</span>
            {:else}
              <LinkButton disabled={r?.busy} onclick={() => rememberThis(m)}><Icon name="sparkle" />{r?.busy ? "Learning…" : "Remember this for next time?"}</LinkButton>
              {#if r?.error}<span class="remember-err" role="alert">{r.error}</span>{/if}
            {/if}
          </p>
        {/if}
        {@render replyNote(`m:${m.id}`)}
        {@render followRow(m.id)}
      </div>
    </div>
  {:else}
    <div class="m ai">
      {@render aiMark()}
      <div class="ai-body">
        <div class="text md" data-quote="m:{m.id}">{@html renderMarkdown(m.content)}</div>
        {#if m.kind === "proposal" && m.proposal}
          {@const st = dismissed[m.id] ? "dismissed" : (states.get(m.id) ?? "superseded")}
          <ChatProposal
            proposal={m.proposal}
            tags={tagsFor(m.proposal.parentGenerationId)}
            status={st}
            buildLabel={`Build · makes v${nextVersion(m.proposal.parentGenerationId)}`}
            elapsed={building?.messageId === m.id ? fmtElapsed(now - building.startedAt) : null}
            onbuild={() => build(m)}
            onadjust={() => adjust(m)}
            ondismiss={() => dismiss(m)}
          />
        {/if}
        <div class="ai-foot">
          <Verdict subjectKind="chat_message" subjectId={m.id} initial={verdicts[m.id] ?? null} noun={m.kind === "proposal" ? "proposal" : "reply"} clientId={id} clientName={firstName} />
          {#if target && m.kind === "chat"}<span class="answer-only">Answer only · draft unchanged</span>{/if}
        </div>
        {@render replyNote(`m:${m.id}`)}
        {#if lastAsk && lastAsk.clientId === id && lastAsk.after === m.id && !revising}
          <div class="switch">
            <Button small variant="ghost" onclick={draftInstead}>{#snippet icon()}<Icon name="sparkle" />{/snippet}Draft instead</Button>
          </div>
        {/if}
      </div>
    </div>
  {/if}
{/snippet}

{#snippet briefTurn(t: BriefTurn)}
  {@const check = checkOf(t)}
  {#if t.prompt}<div class="m you"><div class="bubble">{t.prompt}</div></div>{/if}
  <div class="m ai" data-brief={t.id}>
    {@render aiMark()}
    <div class="ai-body">
      <div class="text">
        {#if t.brief.mode === "week" && !t.brief.targetWeek}
          {liveProgram?.name ?? "The live program"} is in its last week, so there's no week left to draft. Plan the next block instead.
        {:else if t.brief.mode === "week"}
          Week {t.brief.targetWeek} of {liveProgram?.name ?? "the live program"} follows its block plan and {firstName}'s logs so far. Here's what I'll write from.
        {:else if t.brief.mode === "fill"}
          {liveProgram?.name ?? "The program"} has {fill.writes.length ? weekRangeLabel(fill.writes) : "no weeks"} left to write. I'll write {fill.writes.length > 1 ? "them" : "it"} from what's logged and the block plan. Here's the brief.
        {:else}
          Here's the brief I'd draft {firstName}'s {current ? "next" : "first"} block from. Change anything, then I'll write it.
        {/if}
      </div>
      <BriefCard
        bind:brief={t.brief}
        {check}
        {templates}
        ledger={ledgerOf(t)}
        preview={briefPreview(t.brief, check, current, learned, briefGoalName(t.brief, current, goals.list))}
        {firstName}
        lead={leadOf(t)}
        source={sourceOf(t)}
        limitations={client?.limitations ?? null}
        standing={liveProgram?.direction ?? null}
        programWeeks={liveProgram?.weeks.length ?? 0}
        askedWeek={t.asked}
        kept={fill.kept}
        writes={fill.writes}
        status={t.state}
        loading={briefFor !== id}
        coaching={memberRules}
        memberId={id}
        onrulechange={ruleEdited}
        onsavetemplate={saveTemplate}
        ontemplatesave={editTemplate}
        ontemplatedelete={deleteTemplate}
        deload={client ? deloadCard : undefined}
        schemes={schemeList}
        goals={roles.programs ? goals : null}
        goalId={briefGoalId(t.brief, current)}
        goalName={t.state === "sent" ? (t.sentGoal ?? null) : briefGoalName(t.brief, current, goals.list)}
        goaladd={roles.library}
        evidence={briefFor === id ? briefEvidence(t.brief.mode === "block" ? current : liveProgram, logs, Date.now(), (kg) => fmtWeightRound(kg)) : []}
        schedule={profile}
        profileHref={`/clients/${id}#settings`}
        starters={STARTERS[starterMode(t.brief.mode === "block" ? current : liveProgram, t.brief.mode === "week" ? (t.brief.targetWeek ?? 1) : null)]}
        ongo={() => go(t.id)}
      />
      {#if t.prompt && t.state === "open"}
        <div class="switch">
          <Button small variant="ghost" onclick={() => justAsk(t.id)}>{#snippet icon()}<Icon name="comment" />{/snippet}Just ask</Button>
          {#if target}<Button small variant="ghost" onclick={() => reviseInstead(t.id)}>{#snippet icon()}<Icon name="pencil" />{/snippet}Change this draft instead</Button>{/if}
        </div>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet handTurn(t: HandTurn)}
  <div class="m you"><div class="bubble">{t.prompt}</div></div>
  <div class="m ai">
    {@render aiMark()}
    <div class="ai-body">
      <HandTurn
        start={t.start}
        clientId={id}
        member={firstName}
        {client}
        {programs}
        open={!!handParam}
        draft={handInfo?.clientId === id ? handInfo : null}
        outcome={handOutcomes[t.id] ?? null}
        onopen={(start, scheme) => openHand(start, scheme ?? null)}
        onstart={(start) => plan(HAND_PROMPTS[start])}
        patternOf={catalogPatternOf(catalogById)}
        onprogram={(p) => {
          if (p.clientId !== id) return; // copied for a member the trainer has since left
          programChanged(p);
          void showProgram(p.id);
        }}
      />
      {@render justAskButton(t.id)}
    </div>
  </div>
{/snippet}

{#snippet draftItem(g: GenerationDto)}
  {@const tipOf = chainTip(gens, g.id) ?? g}
  {@const up = g.status === "failed_provider" ? strongerModel(g.model, providers.find((p) => p.id === g.providerId)?.models ?? []) : null}
  <div class="m ai" data-gen={g.id}>
    {@render aiMark()}
    <div class="ai-body">
      {#if g.status === "pending"}
        <div class="text">Writing it now. Every week arrives at once, so the card fills when the draft is done.</div>
      {:else if tipOf.draft?.rationale}
        <div class="text md" data-quote="g:{g.id}">{@html renderMarkdown(tipOf.draft.rationale)}</div>
      {/if}
      <DraftCard
        generation={g}
        latest={tipOf}
        version={revisionChain(gens, tipOf.id).length}
        programName={g.kind !== "block" ? (liveProgram?.name ?? null) : null}
        weeks={cellsByGen[g.id] ?? (g.targetWeek ? [g.targetWeek] : [])}
        open={canvasOpen && tip?.id === tipOf.id}
        providerLabel={providerLabel(g.providerId)}
        cancelling={cancelling === g.id}
        onopen={() => showDraft(tipOf.id)}
        oncancel={() => cancelDraft(g)}
        onretry={writing ? undefined : () => retry(g)}
        onbrief={() => changeBrief(g)}
        stronger={up ? modelName(up) : null}
        onstronger={writing || !up ? undefined : () => retry(g, { providerId: g.providerId, model: up })}
      />
      {@render replyNote(`g:${g.id}`)}
      {@render followRow(`draft-${g.id}`)}
    </div>
  </div>
{/snippet}

{#snippet reviewTurn(t: ReviewTurn)}
  {@const g = chainTip(gens, t.rootId)}
  {#if g?.draft && client}
    {@const prog = programOf(g)}
    {@const basis = g.basedOnProgramId ? (programs.find((p) => p.id === g.basedOnProgramId) ?? null) : null}
    <div class="m you"><div class="bubble">Review and approve</div></div>
    <div class="m ai" data-review={t.rootId}>
      {@render aiMark()}
      <div class="ai-body">
        <div class="text">Here's v{revisionChain(gens, g.id).length} to review. Approve it, or tell me what to change.</div>
        <ReviewCard
          gen={g}
          {gens}
          {client}
          {basis}
          program={prog}
          goalName={goalNameOf(g, basis, prog)}
          liveName={current?.status === "active" && current.id !== prog?.id ? current.name : null}
          liveProgram={current?.status === "active" && current.id !== prog?.id ? current : null}
          archived={prog?.status === "active" && basis && basis.id !== prog.id && basis.status === "archived" ? basis.name : null}
          {catalogById}
          week={tip?.id === g.id && vview ? vview.week : null}
          {approving}
          {rejecting}
          {activating}
          error={decideError?.id === g.id ? decideError.message : null}
          hold={building && rootOf(building.parentGenerationId) === t.rootId ? `Building v${nextVersion(building.parentGenerationId)}…` : editor.busy && tip?.id === g.id ? "Saving your edit…" : null}
          bind:startsOn={plannedStart[t.rootId]}
          onapprove={() => approve(g, g.kind === "block" ? plannedStart[t.rootId] : null)}
          onreject={(reason) => reject(g, reason)}
          onsave={() => approve(g)}
          onactivate={() => askStart(prog)}
          onagain={() => draftAgain(g)}
          onweek={(n) => canvasAt(g, n)}
          onplan={() => canvasAt(g, null, true)}
          onchanges={(w) => canvasAt(g, w)}
          onscreen={(on) => (reviewsOnScreen[t.rootId] = on)}
          oncompare={async (a, b) => {
            canvasAt(g, null);
            await openDraft(g.id);
            await tick();
            canvasEl?.openCompare(a, b);
          }}
          onopenprogram={(pid) => showProgram(pid)}
        />
      </div>
    </div>
  {/if}
{/snippet}

<div class="work" class:split={canvasOpen || !!programParam || !!handParam}>
  <div class="talk" bind:clientWidth={talkW}>
    <header class="plan-head" {@attach anchorToast}>
      {@render shell.lead()}
      <PlanMemberSwitcher threads={shell.threads ?? []} activeId={id} detail={headerDetail} />
      {#if !loading && !loadError}<ProgramsPicker
          {programs}
          {firstName}
          openId={programParam}
          compact={!roomy.current || (talkW > 0 && talkW < 600)}
          folded={programsFolded}
          bind:open={programsOpen}
          onfoldclose={() => document.querySelector<HTMLElement>('.plan-head button[aria-label="Chat actions"]')?.focus()}
          onopen={(pid) => showProgram(pid)}
        />{/if}
      <span class="grow"></span>
      {#if canvasOpen}
        <Button small class="draft-toggle" aria-label="Hide draft" onclick={() => closeCanvas()}>{#snippet icon()}<Icon name="sidebar" />{/snippet}<span class="label">Hide draft</span></Button>
      {:else if target && !loading}
        <Button small class="draft-toggle shown-label" aria-label={`Show draft v${targetVersion}`} onclick={() => showDraft(target.id)}>{#snippet icon()}<Icon name="sidebar" />{/snippet}<span class="label"><span class="word">Draft&nbsp;</span>v{targetVersion}</span></Button>
      {/if}
      {#if !loading && !loadError}<OverflowMenu label="Chat actions" items={moreItems} />{/if}
    </header>

    {#if shell.threads && !thread}
      <div class="pad"><EmptyState>Member not found.</EmptyState></div>
    {:else if shell.error && !thread}
      <div class="pad" role="alert">
        <EmptyState>
          <strong>Couldn't load the members.</strong>
          {shell.error}
          {#snippet actions()}<Button variant="primary" onclick={() => shell.load()}>Retry</Button>{/snippet}
        </EmptyState>
      </div>
    {:else if loading || !thread}
      <div class="thread-wrap" aria-busy="true">
        <div class="land-sk" aria-hidden="true">
          <Skeleton shape="line" h="26px" w="min(420px, 80%)" />
          <Skeleton h="104px" w="100%" />
          <div class="sk-chips">{#each [128, 112, 104, 120] as w, i (i)}<Skeleton h="32px" w={`${w}px`} />{/each}</div>
        </div>
      </div>
    {:else if loadError}
      <div class="pad" role="alert">
        <EmptyState>
          <strong>Couldn't load this conversation.</strong>
          {loadError}
          {#snippet actions()}<Button variant="primary" onclick={retryLoad}>Retry</Button>{/snippet}
        </EmptyState>
      </div>
    {:else if empty}
      <PlanLanding
        {greeting}
        {chips}
        {starters}
        {firstName}
        onprompt={(prompt, intent) => send(prompt, intent)}
        onstarter={fillComposer}
        notice={landingNotice}
        below={landingSignals}
      >
        {#snippet composer()}{@render chatComposer(true)}{/snippet}
      </PlanLanding>
    {:else}
      {#if shownPin}<div class="pin">{@render pinBanner(shownPin)}</div>{/if}
      <div class="scroll" bind:this={scrollEl}>
        <SelectionNote root={scrollEl} onnote={noteOnSelection} />
        <div class="thread" role="log" aria-live="polite" aria-relevant="additions" aria-label={`Conversation about ${firstName}`}>
          {#each rows as r (r.type === "item" ? r.item.id : r.turn.id)}
            {#if r.type === "local"}
              {#if r.turn.type === "brief"}{@render briefTurn(r.turn)}{:else if r.turn.type === "review"}{@render reviewTurn(r.turn)}{:else}{@render handTurn(r.turn)}{/if}
            {:else if r.item.type === "message"}
              {@render message(r.item.message)}
            {:else if r.item.type === "rule"}
              {@render ruleItem(r.item.rule)}
            {:else if r.item.type === "event"}
              <div class="m sys" class:quiet={r.item.tone === "quiet"} data-event={r.item.kind}>
                <Icon name={r.item.kind === "rejected" ? "x" : "check"} /><span>{r.item.label}</span>{@render lineOpen(r.item.programId)}
              </div>
            {:else if r.item.card}
              {@render draftItem(r.item.generation)}
            {:else}
              <div class="m sys" class:bad={r.item.tone === "bad"} class:busy={r.item.tone === "busy"}>
                <Icon name={r.item.tone === "bad" ? "x" : r.item.tone === "busy" ? "timer" : "check"} /><span>{r.item.label}</span>{@render lineOpen(r.item.generation.status === "approved" ? r.item.generation.approvedProgramId : null)}
              </div>
            {/if}
          {/each}
          {#if sending}
            <div class="m ai" role="status">
              {@render aiMark()}
              <div class="ai-body"><div class="think"><span class="spinner" aria-hidden="true"></span>Thinking… <span aria-hidden="true">{fmtElapsed(now - sentAt)}</span></div></div>
            </div>
          {/if}
        </div>
        <p class="sr-only" role="status">{said}</p>
      </div>
      <div class="dock" {@attach canvasOpen || programParam || handParam ? undefined : (el) => liftFeedback(el, () => document.querySelectorAll("[data-review] .decide"))}>
        <div class="dock-in">
          {@render errorNote()}
          {@render chatComposer(false)}
          <p class="fine"><span class="fine-t"><Icon name="lock" />Nothing reaches {firstName} until you approve a draft.</span><FeedbackDock /></p>
        </div>
      </div>
    {/if}
  </div>

  {#if handParam}
    {#key `${id}:${handScheme}`}
      <HandDraft
        clientId={id}
        {goals}
        member={firstName}
        first={!programs.length}
        start={handParam}
        scheme={handScheme}
        onclose={() => closeHand()}
        onstart={(start) => openHand(start)}
        onsaved={handSaved}
        ondiscard={() => settleHandCards({ discarded: true })}
        onsummary={(d) => (handInfo = d)}
      />
    {/key}
  {:else if programParam}
    {#key programParam}
      <ProgramPanel
        clientId={id}
        programId={programParam}
        {goals}
        member={firstName}
        onclose={closeProgram}
        onchange={programChanged}
        onfill={fillFromProgram}
        ondeleted={(gone) => {
          programs = programs.filter((x) => x.id !== gone);
          closeProgram();
          void shell.refresh(id);
        }}
      />
    {/key}
  {:else if vview}
    <PlanCanvas
      bind:this={canvasEl}
      view={vview}
      previous={chain[shown - 2]?.draft ?? null}
      {latest}
      history={vrows}
      unproposed={[...stamps.values()].find((s) => s.generationId === vview.generation.id)?.unproposed ?? []}
      building={building ? { next: nextVersion(building.parentGenerationId), elapsed: fmtElapsed(now - building.startedAt) } : null}
      {editor}
      bind:tab={canvasTab}
      checks={tipChecks.warn}
      {decision}
      member={firstName}
      planFoot={client ? deloadCard : undefined}
      {chain}
      program={tipProgram}
      {client}
      {catalogById}
      onprogram={(p, gone) => {
        if (p) return programChanged(p);
        programs = programs.filter((x) => x.id !== gone);
        void shell.refresh(id);
      }}
      onreview={() => openReview()}
      onactivate={() => askStart()}
      onagain={() => draftAgain()}
      onview={pickVersion}
      onweek={(w) => (draftWeekShown = w)}
      oncancel={cancelBuild}
      onclose={() => closeCanvas()}
    />
  {/if}
</div>

<LeaveGuard guard={briefGuard} />

{#if dialogProgram}
  <StartDateDialog
    mode={startFor ? "activate" : null}
    program={dialogProgram as SignalProgram}
    onconfirm={(d) => activate(d)}
    onclose={() => (startFor = null)}
    replacing={current?.status === "active" && current.id !== dialogProgram.id ? current.name : null}
    member={firstName}
    initial={startInitial}
  />
{/if}

<style>
  .work {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  /* From 921px the canvas is a side panel; below that it is a sheet over the page (PlanCanvas). */
  @media (min-width: 921px) {
    .work.split {
      grid-template-columns: minmax(0, 1fr) clamp(380px, 48%, 680px);
    }
  }
  .talk {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .grow {
    flex: 1;
  }
  .banner {
    margin-bottom: 14px;
  }
  .stamp {
    margin-top: 10px;
  }
  .follow {
    margin-top: 12px;
  }
  /* The draft's banner stays above the thread while it scrolls. */
  .pin {
    flex: none;
    width: 100%;
    max-width: 760px;
    margin: 0 auto;
    padding: 0 28px 8px;
  }
  .remember {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    margin: 8px 0 0;
    font-size: 12px;
  }
  .remember :global(.lnk) {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .remember .muted {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 24px;
  }
  .remember :global(svg) {
    width: 12px;
    height: 12px;
  }
  .remember .muted {
    color: var(--muted);
  }
  .remember-err {
    color: var(--bad);
  }
  .reply-note,
  .rule-card {
    margin-top: 10px;
  }
  .answer-only {
    font-size: 12px;
    color: var(--faint);
  }
  .ai-foot {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 12px;
  }
  .plan-head {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 56px;
    padding: 0 12px;
    flex: none;
    min-width: 0;
  }
  .pad {
    padding: 24px 28px;
  }
  .thread-wrap {
    flex: 1;
    min-height: 0;
  }
  .land-sk {
    max-width: 720px;
    margin: 0 auto;
    padding: clamp(12px, 14vh, 150px) 28px 0;
    display: grid;
    justify-items: center;
    gap: 22px;
  }
  .sk-chips {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* On a phone the member's name keeps the header: Hide draft drops to its icon, the Draft toggle to its version ("v1"). */
  @media (max-width: 520px) {
    .plan-head :global(.draft-toggle:not(.shown-label) .label),
    .plan-head :global(.draft-toggle .word) {
      display: none;
    }
  }
  /* The narrowest phones: the Draft toggle drops to its icon too. */
  @media (max-width: 359px) {
    .plan-head :global(.draft-toggle .label) {
      display: none;
    }
  }
  .thread {
    max-width: 760px;
    margin: 0 auto;
    /* The bottom room lets the last card scroll clear of the Feedback pill, which rides above the composer. */
    padding: 12px 28px 72px;
    display: flex;
    flex-direction: column;
    gap: 28px;
  }
  .m.you {
    display: flex;
    justify-content: flex-end;
  }
  .bubble {
    max-width: min(78%, 560px);
    background: var(--well-2);
    border-radius: 16px;
    padding: 9px 15px;
    font: 15px/1.55 var(--font-ui);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .m.ai {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
    gap: 14px;
    align-items: start;
  }
  .mark {
    width: 28px;
    height: 28px;
    border-radius: 99px;
    border: 1px solid var(--line);
    display: grid;
    place-items: center;
    color: var(--ink);
    background: var(--bg);
  }
  .mark :global(svg) {
    width: 15px;
    height: 15px;
  }
  .ai-body {
    min-width: 0;
    padding-top: 3px;
  }
  .text {
    font: 15px/1.65 var(--font-ui);
    overflow-wrap: anywhere;
  }
  .md :global(.md-table) {
    max-width: 100%;
    overflow-x: auto;
    margin: 0 0 8px;
  }
  .md :global(table) {
    border-collapse: collapse;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .md :global(th),
  .md :global(td) {
    padding: 4px 10px;
    border-bottom: 1px solid var(--line-soft);
    text-align: left;
    vertical-align: top;
    white-space: nowrap;
  }
  .md :global(th) {
    font-weight: 600;
    border-bottom-color: var(--line);
  }
  .md :global(p) {
    margin: 0 0 10px;
  }
  .md :global(p:last-child) {
    margin-bottom: 0;
  }
  .md :global(ul) {
    margin: 0 0 10px;
    padding-left: 20px;
  }
  .ai-foot {
    margin-top: 8px;
  }
  .switch {
    margin-top: 10px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .m.sys {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 12px;
    color: var(--muted);
    text-align: center;
  }
  .m.sys::before,
  .m.sys::after {
    content: "";
    flex: 1;
    min-width: 16px;
    height: 1px;
    background: var(--line-soft);
  }
  .m.sys :global(svg) {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--good);
  }
  .m.sys.bad :global(svg) {
    color: var(--bad);
  }
  .m.sys.busy :global(svg) {
    color: var(--blue);
  }
  .line-open {
    flex: none;
  }
  .m.sys.quiet :global(svg) {
    color: var(--muted);
  }
  .think {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--muted);
    font-size: 14px;
    padding-top: 2px;
    font-variant-numeric: tabular-nums;
  }
  .spinner {
    width: 14px;
    height: 14px;
    border-radius: 99px;
    border: 2px solid var(--blue-line);
    border-top-color: var(--blue);
    animation: spin 0.8s linear infinite;
    flex: none;
  }
  @keyframes spin {
    to {
      rotate: 360deg;
    }
  }
  .dock {
    flex: none;
    padding: 0 28px 14px;
    padding-bottom: max(14px, env(safe-area-inset-bottom));
    position: relative;
  }
  .dock::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: -24px;
    height: 24px;
    background: linear-gradient(to bottom, transparent, var(--bg));
    pointer-events: none;
  }
  .dock-in {
    max-width: 760px;
    margin: 0 auto;
  }
  .send-error {
    margin-bottom: 10px;
  }
  .fine {
    display: flex;
    justify-content: center;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px 14px;
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--faint);
    text-align: center;
  }
  .fine-t {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .fine :global(svg) {
    flex: none;
    width: 12px;
    height: 12px;
  }
  @media (max-width: 720px) {
    .thread {
      padding: 8px 16px 20px;
      gap: 24px;
    }
    .pin {
      padding: 0 12px 8px;
    }
    .dock {
      padding: 0 12px 10px;
      padding-bottom: max(10px, env(safe-area-inset-bottom));
    }
    .m.ai {
      grid-template-columns: minmax(0, 1fr);
      gap: 8px;
    }
    .mark {
      width: 24px;
      height: 24px;
    }
    .pad {
      padding: 16px;
    }
    .land-sk {
      padding: 8vh 16px 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
      border-color: var(--blue);
      border-right-color: var(--blue-line);
    }
  }
</style>
