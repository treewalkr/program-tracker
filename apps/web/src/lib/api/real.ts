import type {
  AliasDto,
  ChainWeekDto,
  ChatMessageDto,
  ClientPortalDto,
  ClientMessageDto,
  ClientDto,
  ClientOverviewDto,
  PlanThreadDto,
  ExerciseDto,
  GenerationDto,
  PendingGenerationDto,
  DraftEditResultDto,
  GlossaryTermDto,
  HistoryEntryDto,
  ImportDto,
  ImportHistorySavedDto,
  ImportSummaryDto,
  InstructionTemplateDto,
  LlmVerdictDto,
  LlmNoteDto,
  CoachingRuleDto,
  LearnedDto,
  KineticChainDto,
  PeriodizationSchemeDto,
  PreferencesDto,
  ProgramDto,
  ProgramExampleDto,
  ProviderDto,
  RosterPageDto,
  RoleLabelDto,
  SavedLogDto,
  SessionLogDto,
  SessionLogInput,
  SessionTypeDto,
  TrainingGoalDto,
  SignalDto,
  TrainerApi,
  ExistingLogDto,
  AssessmentDto,
  CardioTemplateDto,
  CardioTemplatesDto,
  DisplayUnitsDto,
  HrProfileDto,
  LogReviewDto,
  ModalityDto,
  TeamViewDto,
} from "./types";
import { DuplicateLogError } from "./types";
import type { DeloadSettings, PortalPermissionSet, WeeksChoice } from "@pt/shared";
import { browser } from "$app/environment";
import { toLogin } from "./auth";
import { client } from "./treaty";
import { trainerWire } from "./wire";
import { apiFailure } from "./errors";

/**
 * Eden result → thrown Error, preserving the API's `error` message envelope
 * (4xx); a 5xx or no answer at all gets plain words (`apiFailure`).
 * `data` is `unknown` and each call site names its wire type; trainerWire
 * turns revived Dates back into ISO strings and reads session kinds through
 * the alias.
 */
async function unwrap<T>(
  p: Promise<{ data: unknown; error: { value: unknown; status?: unknown } | null; headers?: unknown }>
): Promise<T> {
  const { data, error, headers } = await p;
  if (error) {
    const value = error.value as { error?: string; issues?: unknown } | string | null;
    const code = typeof error.status === "number" ? error.status : "unknown";
    // session expired mid-use — back to sign-in, then here again
    if (code === 401 && browser) window.location.assign(toLogin(new URL(window.location.href)));
    // validation detail rides along so forms can point at the offending field
    const issues = typeof value === "object" && value ? value.issues : undefined;
    // a 409 duplicate log names the log it collides with
    const existing = typeof value === "object" && value && "existing" in value ? trainerWire(value.existing) : undefined;
    // a 5xx or a dropped connection reads in plain words, never its raw body
    throw Object.assign(apiFailure(error, headers as HeadersInit | undefined), { issues, existing });
  }
  return trainerWire(data) as T;
}

/** Eden revives calendar days into Dates (and trainerWire back into full ISO); pages want YYYY-MM-DD. */
const day = <T extends string | null | undefined>(v: T): T => (typeof v === "string" ? (v.slice(0, 10) as T) : v);
const hrProfileDay = (p: HrProfileDto): HrProfileDto => ({ ...p, effectiveFrom: day(p.effectiveFrom), maxHrTestedOn: day(p.maxHrTestedOn) });
const assessmentDay = (a: AssessmentDto): AssessmentDto => ({ ...a, testedOn: day(a.testedOn) });

/** Wire-up against the running Elysia API via Eden Treaty. Enabled via PUBLIC_API_MODE=live. */
export const realApi: TrainerApi = {
  apiBuild: async () => (await unwrap<{ build: string }>(client.v1.meta.get())).build,
  providers: async () =>
    (await unwrap<{ providers: ProviderDto[] }>(client.v1.ai.providers.get())).providers,
  clients: () => unwrap<ClientDto[]>(client.v1.clients.get()),
  clientsOverview: () => unwrap<ClientOverviewDto[]>(client.v1.clients.overview.get()),
  planThreads: async (clientId) =>
    (await unwrap<PlanThreadDto[]>(client.v1.plan.threads.get({ query: clientId ? { clientId } : {} }))).map((r) =>
      r.program ? { ...r, program: { ...r.program, startsOn: day(r.program.startsOn), endsOn: day(r.program.endsOn) } } : r
    ),
  roster: async (query) => {
    const page = await unwrap<RosterPageDto>(client.v1.clients.roster.get({ query }));
    // Eden revives the calendar day into a Date; hand pages the YYYY-MM-DD the API sent.
    return { ...page, items: page.items.map((c) => ({ ...c, lastSessionAt: c.lastSessionAt?.slice(0, 10) ?? null })) };
  },
  client: (id) =>
    unwrap<{ client: ClientDto; currentProgram: ProgramDto | null; programs: ProgramDto[] }>(
      client.v1.clients({ id }).get()
    ),
  createClient: (input) => unwrap<ClientDto>(client.v1.clients.post(input)),
  updateClient: (id, patch) => unwrap<ClientDto>(client.v1.clients({ id }).patch(patch)),
  weeksChoice: async () => (await unwrap<{ choice: WeeksChoice }>(client.v1.account["weeks-choice"].get())).choice,
  setWeeksChoice: async (choice) => (await unwrap<{ choice: WeeksChoice }>(client.v1.account["weeks-choice"].put({ choice }))).choice,
  deloadSettings: () => unwrap<DeloadSettings>(client.v1.account.deload.get()),
  setDeloadSettings: (settings) => unwrap<DeloadSettings>(client.v1.account.deload.put(settings)),
  resetDeloadSettings: () => unwrap<DeloadSettings>(client.v1.account.deload.delete()),
  setClientDeload: (id, settings) => unwrap<ClientDto>(client.v1.clients({ id }).deload.put(settings)),
  resetClientDeload: (id) => unwrap<ClientDto>(client.v1.clients({ id }).deload.delete()),
  team: () => unwrap<TeamViewDto>(client.v1.team.get()),
  renameTeam: (name) => unwrap<TeamViewDto>(client.v1.team.put({ name })),
  inviteToTeam: (email, role) => unwrap<TeamViewDto>(client.v1.team.members.post({ email, role })),
  setTeamRole: (memberId, role) => unwrap<TeamViewDto>(client.v1.team.members({ memberId }).patch({ role })),
  removeFromTeam: (memberId) => unwrap<TeamViewDto>(client.v1.team.members({ memberId }).delete()),
  leaveTeam: () => unwrap<{ lockedOut: boolean }>(client.v1.team.membership.delete()),

  program: (id) => unwrap<ProgramDto>(client.v1.programs({ id }).get()),
  programs: (clientId) => unwrap<ProgramDto[]>(client.v1.programs.get({ query: { clientId } })),
  saveProgram: (id, weeks, phasing, baseVersion) =>
    unwrap<ProgramDto>(
      client.v1.programs({ id }).put({
        weeks,
        ...(phasing === undefined ? {} : { phasing }),
        ...(baseVersion === undefined ? {} : { baseVersion }),
      })
    ),
  createProgram: (input) =>
    unwrap<ProgramDto>(
      client.v1.programs.post({
        ...input,
        createdFromProgramId: input.createdFromProgramId ?? undefined,
      })
    ),
  setProgramStatus: (id, status, startsOn) =>
    unwrap<ProgramDto>(client.v1.programs({ id }).status.patch(startsOn ? { status, startsOn } : { status })),
  setProgramStartsOn: (id, startsOn) =>
    unwrap<ProgramDto>(client.v1.programs({ id })["starts-on"].patch({ startsOn })),
  deleteProgram: (id) => unwrap<void>(client.v1.programs({ id }).delete()),
  saveProgramDirection: (id, direction) =>
    unwrap<ProgramDto>(client.v1.programs({ id }).direction.patch({ direction })),
  saveProgramGoal: (id, goalId) => unwrap<ProgramDto>(client.v1.programs({ id }).goal.patch({ goalId })),

  examples: async (programId) =>
    (
      await unwrap<{ examples: ProgramExampleDto[]}>(
        client.v1.examples.get({ query: programId ? { programId } : {} })
      )
    ).examples,
  createExample: (input) => unwrap<ProgramExampleDto>(client.v1.examples.post(input)),
  updateExample: (id, patch) => unwrap<ProgramExampleDto>(client.v1.examples({ id }).patch(patch)),
  deleteExample: (id) => unwrap<void>(client.v1.examples({ id }).delete()),

  exercises: (q) => unwrap<ExerciseDto[]>(client.v1.exercises.get({ query: q ? { q } : {} })),
  createExercise: (input) => unwrap<ExerciseDto>(client.v1.exercises.post(input)),
  patchExercise: (id, input) => unwrap<ExerciseDto>(client.v1.exercises({ id }).patch(input)),
  deleteExercise: (id) => unwrap<void>(client.v1.exercises({ id }).delete()),

  sessionTypes: () => unwrap<SessionTypeDto[]>(client.v1["session-types"].get()),
  createSessionType: (input) => unwrap<SessionTypeDto>(client.v1["session-types"].post(input)),
  patchSessionType: (id, input) => unwrap<SessionTypeDto>(client.v1["session-types"]({ id }).patch(input)),
  deleteSessionType: (id) => unwrap<void>(client.v1["session-types"]({ id }).delete()),
  trainingGoals: () => unwrap<TrainingGoalDto[]>(client.v1["training-goals"].get()),
  createTrainingGoal: (name) => unwrap<TrainingGoalDto>(client.v1["training-goals"].post({ name })),
  patchTrainingGoal: (id, patch) => unwrap<TrainingGoalDto>(client.v1["training-goals"]({ id }).patch(patch)),
  deleteTrainingGoal: (id) => unwrap<void>(client.v1["training-goals"]({ id }).delete()),

  history: async (clientId) =>
    (await unwrap<{ history: HistoryEntryDto[] }>(client.v1.logs.history.get({ query: { clientId } }))).history,
  sessionLogs: (clientId, programId, opts) =>
    unwrap<SessionLogDto[]>(
      client.v1.logs.sessions.get({
        query: {
          clientId,
          ...(programId ? { programId } : {}),
          ...(opts?.from ? { from: opts.from } : {}),
          ...(opts?.limit ? { limit: opts.limit } : {}),
        },
      }),
    ),
  logSession: async (input: SessionLogInput) => {
    try {
      return await unwrap<SavedLogDto>(client.v1.logs.sessions.post(input));
    } catch (err) {
      const e = err as Error & { status?: unknown; existing?: ExistingLogDto };
      if (e.status === 409 && e.existing) throw new DuplicateLogError(e.existing);
      throw err;
    }
  },
  deleteSessionLog: (id) => unwrap<void>(client.v1.logs.sessions({ id }).delete()),
  reviewSessionLog: (id, input) => unwrap<LogReviewDto>(client.v1.logs.sessions({ id }).review.patch(input)),

  hrProfiles: async (clientId) =>
    (await unwrap<HrProfileDto[]>(client.v1.clients({ id: clientId })["hr-profiles"].get())).map(hrProfileDay),
  createHrProfile: async (clientId, input) =>
    hrProfileDay(await unwrap<HrProfileDto>(client.v1.clients({ id: clientId })["hr-profiles"].post({ ...input, zones: input.zones ?? undefined }))),
  assessments: async (clientId) =>
    (await unwrap<AssessmentDto[]>(client.v1.clients({ id: clientId }).assessments.get())).map(assessmentDay),
  createAssessment: async (clientId, input) =>
    assessmentDay(await unwrap<AssessmentDto>(client.v1.clients({ id: clientId }).assessments.post(input))),
  patchAssessment: async (clientId, id, patch) =>
    assessmentDay(await unwrap<AssessmentDto>(client.v1.clients({ id: clientId }).assessments({ assessmentId: id }).patch(patch))),
  deleteAssessment: (clientId, id) =>
    unwrap<void>(client.v1.clients({ id: clientId }).assessments({ assessmentId: id }).delete()),

  modalities: () => unwrap<ModalityDto[]>(client.v1.modalities.get()),
  createModality: (input) => unwrap<ModalityDto>(client.v1.modalities.post(input)),
  patchModality: (id, patch) => unwrap<ModalityDto>(client.v1.modalities({ id }).patch(patch)),
  deleteModality: (id) => unwrap<void>(client.v1.modalities({ id }).delete()),
  cardioTemplates: () => unwrap<CardioTemplatesDto>(client.v1["cardio-templates"].get()),
  createCardioTemplate: (input) =>
    unwrap<CardioTemplateDto>(client.v1["cardio-templates"].post({ ...input, basedOn: input.basedOn ?? undefined })),
  patchCardioTemplate: (id, patch) => unwrap<CardioTemplateDto>(client.v1["cardio-templates"]({ id }).patch(patch)),
  deleteCardioTemplate: (id) => unwrap<void>(client.v1["cardio-templates"]({ id }).delete()),
  setCardioPresetHidden: async (key, hidden) =>
    (await unwrap<{ hidden: string[] }>(client.v1["cardio-templates"].presets({ key }).put({ hidden }))).hidden,

  displayUnits: () => unwrap<DisplayUnitsDto>(client.v1.account.units.get()),
  setDisplayUnits: (units) => unwrap<DisplayUnitsDto>(client.v1.account.units.put(units)),
  clientPortal: (id) => unwrap<ClientPortalDto>(client.v1.clients({ id }).portal.get()),
  enableClientPortal: (id) => unwrap<ClientPortalDto>(client.v1.clients({ id }).portal.post()),
  resetClientPortal: (id) => unwrap<ClientPortalDto>(client.v1.clients({ id }).portal.reset.post()),
  disableClientPortal: (id) => unwrap<ClientPortalDto>(client.v1.clients({ id }).portal.delete()),
  setClientPortalPermissions: (id, patch) => unwrap<{ permissions: PortalPermissionSet }>(client.v1.clients({ id }).portal.permissions.patch(patch)),

  instructionTemplates: async () =>
    (await unwrap<{ templates: InstructionTemplateDto[] }>(client.v1.ai["prompt-templates"].get())).templates,
  createInstructionTemplate: (input) =>
    unwrap<InstructionTemplateDto>(client.v1.ai["prompt-templates"].post(input)),
  updateInstructionTemplate: (id, input) =>
    unwrap<InstructionTemplateDto>(client.v1.ai["prompt-templates"]({ id }).put(input)),
  deleteInstructionTemplate: (id) =>
    unwrap<void>(client.v1.ai["prompt-templates"]({ id }).delete()),

  schemes: async () =>
    (await unwrap<{ schemes: PeriodizationSchemeDto[] }>(client.v1.schemes.get())).schemes,
  createScheme: (input) => unwrap<PeriodizationSchemeDto>(client.v1.schemes.post(input)),
  updateScheme: (id, input) => unwrap<PeriodizationSchemeDto>(client.v1.schemes({ id }).put(input)),
  deleteScheme: (id) => unwrap<void>(client.v1.schemes({ id }).delete()),
  hiddenSchemePresets: async () =>
    (await unwrap<{ hidden: string[] }>(client.v1.schemes.presets.hidden.get())).hidden,
  setSchemePresetHidden: async (key, hidden) =>
    (await unwrap<{ hidden: string[] }>(client.v1.schemes.presets({ key }).put({ hidden }))).hidden,

  notifications: async () =>
    (await unwrap<{ signals: SignalDto[] }>(client.v1.notifications.get())).signals,
  snoozeSignal: (id, until) =>
    unwrap<void>(client.v1.notifications({ signalId: id }).snooze.put({ until })),

  generate: (input) => unwrap<GenerationDto>(client.v1.ai.generate.post(input)),
  fillProgram: ({ programId, ...rest }) => unwrap<GenerationDto>(client.v1.ai.fill.post({ ...rest, basedOnProgramId: programId })),
  generations: (clientId) =>
    unwrap<GenerationDto[]>(client.v1.ai.generations.get({ query: { clientId } })),
  pendingGenerations: () => unwrap<PendingGenerationDto[]>(client.v1.ai.generations.pending.get()),
  generation: (id) => unwrap<GenerationDto>(client.v1.ai.generations({ id }).get()),
  savePhasing: (generationId, phasing) =>
    unwrap<GenerationDto>(client.v1.ai.generations({ id: generationId }).phasing.post({ phasing })),
  editDraft: (generationId, ops) =>
    unwrap<DraftEditResultDto>(client.v1.ai.generations({ id: generationId }).edit.post({ ops })),
  reviseGeneration: (id, message) =>
    unwrap<GenerationDto>(client.v1.ai.generations({ id }).revise.post({ message })),
  approveGeneration: (id) => unwrap<ProgramDto>(client.v1.ai.generations({ id }).approve.post()),
  rejectGeneration: (id, reason) =>
    unwrap<GenerationDto>(
      client.v1.ai.generations({ id }).reject.post(reason ? { reason } : {})
    ),
  cancelGeneration: (id) =>
    unwrap<GenerationDto>(client.v1.ai.generations({ id }).cancel.post()),

  createImport: (input) => unwrap<ImportDto>(client.v1.ai.imports.post(input)),
  importRow: (id) => unwrap<ImportDto>(client.v1.ai.imports({ id }).get()),
  imports: (clientId) => unwrap<ImportSummaryDto[]>(client.v1.ai.imports.get({ query: { clientId } })),
  cancelImport: (id) => unwrap<ImportDto>(client.v1.ai.imports({ id }).cancel.post()),
  saveImportHistory: (id, input) => unwrap<ImportHistorySavedDto>(client.v1.ai.imports({ id }).history.post(input)),
  undoImportHistory: (id) => unwrap<{ removed: number }>(client.v1.ai.imports({ id }).history.delete()),
  saveAliases: async (items) => {
    await unwrap<unknown>(client.v1.vocabulary.aliases.post({ items }));
  },
  aliases: () => unwrap<AliasDto[]>(client.v1.vocabulary.aliases.get()),
  patchAlias: (id, exerciseId) => unwrap<AliasDto>(client.v1.vocabulary.aliases({ id }).patch({ exerciseId })),
  deleteAlias: async (id) => {
    await unwrap<unknown>(client.v1.vocabulary.aliases({ id }).delete());
  },
  glossary: () => unwrap<GlossaryTermDto[]>(client.v1.vocabulary.glossary.get()),
  createGlossaryTerm: (input) => unwrap<GlossaryTermDto>(client.v1.vocabulary.glossary.post(input)),
  patchGlossaryTerm: (id, patch) => unwrap<GlossaryTermDto>(client.v1.vocabulary.glossary({ id }).patch(patch)),
  deleteGlossaryTerm: async (id) => {
    await unwrap<unknown>(client.v1.vocabulary.glossary({ id }).delete());
  },
  roleLabels: () => unwrap<RoleLabelDto[]>(client.v1.vocabulary["role-labels"].get()),
  createRoleLabel: (input) => unwrap<RoleLabelDto>(client.v1.vocabulary["role-labels"].post(input)),
  patchRoleLabel: (idOrKey, patch) => unwrap<RoleLabelDto>(client.v1.vocabulary["role-labels"]({ id: idOrKey }).patch(patch)),
  archiveRoleLabel: (id) => unwrap<RoleLabelDto>(client.v1.vocabulary["role-labels"]({ id }).delete()),

  preferences: async () =>
    (
      await unwrap<{ preferences: PreferencesDto[] }>(
        client.v1.ai.preferences.get()
      )
    ).preferences,
  distillPreferences: (input) =>
    unwrap<PreferencesDto>(client.v1.ai.preferences.distill.post(input)),
  deletePreference: (id) =>
    unwrap<void>(client.v1.ai.preferences({ id }).delete()),

  generateClientMessage: (input) =>
    unwrap<ClientMessageDto>(client.v1["client-messages"].generate.post(input)),
  clientMessages: (clientId) =>
    unwrap<ClientMessageDto[]>(client.v1["client-messages"].get({ query: { clientId } })),
  clientMessage: (id) => unwrap<ClientMessageDto>(client.v1["client-messages"]({ id }).get()),
  approveClientMessage: (id, text) =>
    unwrap<ClientMessageDto>(
      client.v1["client-messages"]({ id }).approve.post(text !== undefined ? { text } : {})
    ),
  rejectClientMessage: (id) =>
    unwrap<ClientMessageDto>(client.v1["client-messages"]({ id }).reject.post()),

  chains: async () => {
    const res = await unwrap<{
      chains: (KineticChainDto & {
        trainerId?: string;
        createdAt?: string;
        updatedAt?: string;
      })[];
    }>(client.v1.chains.get());
    return res.chains.map((c) => ({
      id: c.id,
      name: c.name,
      muscleGroups: c.muscleGroups,
      sortOrder: c.sortOrder,
    }));
  },
  updateChain: async (id, input) => {
    const row = await unwrap<
      KineticChainDto & {
        trainerId?: string;
        createdAt?: string;
        updatedAt?: string;
      }
    >(client.v1.chains({ id }).put(input));
    return {
      id: row.id,
      name: row.name,
      muscleGroups: row.muscleGroups,
      sortOrder: row.sortOrder,
    };
  },
  chainWeek: (clientId) =>
    unwrap<ChainWeekDto>(client.v1.chains.week.get({ query: { clientId } })),

  chatMessages: async (clientId) =>
    (await unwrap<{ messages: ChatMessageDto[] }>(client.v1.ai.chat.get({ query: { clientId } }))).messages,
  sendChatMessage: async (input) =>
    (await unwrap<{ messages: ChatMessageDto[] }>(client.v1.ai.chat.post(input))).messages,
  chatTurn: (input) =>
    unwrap<{ messages: ChatMessageDto[]; generation: GenerationDto | null }>(client.v1.ai.chat.turn.post(input)),
  buildProposal: (messageId, opts) =>
    unwrap<{ messages: ChatMessageDto[]; generation: GenerationDto }>(
      client.v1.ai.chat.proposals({ messageId }).build.post(opts)
    ),
  clearChat: (clientId) => unwrap<void>(client.v1.ai.chat.delete({}, { query: { clientId } })),

  rateLlmOutput: (input) => unwrap<LlmVerdictDto & LearnedDto>(client.v1.ai.feedback.post(input)),
  clearLlmVerdict: async (subjectKind, subjectId) => {
    await unwrap<unknown>(client.v1.ai.feedback.delete({}, { query: { subjectKind, subjectId } }));
  },
  llmVerdicts: async (subjectIds) =>
    subjectIds.length === 0
      ? []
      : (
          await unwrap<{ verdicts: LlmVerdictDto[] }>(
            client.v1.ai.feedback.get({ query: { subjectIds: subjectIds.join(",") } })
          )
        ).verdicts,
  recordLlmSignal: async (input) => {
    await unwrap<unknown>(client.v1.ai.feedback.post(input));
  },

  addNote: (input) => unwrap<{ note: LlmNoteDto } & LearnedDto>(client.v1.ai.feedback.notes.post(input)),
  llmNotes: async (subjectIds) =>
    subjectIds.length === 0
      ? []
      : (
          await unwrap<{ notes: LlmNoteDto[] }>(
            client.v1.ai.feedback.notes.get({ query: { subjectIds: subjectIds.join(",") } })
          )
        ).notes,
  applyNote: (noteId) => unwrap<GenerationDto>(client.v1.ai.feedback.notes({ id: noteId }).apply.post()),

  coachingRules: async () => (await unwrap<{ rules: CoachingRuleDto[] }>(client.v1.ai.rules.get())).rules,
  createCoachingRule: (input) => unwrap<CoachingRuleDto>(client.v1.ai.rules.post(input)),
  updateCoachingRule: (id, patch) => unwrap<CoachingRuleDto>(client.v1.ai.rules({ id }).patch(patch)),
  confirmCoachingRule: (id, input) => unwrap<CoachingRuleDto>(client.v1.ai.rules({ id }).confirm.post(input)),
  dismissCoachingRule: (id) => unwrap<CoachingRuleDto>(client.v1.ai.rules({ id }).dismiss.post()),
  deleteCoachingRule: async (id) => {
    await unwrap<unknown>(client.v1.ai.rules({ id }).delete());
  },
  extractChatRule: (input) => unwrap<CoachingRuleDto>(client.v1.ai.rules.extract.post(input)),
};
