import type { CardioTemplatesDto, CoachingRuleDto, GenerationDto, HrProfileDto, ModalityDto, PeriodizationSchemeDto, ProgramExampleDto, ProviderDto, SignalDto, TrainerApi } from "$lib/api/types";
import type { GoalList } from "$lib/goalList.svelte";
import { buildClientStrip, stripWeeks } from "$lib/overview";
import { nextToLog } from "$lib/logRecap";

/**
 * What a trainer page reads from the API when it opens, kept out of the .svelte file so
 * pageLoads.test.ts can run the very same reads against the 3-member demo and the 25-member roster
 * and fail if a page's request count grows with the number of members (AGENTS.md › No N+1 from
 * the web). A page that needs another read adds it here, never beside the markup; never call the
 * API once per member, log or program inside these (one list endpoint for the whole set).
 */

/**
 * What a load may read: `ai` = the session's role holds ai.use. Without it (a team assistant) no
 * AI read is made — the API would answer 403 to each.
 */
export interface LoadReach {
  ai: boolean;
}

/** Overview (`/`): every member's program, logs and portal link in one call; the AI providers with ai.use. */
export function loadOverview(api: TrainerApi, { ai }: LoadReach = { ai: true }) {
  return Promise.all([api.clientsOverview(), ai ? api.providers() : Promise.resolve([] as ProviderDto[]), api.notifications()]);
}

/**
 * Member page (`/clients/[id]`): the member, their program list and the reads its tabs open on, all
 * in one round. The side reads (chain week, HR profiles, alerts, AI drafts) fall back to empty, so
 * one failing never blanks the page; AI drafts are read only with ai.use.
 */
export async function loadMember(api: TrainerApi, id: string, { ai }: LoadReach = { ai: true }) {
  const [detail, exercises, chainWeek, hrProfiles, logs, notifications, generations] = await Promise.all([
    api.client(id),
    api.exercises(),
    api.chainWeek(id).catch(() => null),
    api.hrProfiles(id).catch(() => [] as HrProfileDto[]),
    api.sessionLogs(id),
    api.notifications().catch(() => [] as SignalDto[]),
    ai ? api.generations(id).catch(() => [] as GenerationDto[]) : ([] as GenerationDto[]),
  ]);
  return { detail, exercises, chainWeek, hrProfiles, logs, notifications, generations };
}

/** Log a session (`/clients/[id]/log`): the member, the catalogue and their past logs in one round, plus the modality picker. */
export async function loadLogPage(api: TrainerApi, id: string) {
  // The picker is a side read: a failure leaves it empty, nothing else.
  const modalities = api.modalities().catch(() => null);
  const [detail, exercises, pastLogs] = await Promise.all([api.client(id), api.exercises(), api.sessionLogs(id)]);
  return { detail, exercises, modalities, pastLogs };
}

/** After a log save: who to log next, read like Overview reads it, from one call for the whole roster. */
export async function loadWhosNext(api: TrainerApi, id: string, today: string) {
  const weeks = stripWeeks(new Date(), 1);
  const roster = await api.clientsOverview();
  const strips = roster.map(({ client: c, currentProgram, logs }) =>
    // This client was just logged, others that aren't training can't be next.
    c.id === id || c.status !== "active" ? buildClientStrip(c, null, [], weeks, today) : buildClientStrip(c, currentProgram, logs, weeks, today)
  );
  return nextToLog(strips, id, today);
}

/** Plan chat thread list (`/plan` layout): every member's row in one call. */
export function loadPlanThreads(api: TrainerApi) {
  return api.planThreads();
}

/**
 * Plan chat (`/plan/[clientId]`): the member's conversation, their AI drafts (the thread's draft
 * cards and Q&A context), the model picker, the member and their programs (the live banner, and
 * what a week or fill brief adds to), their training signals and the coaching rules (the learned-rule
 * cards, Read rules), in one round. The thread list
 * beside it is the layout's (`loadPlanThreads`), so it isn't read again here. The side reads fall
 * back to empty, so one failing never blanks the conversation.
 */
export async function loadPlanChat(api: TrainerApi, id: string) {
  const [messages, generations, providers, detail, notifications, rules] = await Promise.all([
    api.chatMessages(id),
    api.generations(id).catch(() => [] as GenerationDto[]),
    api.providers().catch(() => [] as ProviderDto[]),
    api.client(id).catch(() => null),
    api.notifications().catch(() => [] as SignalDto[]),
    // The learned-rule cards in the thread and the rules under Read rules: the trainer's one list.
    api.coachingRules().catch(() => [] as CoachingRuleDto[]),
  ]);
  return { messages, generations, providers, detail, notifications, rules };
}

/**
 * A brief card's inputs, read when the first brief opens (not with the conversation): the member's
 * logs (the ledger, a fill's kept weeks and the evidence figures), the rules, learned preferences,
 * example programs, the trainer's last Weeks choice, the progression schemes and the training goals
 * (into the page's `goals`). Side reads fall back to empty.
 */
export async function loadPlanBrief(api: TrainerApi, id: string, goals: GoalList) {
  const [logs, templates, preferences, examples, weeksChoice, schemes, hiddenPresets] = await Promise.all([
    api.sessionLogs(id),
    api.instructionTemplates().catch(() => []),
    api.preferences().catch(() => []),
    api.examples().catch(() => []),
    api.weeksChoice().catch(() => "same" as const),
    // A block brief's Progression scheme: the presets the trainer hasn't hidden, then their own.
    api.schemes().catch(() => [] as PeriodizationSchemeDto[]),
    api.hiddenSchemePresets().catch(() => [] as string[]),
    goals.ensure(),
  ]);
  return { logs, templates, preferences, examples, weeksChoice, schemes, hiddenPresets };
}

/** The catalogue the canvas loaded, kept for its first Edit (taken once, so a later Edit reads it fresh). */
const canvasCatalog = new WeakMap<TrainerApi, ReturnType<TrainerApi["exercises"]>>();

/** The draft canvas: the exercise catalogue its rows read movement patterns from, once. */
export function loadPlanCanvas(api: TrainerApi) {
  const list = api.exercises();
  canvasCatalog.set(api, list);
  return list;
}

/**
 * Editing a draft on the canvas, the first time Edit is pressed: the catalogue for swaps and adds
 * (the one the canvas already loaded, when it has), the trainer's session types, and the cardio
 * modalities and templates — one call each.
 */
export async function loadDraftEditing(api: TrainerApi) {
  const kept = canvasCatalog.get(api);
  canvasCatalog.delete(api);
  const [exercises, sessionTypes, modalities, cardioTemplates] = await Promise.all([
    kept?.catch(() => api.exercises()) ?? api.exercises(),
    api.sessionTypes(),
    api.modalities(),
    api.cardioTemplates(),
  ]);
  return { exercises, sessionTypes, modalities, cardioTemplates };
}

/**
 * The plan chat's hand-built draft (blank, or from pasted notes): the member (days, 1RMs, intake),
 * the catalogue and session types for its sessions, the schemes and hidden presets for its plan,
 * the cardio pickers, the HR zones and the training goals (into `goals`) — one call each. The side
 * reads fall back to empty.
 */
export async function loadPlanHand(api: TrainerApi, clientId: string, goals: GoalList) {
  const [detail, exercises, sessionTypes, schemes, hiddenPresets, modalities, cardioTemplates, hrProfiles] = await Promise.all([
    api.client(clientId),
    api.exercises(),
    api.sessionTypes(),
    api.schemes().catch(() => [] as PeriodizationSchemeDto[]),
    api.hiddenSchemePresets().catch(() => [] as string[]),
    api.modalities().catch(() => [] as ModalityDto[]),
    api.cardioTemplates().catch(() => null as CardioTemplatesDto | null),
    api.hrProfiles(clientId).catch(() => [] as HrProfileDto[]),
    goals.ensure(),
  ]);
  return { detail, exercises, sessionTypes, schemes, hiddenPresets, modalities, cardioTemplates, hrProfiles };
}

/**
 * The plan chat's hand starts in the thread: the example library ("From an example") and the
 * schemes with the hidden presets ("Compare schemes"), one call each, read when the card opens.
 */
export async function loadPlanStarts(api: TrainerApi) {
  const [examples, schemes, hiddenPresets] = await Promise.all([
    api.examples().catch(() => [] as ProgramExampleDto[]),
    api.schemes().catch(() => [] as PeriodizationSchemeDto[]),
    api.hiddenSchemePresets().catch(() => [] as string[]),
  ]);
  return { examples, schemes, hiddenPresets };
}

/**
 * The plan chat's program panel (`/plan/[clientId]?program=<id>`): the program, the member (days,
 * 1RMs, deload rule), the program's logs in one call, the catalogue and session types for edits,
 * the cardio pickers, the HR zones, the training goals (into `goals`) and its place in the example library. The side reads fall back to empty, so one failing never
 * blanks the program; the logs come back null, so the panel can say they're missing.
 */
export async function loadPlanProgram(api: TrainerApi, clientId: string, programId: string, goals: GoalList) {
  const [program, detail, logs, exercises, sessionTypes, modalities, cardioTemplates, hrProfiles, examples] = await Promise.all([
    api.program(programId),
    api.client(clientId),
    // null, not []: without them no week may be taken for unlogged.
    api.sessionLogs(clientId, programId).catch(() => null),
    api.exercises(),
    api.sessionTypes(),
    api.modalities().catch(() => [] as ModalityDto[]),
    api.cardioTemplates().catch(() => null as CardioTemplatesDto | null),
    api.hrProfiles(clientId).catch(() => [] as HrProfileDto[]),
    api.examples(programId).catch(() => [] as ProgramExampleDto[]),
    goals.ensure(),
  ]);
  return { program, detail, logs, exercises, sessionTypes, modalities, cardioTemplates, hrProfiles, example: examples[0] ?? null };
}

/** The new-program form (`/clients/[id]/programs/new`): the catalogue, schemes, session types and training goals, one call each. */
export async function loadNewProgram(api: TrainerApi, goals: GoalList) {
  const [exercises, schemes, sessionTypes, hiddenPresets] = await Promise.all([api.exercises(), api.schemes(), api.sessionTypes(), api.hiddenSchemePresets(), goals.ensure()]);
  return { exercises, schemes, sessionTypes, hiddenPresets };
}

/** The Generate form (`/clients/[id]/generate`): what its brief and the review read besides the member and their logs, one call each. */
export async function loadGenerateForm(api: TrainerApi, goals: GoalList) {
  const [exercises, preferences, templates, weeksChoice, examples] = await Promise.all([
    api.exercises(),
    api.preferences(),
    api.instructionTemplates(),
    api.weeksChoice().catch(() => "same" as const),
    api.examples(),
    goals.ensure(),
  ]);
  return { exercises, preferences, templates, weeksChoice, examples };
}

/** The program page (`/programs/[id]`): the catalogue and session types; the training goals only where the goal can be picked. */
export async function loadProgramEditing(api: TrainerApi, goals: GoalList | null) {
  const [exercises, sessionTypes] = await Promise.all([api.exercises(), api.sessionTypes(), goals?.ensure()]);
  return { exercises, sessionTypes };
}

/** Settings → Team (the owner): the team, its people and its history come back in one call, however many are in it. */
export function loadTeamPage(api: TrainerApi) {
  return api.team();
}
