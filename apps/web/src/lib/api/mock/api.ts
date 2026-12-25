import { mockTeamApi } from "./team";
import { carriedReview, DeloadSettings as DeloadSettingsSchema, normalizeKind, orderPatterns, primaryPattern, schemePreset, DEFAULT_PAGE_LIMIT, PAGE_LIMITS, isPageLimit, pageOf, weekOf, PENDING_GENERATIONS_LIMIT, STALE_PENDING_MS, startsOnIssue, localDateOf, planBlockPosition, skipsWholeSession } from "@pt/shared";
import { asRelease1, withKindAlias } from "./kindAlias";
import { mockPortalPermissions, setMockPortalPermissions } from "./portalPermissions";
import {
  AiProgramDraft as AiProgramDraftSchema,
  draftWeek,
  fitBlocks,
  orderByBlock,
  fillLockedWeeks,
  isAlternating,
  loggedWeeks,
  weekDraftRefusal,
  withSoundIds,
  type ProgramWeek,
  programWeekToDraftWeek,
  type SignalProgram,
  MAX_AI_BLOCK_WEEKS,
  nextBlockWeeks,
  mergeWeekChanges,
  resizeDraftWeeks,
  applyDraftEdit,
  DraftEditError,
  DraftEditOps,
  canonicalDraft,
  draftEditNote,
  draftEditRevisionMessage,
  foldDraftEdit,
  sameDraft,
  aiDraftToDiffSource,
  cardioBehindSignal,
  cardioTargetEnded,
  cardioWeekStart,
  painFlagSignals,
  lowReadinessSignals,
  bySeverity,
  clientLogSignals,
  clientNoteSignals,
  FEED_ONLY_KINDS,
  chainSetCounts,
  DELOAD_RULES,
  DEFAULT_DELOAD,
  deloadRulesText,
  effectiveDeload,
  type DeloadSettings,
  type WeeksChoice,
  computeSignals,
  diffRowsToText,
  diffSources,
  draftNoticeText,
  estimate1rm,
  KINETIC_CHAIN_DEFAULTS,
  KineticChainInput,
  KNOWN_PROVIDERS,
  normalizeTypeName,
  normalizeGoalName,
  TRAINING_GOAL_NAME_MAX,
  TRAINING_GOAL_PRESETS,
  SESSION_TYPE_PRESETS,
  mockApplyProposal,
  scopeToProposal,
  lockPhasing,
  diffDrafts,
  mockChatReply,
  mockDistillPreferences,
  mockProposal,
  mockReviseDraft,
  programWeeksToDiffSource,
  ProgramWeeksDocument,
  selectExamples,
  normalizeGroups,
  shownExerciseOrder,
  placeWeeks,
  sessionKey,
  stampWeeks,
  weekSummary,
  anchorText,
  mockExtractRule,
  noteRevisionText,
  type PreferenceSignal, DEFAULT_PROVIDER_ID,
  IMPORT_MAX_CHARS,
  buildImportResult,
  chunkLines,
  importLines,
  EXERCISE_ROLE_INFO,
  isBuiltinRole,
  mergeRoleLabels,
  overrideRowName,
  rankAfter,
  fixDraftRoles,
  type RoleLabelRowLike,
  type Equipment,
  type MovementPattern,
  type MuscleGroup,
  matchExercise,
  mockImportExtraction,
  legacyNormalizeAlias,
  normalizeAlias,
  type ImportChunkOutcome,
  DEFAULT_GLOSSARY,
  glossaryAbbreviations,
  mergeGlossary,
  type GlossaryRowLike,
  addDays,
  buildHistory as buildImportHistory,
  isIsoDate,
  cardioLogIssues,
  logPrepCheck,
  repsLimitIssues,
  timedSlotIds,
  CardioTemplatePrescription,
  cardioTemplatePreset,
  CARDIO_TEMPLATE_PRESETS,
  DEFAULT_DISPLAY_UNITS,
  displayUnitsOf,
  DisplayUnits as DisplayUnitsSchema,
  estimateVo2,
  HrProfileInput as HrProfileInputSchema,
  MODALITY_PRESETS,
  profileOn,
  profileZones,
  ProgramWeeksWrite,
  upgradeCardioLog,
  withDurationMin,
  type DisplayUnits,
  type LogPrescription,
} from "@pt/shared";
import type { Signal as SignalDto } from "@pt/shared";
import type {
  AiDraftDto,
  AliasDto,
  GlossaryTermDto,
  ChainWeekDto,
  ChatMessageDto,
  ClientDto,
  ClientPortalDto,
  ClientMessageDto,
  ExerciseDto,
  GenerationDto,
  DraftEditResultDto,
  HistoryEntryDto,
  ImportDto,
  InstructionTemplateDto,
  KineticChainDto,
  LlmVerdictDto,
  LlmNoteDto,
  CoachingRuleDto,
  LearnedDto,
  LlmSubjectKindDto,
  NoteAnchorDto,
  NoteScopeDto,
  PeriodizationSchemeDto,
  PreferencesDto,
  ProgramDto,
  ProgramExampleDto,
  ProgramPhasingDto,
  ProgramSessionDto,
  ProgramWeekDto,
  AiDraftSessionDto,
  AiDraftWeekDto,
  SessionLogInput,
  SessionTypeDto,
  TrainingGoalDto,
  RoleLabelDto,
  RosterPageDto,
  RosterQuery,
  TrainerApi,
  AssessmentDto,
  CardioTemplateDto,
  HrProfileDto,
  ModalityDto,
} from "../types";
import { revisionChain } from "../../generation";
import { mockBlock, mockFillWeeks, type LegacyMockDraft } from "./blockDraft";
import { activeSignals, snoozeUntil } from "../../signals";
import {
  clients as seedClients,
  examples as seedExamples,
  exercises,
  logs as seedLogs,
  patternOf,
  programs as seedPrograms,
  schemes as seedSchemes,
  assessments as seedAssessments,
  hrProfiles as seedHrProfiles,
  planScenarioClient,
  type StoredLog,
  goalPresetId,
} from "./data";
import { bigRoster } from "./bigRoster";
import { mockFeatureOn, mockInTeam, mockScenarioName, mockTeamCan } from "./scenario";
import { DuplicateLogError, type OverviewLogDto, type SessionFlagDto, type SessionLogDto } from "../types";

import { uuid } from "$lib/uuid";
function mockUnits(): DisplayUnits {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem("pt.displayUnits");
    return raw ? displayUnitsOf(JSON.parse(raw)) : { ...DEFAULT_DISPLAY_UNITS };
  } catch {
    return { ...DEFAULT_DISPLAY_UNITS };
  }
}
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Demo-only switches a brief can carry, for trying the slow and broken paths in the browser:
 * `#slow` holds a draft for 20 s (time to press Cancel), `#fail` ends it as a provider error.
 */
function demoSwitches(instructions: string | null | undefined): { slow: boolean; fail: boolean } {
  const s = instructions ?? "";
  return { slow: /#slow\b/i.test(s), fail: /#fail\b/i.test(s) };
}

/** A draft that hit `#fail`: a provider error, as the real API stores one. */
function demoFail(gen: GenerationDto): GenerationDto {
  gen.status = "failed_provider";
  gen.error = "The model stopped responding before the draft was finished. (demo: the brief asked to fail)";
  return structuredClone(gen);
}

/** A stored log as the API serializes it — copies, so callers can't reach into state. */
const logDto = (l: StoredLog): SessionLogDto => ({
  id: l.sessionLogId,
  clientId: l.clientId,
  programId: l.programId,
  programSessionId: l.programSessionId ?? null,
  date: l.date,
  kind: l.kind ?? "exercises",
  cardio: l.cardio ? { ...l.cardio } : null,
  notes: l.notes ?? null,
  perceivedEnergy: l.perceivedEnergy ?? null,
  readiness: l.readiness ? { ...l.readiness } : null,
  flags: l.flags ? l.flags.map((f) => ({ ...f })) : null,
  durationMin: l.durationMin ?? null,
  prepDone: [...(l.prepDone ?? [])],
  prescription: l.prescription ? structuredClone(l.prescription) : null,
  reviewedAt: l.reviewedAt ?? null,
  reviewedBy: l.reviewedBy ?? null,
  trainerFeedback: l.trainerFeedback ?? null,
  sets: l.sets.map((s) => ({ ...s })),
  loggedBy: l.loggedBy ?? "trainer",
  enteredBy: l.enteredBy ?? null,
});

/** Logs a Replace removed, by the `restore` text it handed back: the mock of the API's signed copy. */
const removedLogs = new Map<string, StoredLog>();

/** A log as the overview sends it: what the week strips read, from the full log. */
const overviewLog = (l: StoredLog): OverviewLogDto => {
  const { programId, programSessionId, date, kind, cardio, flags, sets } = logDto(l);
  return {
    programId,
    programSessionId,
    date,
    kind,
    cardio,
    flags,
    sets: sets.map(({ programExerciseId, exerciseId, type, weightKg, reps }) => ({ programExerciseId: programExerciseId ?? null, exerciseId, type, weightKg, reps })),
  };
};

const seedTemplates: InstructionTemplateDto[] = [
  {
    id: "tpl-beginner-caps",
    name: "Beginner — conservative caps",
    content:
      "Rules:\n- Cap all working sets at RPE 8; never prescribe RPE 9–10.\n- Progress main lifts by smallest available jump (2.5 kg lower-body, 1–2.5 kg upper-body).\n- Keep at least one repetition in reserve on the final set of each exercise.",
    updatedAt: "2026-09-20T09:00:00Z",
  },
  {
    id: "tpl-block-structure",
    name: "Block structure conventions",
    content:
      `Steps:\n- 4-week blocks: 3 accumulation weeks, then 1 deload week: ${DELOAD_RULES}.\n` +
      "- Each session: 2–4 working sets per main lift.\n- Order: main compound first, accessories after, core last.",
    updatedAt: "2026-09-18T14:30:00Z",
  },
  {
    id: "tpl-home-gym",
    name: "Home-gym equipment constraints",
    content:
      "Constraints:\n- Only: barbell, adjustable dumbbells up to 40 kg, pull-up bar, bench.\n- No machines, no cables, no specialty bars.\n- Substitute any machine movement with a free-weight equivalent.",
    updatedAt: "2026-09-15T18:00:00Z",
  },
];

const seedPreferences: PreferencesDto[] = [
  {
    id: "pref-trainer-style",
    clientId: null,
    clientName: null,
    document:
      `Rules:\n- Prefer free-weight compound movements first in every session; machines only as accessories.\n- Cap main-lift top sets at RPE 8; progress by 2.5 kg when all target reps are hit.\n- 4-week blocks: 3 accumulation weeks, then a deload week: ${DELOAD_RULES}.`,
    providerId: "zai",
    model: "glm-5.3-flash",
    updatedAt: "2026-10-20T08:00:00Z",
  },
];

const CHAIN_IDS = [
  "chain-intrinsic",
  "chain-deep-longitudinal",
  "chain-lateral",
  "chain-posterior-oblique",
  "chain-anterior-oblique",
];

const seedChains: KineticChainDto[] = KINETIC_CHAIN_DEFAULTS.map((c, i) => ({
  id: CHAIN_IDS[i],
  name: c.name,
  muscleGroups: [...c.muscleGroups],
  sortOrder: c.sortOrder,
}));

interface MockAliasRow {
  id: string;
  alias: string;
  exerciseId: string;
  /** null = global. */
  trainerId: string | null;
  source: string;
}

/** A few global seed aliases (migration 0041) onto the demo library, by name; missing names skipped. */
const MOCK_GLOBAL_ALIASES: [alias: string, exercise: string][] = [
  ["squat", "Back Squat"],
  ["bench", "Bench Press"],
  ["bb row", "Barbell Row"],
  ["rdl", "Romanian Deadlift"],
  ["ohp", "Overhead Press"],
  ["bss", "Bulgarian Split Squat"],
  ["lat pull down", "Lat Pulldown"],
  ["low row", "Seated Cable Row"],
  ["seated row", "Seated Cable Row"],
  ["chinup", "Chin-up"],
];

/** Mutable in-memory demo state. Reset by reloading the page module. */
/** A mock client as the API sends it: its override plus the rule in force. */
const clientDto = (c: ClientDto): ClientDto => ({
  ...c,
  deloadSettings: c.deloadSettings ?? null,
  effectiveDeload: effectiveDeload(state.deload, c.deloadSettings),
});

/** `?mock=roster`: one trainer with 25 members instead of the three demo ones (bigRoster.ts); a team's account in the `?team=` demo too. */
const roster = mockScenarioName() === "roster" || mockInTeam() ? bigRoster() : null;
/** Demo exercise ids ("ex-squat") as uuids the draft-edit schema takes, and back. */
const standIns = new Map<string, string>();
const demoIds = new Map<string, string>();
function toStandIn(id: string): string {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return id;
  let u = standIns.get(id);
  if (!u) {
    u = `00000000-0000-4000-8000-${String(standIns.size + 1).padStart(12, "0")}`;
    standIns.set(id, u);
    demoIds.set(u, id);
  }
  return u;
}
const fromStandIn = (id: string) => demoIds.get(id) ?? id;
/** A deep copy with every `exerciseId` string mapped. */
function swapExerciseIds<T>(v: T, map: (id: string) => string): T {
  return JSON.parse(JSON.stringify(v), (k, x) => (k === "exerciseId" && typeof x === "string" ? map(x) : x)) as T;
}

/** `?mock=plan`: the demo three plus a member with no program (the plan chat's first-block story). */
const planScenario = mockScenarioName() === "plan";
/** `?mock=ended`: Maya's six-week block started 45 days ago, so it ended three days ago (Maya also gets a cardio target). */
const endedScenario = mockScenarioName() === "ended";
const endedBlock = (p: ProgramDto): ProgramDto => {
  if (p.id !== "pg-maya-a") return p;
  const start = new Date(Date.now() - 45 * 86400_000);
  return { ...p, activatedAt: start.toISOString(), startsOn: localDateOf(start.getTime()) };
};

/** In `?mock=ended` Maya also has a cardio target and a ride yesterday, after her block's end,
 *  so the after-the-end cardio card (done only, no target) shows. */
const endedClient = (c: ClientDto): ClientDto => (c.id === "cl-maya" ? { ...c, cardioTarget: { unit: "sessions", value: 2 } } : c);
function endedRide(): (typeof seedLogs)[number] {
  const ride = seedLogs.find((l) => l.clientId === "cl-nok" && l.kind === "cardio")!;
  const date = localDateOf(Date.now() - 86400_000);
  return { ...ride, sessionLogId: `lg-maya-${date}-ride`, clientId: "cl-maya", programId: "pg-maya-a", programSessionId: null, prescription: null, loggedBy: "trainer", date };
}

const state = {
  /** The trainer's deload rule; null = the default. */
  deload: null as DeloadSettings | null,
  /** The generate page's last Weeks choice (trainers.last_weeks_choice). */
  weeksChoice: "same" as WeeksChoice,
  clients: roster ? roster.clients : planScenario ? [...seedClients, planScenarioClient] : endedScenario ? seedClients.map(endedClient) : [...seedClients],
  programs: roster ? roster.programs : endedScenario ? seedPrograms.map(endedBlock) : [...seedPrograms],
  logs: roster ? roster.logs : endedScenario ? [...seedLogs, endedRide()] : [...seedLogs],
  templates: [...seedTemplates],
  schemes: [...seedSchemes],
  /** Built-in scheme presets the trainer hid. */
  hiddenPresets: [] as string[],
  chains: seedChains.map((c) => ({ ...c, muscleGroups: [...c.muscleGroups] })),
  generations: [] as GenerationDto[],
  imports: [] as ImportDto[],
  aliases: [] as MockAliasRow[],
  glossary: DEFAULT_GLOSSARY.map((g, i) => ({ ...g, id: `gl-${i + 1}`, trainerId: null })) as GlossaryRowLike[],
  clientMessages: [] as ClientMessageDto[],
  preferences: [...seedPreferences] as PreferencesDto[],
  messages: [] as (ChatMessageDto & { clientId: string })[],
  examples: [...seedExamples] as ProgramExampleDto[],
  roleLabels: [] as RoleLabelRowLike[],
  /** Client portal access per client id; absent = off. The demo client starts on, seen yesterday. */
  portal: (roster?.portal ?? {
    "cl-nat": { token: "demo-nattapong", lastSeenAt: new Date(Date.now() - 86400_000).toISOString() },
  }) as Record<string, { token: string; lastSeenAt: string | null }>,
  /** The presets every trainer gets, plus one custom type (what the migration leaves Hypertrophy as). */
  sessionTypes: [
    ...SESSION_TYPE_PRESETS.map((p) => ({ id: `st-${p.key}`, name: p.name, format: p.format, presetKey: p.key, archivedAt: null })),
    { id: "st-hypertrophy", name: "Hypertrophy", format: "exercises", presetKey: null, archivedAt: null },
  ].map((t) => (t.format === "exercises" ? asRelease1(t) : t)) as Omit<SessionTypeDto, "usedIn">[], // stored release-1 style (kindAlias.ts)
  /** The nine presets every account gets, ids `tg-<key>`, plus one of the trainer's own. */
  trainingGoals: [
    ...TRAINING_GOAL_PRESETS.map((p) => ({ id: goalPresetId(p.key), name: p.name, presetKey: p.key as string | null, archivedAt: null as string | null })),
    { id: "tg-return-to-running", name: "Return to running", presetKey: null, archivedAt: null },
  ] as Omit<TrainingGoalDto, "usedIn">[],
  hrProfiles: structuredClone(seedHrProfiles),
  assessments: structuredClone(seedAssessments),
  /** Presets seeded as the API does on first read, ids `md-<key>`. */
  modalities: MODALITY_PRESETS.map((p, i) => ({
    id: `md-${p.key}`,
    name: p.name,
    metric: p.metric,
    presetKey: p.key as string | null,
    archivedAt: null as string | null,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
  })).concat({ id: "md-assault-bike", name: "Assault bike", metric: "none", presetKey: null, archivedAt: null, createdAt: "2026-02-03T09:12:41.000Z" }),
  cardioTemplates: [
    {
      id: "ct-hill-repeats",
      name: "Hill repeats",
      prescription: {
        targetRpe: 8,
        intervals: [
          { id: "warmup", type: "warmup", repeat: 1, durationSec: 600, hrZone: 2 },
          { id: "hills", type: "work", repeat: 6, durationSec: 60, rpe: 8, notes: "Steady climb, jog down", recovery: { type: "active_recovery", durationSec: 90 } },
          { id: "cooldown", type: "cooldown", repeat: 1, durationSec: 300, hrZone: 1 },
        ],
      },
      basedOn: "intervals",
      archivedAt: null,
      createdAt: "2026-10-02T09:00:00.000Z",
      updatedAt: "2026-10-02T09:00:00.000Z",
    },
  ] as Omit<CardioTemplateDto, "trainerId">[],
  hiddenCardioPresets: [] as string[],
  /** The demo keeps the last choice across reloads (the real API stores it per trainer). */
  units: mockUnits(),
};

/** Programs with a cardio session pointing at this modality (like the API's usage count). */
const modalityUsage = (id: string) =>
  state.programs.filter((p) => p.weeks.some((w) => w.sessions.some((s) => s.cardio?.modalityId === id))).length;
const modalityDto = (m: (typeof state.modalities)[number]): ModalityDto => ({
  id: m.id,
  name: m.name,
  metric: m.metric,
  presetKey: m.presetKey,
  archivedAt: m.archivedAt,
  usedIn: modalityUsage(m.id),
});
const templateDto = (t: (typeof state.cardioTemplates)[number]): CardioTemplateDto => ({ ...structuredClone(t), trainerId: "me" });
const validationError = (message: string) => Object.assign(new Error(message), { status: 422 });
const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });

/** The snapshot a new log keeps (like the API's logPrescription). */
/** Same movement-prep rule as the API: a set on a prep slot is a 422; only the session's prep ids are kept. */
export function mockPrepDone(programId: string, programSessionId: string | null | undefined, sets: readonly { programExerciseId?: string | null }[], ticked: readonly string[] | undefined): string[] {
  const session = programSessionId
    ? state.programs.find((p) => p.id === programId)?.weeks.flatMap((w) => w.sessions).find((x) => x.id === programSessionId)
    : null;
  const { prepSets, prepDone } = logPrepCheck(session, sets, ticked);
  if (prepSets.length) throw validationError("movement prep is a checklist: log sets on main work only");
  return prepDone;
}

/** Same rule as the API: a strength log holds no sets only when every main-work exercise carries a skip. */
export function mockSkipCheck(programId: string, input: { kind?: string | null; programSessionId?: string | null; sets: readonly unknown[]; flags?: readonly SessionFlagDto[] | null }): void {
  if (normalizeKind(input.kind ?? "exercises") !== "exercises" || input.sets.length > 0) return;
  const session = state.programs.find((p) => p.id === programId)?.weeks.flatMap((w) => w.sessions).find((x) => x.id === input.programSessionId);
  if (!skipsWholeSession(session, input.flags)) throw validationError("invalid log");
}

/** Same rep limit as the API: over 200 only on a slot prescribed in seconds. True when only the log being corrected lets them through. */
export function mockRepsCheck(programId: string, programSessionId: string | null | undefined, sets: readonly { programExerciseId?: string | null; reps: number }[]): boolean {
  // …or that was when the log being corrected was written
  const asLogged = programSessionId ? state.logs.flatMap((l) => (l.programId === programId && l.programSessionId === programSessionId && l.prescription ? [{ week: 0, sessions: [l.prescription.session] }] : [])) : [];
  const weeks = state.programs.find((p) => p.id === programId)?.weeks ?? [];
  const issues = repsLimitIssues(sets, timedSlotIds({ weeks: [...weeks, ...asLogged] }));
  if (issues) throw Object.assign(validationError("invalid log"), { issues });
  return repsLimitIssues(sets, timedSlotIds({ weeks })) != null;
}

function logPrescriptionOf(programId: string, programSessionId: string | null | undefined, clientId: string, date: string): LogPrescription | null {
  if (!programSessionId) return null;
  const program = state.programs.find((p) => p.id === programId);
  const session = program?.weeks.flatMap((w) => w.sessions).find((x) => x.id === programSessionId);
  if (!program || !session) return null;
  const snapshot: LogPrescription = { programVersion: program.version, session: JSON.parse(JSON.stringify(session)) };
  if (session.kind === "cardio") {
    const profile = profileOn(state.hrProfiles.filter((p) => p.clientId === clientId), date);
    if (profile) {
      snapshot.hrProfileVersion = profile.version;
      snapshot.zonesBpm = structuredClone(profile.zones);
    }
  }
  return snapshot;
}

function portalDto(clientId: string): ClientPortalDto {
  const p = state.portal[clientId];
  const origin = typeof location === "undefined" ? "http://localhost:5173" : location.origin;
  return {
    enabled: !!p,
    // the link signs the member in: like the API, never for a team role without clients.write
    link: p && mockTeamCan("clients.write") ? `${origin}/me/link/${p.token}` : null,
    googleLinked: false,
    email: state.clients.find((c) => c.id === clientId)?.email ?? null,
    lastSeenAt: p?.lastSeenAt ?? null,
    permissions: mockPortalPermissions(clientId),
  };
}

/** JSON with object keys sorted — mirrors the api: jsonb does not keep key order, so compare canonically. */
function canon(v: unknown): string {
  return JSON.stringify(v, (_k, val) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : val
  );
}

/** Mirrors the API: a repeated session or exercise id is replaced on save. The demo's own ids aren't UUIDs, so any id counts as valid. */
const uniqueIds = (weeks: ProgramWeekDto[], logged?: ReadonlySet<string>) => withSoundIds(weeks as ProgramWeek[], () => true, logged) as ProgramWeekDto[];

/** Mirrors the API: a week draft is refused (409) once its week is logged or its program changed. */
function assertWeekDraftApplies(gen: GenerationDto) {
  const prog = gen.kind === "week" ? state.programs.find((p) => p.id === gen.basedOnProgramId) : undefined;
  if (!prog || !gen.targetWeek) return;
  const refusal = weekDraftRefusal(gen.targetWeek, loggedWeeks(prog as unknown as SignalProgram, state.logs), gen.basedOnProgramVersion, prog.version);
  if (refusal) throw Object.assign(new Error(refusal), { status: 409 });
}

function reviseDraftInState(s: typeof state, id: string, message: string): GenerationDto {
  const gen = s.generations.find((g) => g.id === id);
  if (!gen || gen.status !== "validated" || !gen.draft) {
    throw new Error("generation is not validated");
  }
  assertWeekDraftApplies(gen);
  // Same as the API's free-text revise: the block plan stays unless the message is about it.
  const locked = lockPhasing(gen.draft as any, mockReviseDraft(gen.draft as any, message), message);
  const child: GenerationDto = {
    id: uuid(),
    clientId: gen.clientId,
    basedOnProgramId: gen.basedOnProgramId,
    basedOnProgramVersion: gen.basedOnProgramVersion ?? null,
    kind: gen.kind ?? "block",
    targetWeek: gen.targetWeek ?? null,
    direction: gen.direction ?? null,
    goalId: gen.goalId ?? null,
    providerId: gen.providerId,
    model: gen.model,
    status: "validated",
    draft: checkRoles(locked.draft as any),
    discardedChanges: locked.discarded,
    error: null,
    parentGenerationId: gen.id,
    revisionMessage: message,
    trainerOrder: gen.trainerOrder ?? false,
    instructions: null,
    rejectReason: null,
    approvedProgramId: null,
    exampleProgramIds: gen.exampleProgramIds ?? [],
    createdAt: new Date().toISOString(),
  };
  s.generations.unshift(child);
  return child;
}

/** Renumber within-day order 0..n-1 per weekday, keeping relative order. */
function withCompactOrder(sessions: ProgramSessionDto[]): ProgramSessionDto[] {
  const next = new Map<number, number>();
  const rank = [...sessions].sort(
    (a, b) => (a.weekday ?? 0) - (b.weekday ?? 0) || a.order - b.order || (a.kind === b.kind ? a.seq - b.seq : a.kind === "cardio" ? 1 : -1)
  );
  const orderOf = new Map<string, number>();
  for (const s of rank) {
    const d = s.weekday ?? 0;
    orderOf.set(s.id, next.get(d) ?? 0);
    next.set(d, (next.get(d) ?? 0) + 1);
  }
  return sessions.map((s) => ({ ...s, order: orderOf.get(s.id)! }));
}

/** Programs (any status) whose weeks prescribe the exercise. */
const mockUsage = (exerciseId: string) =>
  state.programs.filter((p) => JSON.stringify(p).includes(`"exerciseId":"${exerciseId}"`)).length;

const typeUsage = (typeId: string) =>
  state.programs.filter((p) => JSON.stringify(p).includes(`"typeId":"${typeId}"`)).length;
const typeDto = (t: Omit<SessionTypeDto, "usedIn">): SessionTypeDto => ({ ...t, usedIn: typeUsage(t.id) });

// —— training goals: mirrors /v1/training-goals and lib/training-goals.ts ————————————
const goalUsage = (goalId: string) => state.programs.filter((p) => p.goalId === goalId).length;
const goalDto = (g: Omit<TrainingGoalDto, "usedIn">): TrainingGoalDto => ({ ...g, usedIn: goalUsage(g.id) });
const goalNotFound = () => Object.assign(new Error("training goal not found"), { status: 404 });
function assertGoalNameFree(name: string, exceptId?: string) {
  if (state.trainingGoals.some((g) => g.id !== exceptId && g.name.toLowerCase() === name.toLowerCase())) throw conflict(`"${name}" is already a training goal`);
}
/** The name as stored, or a 422 like the API's body check. */
function goalName(raw: string): string {
  const name = normalizeGoalName(raw);
  if (!name) throw validationError("name is required");
  if (raw.length > TRAINING_GOAL_NAME_MAX) throw validationError(`name must be at most ${TRAINING_GOAL_NAME_MAX} characters`);
  return name;
}
type ProgramGoal = { goalId: string | null; goalName: string | null };
const goalOfProgram = (p: ProgramDto | null | undefined): ProgramGoal => ({ goalId: p?.goalId ?? null, goalName: p?.goalName ?? null });
function goalOfDraft(gen: GenerationDto): ProgramGoal {
  const g = gen.goalId ? state.trainingGoals.find((x) => x.id === gen.goalId) : null;
  return { goalId: g?.id ?? null, goalName: g?.name ?? null };
}
/** Same rules as resolveGoal: absent = inherit, null = none, an archived goal only when it's the one already there. */
function resolveMockGoal(picked: string | null | undefined, from: ProgramDto | null | undefined): ProgramGoal {
  if (picked === undefined || (picked && picked === from?.goalId)) return goalOfProgram(from);
  if (!picked) return goalOfProgram(null);
  const g = state.trainingGoals.find((x) => x.id === picked);
  if (!g) throw goalNotFound();
  if (g.archivedAt) throw validationError("That training goal is archived. Restore it or pick another.");
  return { goalId: g.id, goalName: g.name };
}

function assertTypeNameFree(name: string, exceptId?: string) {
  if (state.sessionTypes.some((t) => t.id !== exceptId && t.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`"${name}" is already a session type`);
  }
}

// —— aliases and glossary: mirrors /v1/vocabulary ———————————————————————————
const GLOBAL_READ_ONLY = "global entries are read-only — override it to make your own";
state.aliases = MOCK_GLOBAL_ALIASES.flatMap(([alias, name], i) => {
  const ex = exercises.find((e) => e.name === name);
  return ex ? [{ id: `al-${i + 1}`, alias, exerciseId: ex.id, trainerId: null, source: "seed" }] : [];
});
function aliasDtos(): AliasDto[] {
  return state.aliases
    .flatMap((a) => {
      const ex = exercises.find((e) => e.id === a.exerciseId);
      if (!ex) return [];
      const scope = a.trainerId === null ? ("global" as const) : ("personal" as const);
      return [{ id: a.id, alias: a.alias, exerciseId: a.exerciseId, exerciseName: ex.name, source: a.source, scope }];
    })
    .sort((a, b) => Number(a.scope === "global") - Number(b.scope === "global") || a.alias.localeCompare(b.alias));
}
function personalAlias(id: string) {
  const row = state.aliases.find((a) => a.id === id);
  if (!row) throw new Error("alias not found");
  if (row.trainerId === null) throw new Error(GLOBAL_READ_ONLY);
  return row;
}
function personalTerm(id: string) {
  const row = state.glossary.find((g) => g.id === id);
  if (!row) throw new Error("term not found");
  if (row.trainerId === null) throw new Error(GLOBAL_READ_ONLY);
  return row;
}
function assertTermFree(term: string, exceptId?: string) {
  const clash = state.glossary.find((g) => g.trainerId !== null && g.id !== exceptId && g.term.toLowerCase() === term.toLowerCase());
  if (clash) throw new Error(`"${clash.term}" is already in your glossary`);
}
const glossaryDto = (id: string): GlossaryTermDto => structuredClone(mergeGlossary(state.glossary).find((g) => g.id === id)!);

// —— role labels: mirrors /v1/vocabulary/role-labels ————————————————————————
const cleanText = (v: string) => v.trim().replace(/\s+/g, " ");
const mergedLabels = () => mergeRoleLabels(state.roleLabels);
function roleLabelDto(match: (l: RoleLabelDto) => boolean): RoleLabelDto {
  const l = mergedLabels().find(match);
  if (!l) throw new Error("label not found");
  return structuredClone(l);
}
function assertLabelNameFree(name: string, exceptKey?: string) {
  const clash = mergedLabels().find((l) => l.key !== exceptKey && l.name.toLowerCase() === name.toLowerCase());
  if (clash) throw new Error(`"${clash.name}" is already a label`);
}

/** Mirrors the API's checkDraftRoles: missing/unknown labels → suggestRole; 2+ Primaries → a rationale note. */
/**
 * A draft stored as the API stores it: read through the draft schema (session `kind` and set
 * defaults filled in), with stand-ins for the demo's non-uuid exercise ids.
 */
function asStored<D>(draft: D): D {
  const r = AiProgramDraftSchema.safeParse(swapExerciseIds(draft, toStandIn));
  return r.success ? swapExerciseIds(r.data as D, fromStandIn) : draft;
}

function checkRoles<D extends Parameters<typeof fixDraftRoles>[0]>(draft: D): D {
  const { draft: fixed, notes } = fixDraftRoles(draft, mergedLabels(), (id) => {
    const e = exercises.find((x) => x.id === id);
    return e
      ? { movementPattern: primaryPattern(e) as MovementPattern | null, primaryMuscleGroup: e.primaryMuscleGroup as MuscleGroup, equipment: e.equipment as Equipment }
      : undefined;
  });
  const note = `\n\nRole check: ${notes.join(" ")}`;
  return asStored(notes.length && !fixed.rationale.includes(note.trim()) ? { ...fixed, rationale: fixed.rationale + note } : fixed);
}

const nameOf = (exerciseId: string) =>
  exercises.find((e) => e.id === exerciseId)?.name ?? exerciseId;

/** Who approved a demo program, by id: you, or (inside a demo team) its owner. */
const APPROVERS: Record<string, string> = { me: "You (demo)", "mock-t-kai": "Kai Tan" };

function withNames(p: ProgramDto): ProgramDto {
  return {
    ...p,
    approvedByName: p.approvedBy ? (APPROVERS[p.approvedBy] ?? null) : null,
    weeks: p.weeks.map((w) => ({
      ...w,
      sessions: w.sessions.map((s) => ({
        ...s,
        exercises: s.exercises.map((e) => ({ ...e, exerciseName: nameOf(e.exerciseId) })),
      })),
    })),
  };
}

/** Join the live program into an example row — the library never snapshots. */
function exampleDto(e: ProgramExampleDto): ProgramExampleDto {
  const live = state.programs.find((p) => p.id === e.programId);
  return { ...structuredClone(e), program: live ? withNames(live) : structuredClone(e.program) };
}

/** Maya's handcrafted draft — references her real logged numbers + limitation. */
function mayaDraft(basedOn: ProgramDto | null): LegacyMockDraft {
  return {
    name: "Strength Base B",
    rationale:
      "Squat progressed 50→62.5kg over 8 weeks (e1RM now ~77kg) with AMRAP reps climbing 6→7 at RPE 9 — top sets move to 65kg, backoff stays at 60kg. Chin-ups hit 6 reps unassisted twice, so band assistance drops one level; target 3×AMRAP. Landmine press crept to RPE 8 at 35kg — hold load, add one set (shoulder tolerance has been fine). Lat pulldown +4.5kg in 8 weeks with reps held: 54.5kg next. Deadlift still finding its feet at 80kg×5@8 — add 5kg. Overhead pressing remains excluded per shoulder limitation; landmine stays the primary press. Volume: +2 sets/week total, well within recovery at 4 days.",
    clientSummary:
      "Same 4-day split you've been running. Squats go up to 65kg on top sets — your last AMRAP at 62.5kg×7 says you're ready. Chin-ups lose a band level, and deadlifts jump to 85kg. Everything else stays familiar.",
    sessions: [
      { name: "Lower", exercises: [
        { exerciseId: "ex-squat", role: "primary", prescribedSets: [
          { setNumber: 1, type: "working", reps: 5, amrap: false, targetRpe: 8, restSeconds: 180 },
          { setNumber: 2, type: "working", reps: 5, amrap: false, targetRpe: 8, restSeconds: 180 },
          { setNumber: 3, type: "backoff", reps: 5, amrap: true, targetRpe: 9, restSeconds: 180 },
        ], notes: "Top sets 65kg; backoff 60kg" },
        { exerciseId: "ex-rdl", role: "strength", prescribedSets: [
          { setNumber: 1, type: "working", reps: 8, amrap: false, targetRpe: 7, restSeconds: 120 },
          { setNumber: 2, type: "working", reps: 8, amrap: false, targetRpe: 7, restSeconds: 120 },
          { setNumber: 3, type: "working", reps: 8, amrap: false, targetRpe: 7, restSeconds: 120 },
        ] },
        { exerciseId: "ex-hlr", role: "core", prescribedSets: [
          { setNumber: 1, type: "working", reps: 10, amrap: false, restSeconds: 60 },
          { setNumber: 2, type: "working", reps: 10, amrap: false, restSeconds: 60 },
          { setNumber: 3, type: "working", reps: 10, amrap: false, restSeconds: 60 },
        ] },
      ]},
      { name: "Upper", exercises: [
        { exerciseId: "ex-landmine", role: "primary", prescribedSets: [
          { setNumber: 1, type: "working", reps: 8, amrap: false, targetRpe: 8, restSeconds: 120 },
          { setNumber: 2, type: "working", reps: 8, amrap: false, targetRpe: 8, restSeconds: 120 },
          { setNumber: 3, type: "working", reps: 8, amrap: false, targetRpe: 8, restSeconds: 120 },
          { setNumber: 4, type: "working", reps: 8, amrap: false, targetRpe: 8, restSeconds: 120 },
        ], notes: "Hold 35kg — added a set" },
        { exerciseId: "ex-pulldown", role: "strength", prescribedSets: [
          { setNumber: 1, type: "working", reps: 10, amrap: false, targetRpe: 8, restSeconds: 90 },
          { setNumber: 2, type: "working", reps: 10, amrap: false, targetRpe: 8, restSeconds: 90 },
          { setNumber: 3, type: "working", reps: 10, amrap: true, targetRpe: 9, restSeconds: 90 },
        ], notes: "54.5kg" },
        { exerciseId: "ex-facepull", role: "accessory", prescribedSets: [
          { setNumber: 1, type: "working", reps: 15, amrap: false, restSeconds: 60 },
          { setNumber: 2, type: "working", reps: 15, amrap: false, restSeconds: 60 },
          { setNumber: 3, type: "working", reps: 15, amrap: false, restSeconds: 60 },
        ] },
      ]},
      { name: "Lower", exercises: [
        { exerciseId: "ex-dead", role: "primary", prescribedSets: [
          { setNumber: 1, type: "working", reps: 5, amrap: false, targetRpe: 8, restSeconds: 210 },
          { setNumber: 2, type: "working", reps: 5, amrap: false, targetRpe: 8, restSeconds: 210 },
        ], notes: "85kg working sets" },
        { exerciseId: "ex-bss", role: "strength", prescribedSets: [
          { setNumber: 1, type: "working", reps: 10, amrap: false, targetRpe: 7, restSeconds: 90 },
          { setNumber: 2, type: "working", reps: 10, amrap: false, targetRpe: 7, restSeconds: 90 },
          { setNumber: 3, type: "working", reps: 10, amrap: false, targetRpe: 7, restSeconds: 90 },
        ] },
        { exerciseId: "ex-plank", role: "core", prescribedSets: [
          { setNumber: 1, type: "working", reps: 45, amrap: false, restSeconds: 60 },
          { setNumber: 2, type: "working", reps: 45, amrap: false, restSeconds: 60 },
        ], notes: "45s holds" },
      ]},
      { name: "Upper", exercises: [
        { exerciseId: "ex-incline", role: "primary", prescribedSets: [
          { setNumber: 1, type: "working", reps: 8, amrap: false, targetRpe: 8, restSeconds: 120 },
          { setNumber: 2, type: "working", reps: 8, amrap: false, targetRpe: 8, restSeconds: 120 },
          { setNumber: 3, type: "working", reps: 8, amrap: true, targetRpe: 9, restSeconds: 120 },
        ] },
        { exerciseId: "ex-crow", role: "strength", prescribedSets: [
          { setNumber: 1, type: "working", reps: 12, amrap: false, targetRpe: 7, restSeconds: 90 },
          { setNumber: 2, type: "working", reps: 12, amrap: false, targetRpe: 7, restSeconds: 90 },
          { setNumber: 3, type: "working", reps: 12, amrap: false, targetRpe: 7, restSeconds: 90 },
        ] },
        { exerciseId: "ex-chin", role: "strength", prescribedSets: [
          { setNumber: 1, type: "working", reps: 6, amrap: true, targetRpe: 9, restSeconds: 120 },
          { setNumber: 2, type: "working", reps: 6, amrap: true, targetRpe: 9, restSeconds: 120 },
          { setNumber: 3, type: "working", reps: 6, amrap: true, targetRpe: 9, restSeconds: 120 },
        ], notes: "Thinner band — you hit 6 unassisted-rep equivalents" },
        { exerciseId: "ex-curl", role: "accessory", prescribedSets: [
          { setNumber: 1, type: "working", reps: 12, amrap: false, restSeconds: 60 },
          { setNumber: 2, type: "working", reps: 12, amrap: false, restSeconds: 60 },
        ] },
      ]},
    ],
  };
}

/** Generic fallback for clients without a handcrafted draft. */
function genericDraft(): LegacyMockDraft {
  return {
    name: "Next Block — Draft",
    rationale: "Generic progression: +2.5% on primary lifts, volume held.",
    clientSummary: "Same split, small jumps on the main lifts.",
    sessions: [{ name: "Full body", exercises: [{ exerciseId: "ex-squat", role: "primary", prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false, targetRpe: 8 }] }] }],
  };
}

/** Deterministic client-message draft from the computed stats — the web mock
 *  never imports @pt/api; the template lives here. */
function cannedClientMessage(stats: NonNullable<ClientMessageDto["stats"]>): string {
  const lines: string[] = [];
  lines.push(
    `Great week — ${stats.sessionsLogged} sessions logged, ${stats.overallVolume}kg lifted over ${stats.sets} sets.`
  );
  if (stats.prs.length > 0) {
    const pr = stats.prs[0];
    lines.push(
      `Standout: ${pr.exerciseName} at ${pr.weightKg}kg for ${pr.reps} — your best on that lift this block.`
    );
  } else {
    lines.push(`Showing up every session is exactly what keeps this moving.`);
  }
  if (stats.nextWeek) {
    lines.push(
      `Next week we keep building (${stats.nextWeek.directive ?? "same rhythm"}) — recover well and I'll see you then.`
    );
  } else {
    lines.push(`That's the block done — proud of how you finished it. Next program coming your way.`);
  }
  return lines.join("\n");
}

const rawMockApi: TrainerApi = {
  // the owner's team (Settings → Team) and leaving one: lib/api/mock/team
  ...mockTeamApi,
  async apiBuild() {
    return __APP_VERSION__; // no separate API in demo mode
  },
  async providers() {
    await delay(150);
    // like GET /v1/ai/providers: a turned-off provider is never offered
    return Object.values(KNOWN_PROVIDERS).filter((p) => !("disabled" in p && p.disabled)).map((p) => ({
      id: p.id,
      label: p.label,
      model: p.models[0],
      models: [...p.models],
      configured: true,
      // effort levels ride along, as the API spreads the provider config
      ...("effortLevels" in p ? { effortLevels: [...p.effortLevels], defaultEffort: p.defaultEffort } : {}),
    }));
  },

  async instructionTemplates() {
    await delay(150);
    return [...state.templates];
  },

  async createInstructionTemplate({ name, content }) {
    await delay(250);
    const tpl: InstructionTemplateDto = {
      id: `tpl-${uuid().slice(0, 8)}`,
      name,
      content,
      updatedAt: new Date().toISOString(),
    };
    state.templates = [...state.templates, tpl];
    return tpl;
  },

  async updateInstructionTemplate(id, { name, content }) {
    await delay(250);
    let updated: InstructionTemplateDto | undefined;
    state.templates = state.templates.map((t) => {
      if (t.id !== id) return t;
      updated = { ...t, name, content, updatedAt: new Date().toISOString() };
      return updated;
    });
    if (!updated) throw new Error("template not found");
    return updated;
  },

  async deleteInstructionTemplate(id) {
    await delay(200);
    state.templates = state.templates.filter((t) => t.id !== id);
  },

  async schemes() {
    await delay(120);
    return [...state.schemes];
  },

  async createScheme({ name, weeks, description, basedOn }) {
    await delay(250);
    const scheme: PeriodizationSchemeDto = {
      id: `sch-${uuid().slice(0, 8)}`,
      name,
      description: description ?? null,
      basedOn: basedOn ?? null,
      weeks,
      updatedAt: null,
    };
    state.schemes = [...state.schemes, scheme];
    return scheme;
  },

  async updateScheme(id, { name, weeks, description, basedOn }) {
    await delay(250);
    const old = state.schemes.find((s) => s.id === id);
    if (!old) throw new Error("scheme not found");
    const updated: PeriodizationSchemeDto = {
      ...old,
      name,
      weeks,
      description: description ?? null,
      basedOn: basedOn === undefined ? old.basedOn : basedOn,
      updatedAt: new Date().toISOString(),
    };
    state.schemes = state.schemes.map((s) => (s.id === id ? updated : s));
    return updated;
  },

  async deleteScheme(id) {
    await delay(200);
    state.schemes = state.schemes.filter((s) => s.id !== id);
  },

  async hiddenSchemePresets() {
    await delay(80);
    return [...state.hiddenPresets];
  },

  async setSchemePresetHidden(key, hidden) {
    await delay(150);
    if (!schemePreset(key)) throw new Error("preset not found");
    state.hiddenPresets = hidden
      ? [...new Set([...state.hiddenPresets, key])]
      : state.hiddenPresets.filter((k) => k !== key);
    return [...state.hiddenPresets];
  },

  async sessionTypes() {
    await delay(120);
    return state.sessionTypes.map(typeDto);
  },

  async createSessionType(input) {
    await delay(200);
    const name = normalizeTypeName(input.name);
    assertTypeNameFree(name);
    const created = { id: `st-${uuid().slice(0, 8)}`, name, format: normalizeKind(input.format), presetKey: null, archivedAt: null };
    state.sessionTypes = [...state.sessionTypes, created];
    return typeDto(created);
  },

  async patchSessionType(id, input) {
    await delay(150);
    const cur = state.sessionTypes.find((t) => t.id === id);
    if (!cur) throw new Error("session type not found");
    if (cur.presetKey && (input.name !== undefined || input.format !== undefined)) throw new Error("preset types can't be edited");
    const next = { ...cur };
    if (input.name !== undefined) {
      next.name = normalizeTypeName(input.name);
      assertTypeNameFree(next.name, id);
    }
    if (input.format !== undefined) next.format = normalizeKind(input.format);
    if (input.archived !== undefined) next.archivedAt = input.archived ? (cur.archivedAt ?? new Date().toISOString()) : null;
    state.sessionTypes = state.sessionTypes.map((t) => (t.id === id ? next : t));
    return typeDto(next);
  },

  async deleteSessionType(id) {
    await delay(150);
    const cur = state.sessionTypes.find((t) => t.id === id);
    if (!cur) throw new Error("session type not found");
    if (cur.presetKey) throw new Error("preset types can only be archived");
    const n = typeUsage(id);
    if (n) throw new Error(`used in ${n} program${n === 1 ? "" : "s"} — archive it instead`);
    state.sessionTypes = state.sessionTypes.filter((t) => t.id !== id);
  },

  async trainingGoals() {
    await delay(120);
    return state.trainingGoals.map(goalDto);
  },

  async createTrainingGoal(raw) {
    await delay(200);
    const name = goalName(raw);
    assertGoalNameFree(name);
    const created = { id: `tg-${uuid().slice(0, 8)}`, name, presetKey: null, archivedAt: null };
    state.trainingGoals = [...state.trainingGoals, created];
    return goalDto(created);
  },

  async patchTrainingGoal(id, patch) {
    await delay(150);
    const cur = state.trainingGoals.find((g) => g.id === id);
    if (!cur) throw goalNotFound();
    if (cur.presetKey && patch.name !== undefined) throw conflict("preset goals can't be renamed");
    const next = { ...cur };
    if (patch.name !== undefined) {
      next.name = goalName(patch.name);
      assertGoalNameFree(next.name, id);
      // like the API: a rename reaches every program that carries the goal
      state.programs = state.programs.map((p) => (p.goalId === id ? { ...p, goalName: next.name } : p));
    }
    if (patch.archived !== undefined) next.archivedAt = patch.archived ? (cur.archivedAt ?? new Date().toISOString()) : null;
    state.trainingGoals = state.trainingGoals.map((g) => (g.id === id ? next : g));
    return goalDto(next);
  },

  async deleteTrainingGoal(id) {
    await delay(150);
    const cur = state.trainingGoals.find((g) => g.id === id);
    if (!cur) throw goalNotFound();
    if (cur.presetKey) throw conflict("preset goals can only be archived");
    const n = goalUsage(id);
    if (n) throw conflict(`used in ${n} program${n === 1 ? "" : "s"} — archive it instead`);
    const drafts = state.generations.filter((g) => g.goalId === id && (g.status === "pending" || g.status === "validated")).length;
    if (drafts) throw conflict(`used in ${drafts} AI draft${drafts === 1 ? "" : "s"} not approved yet — archive it instead`);
    state.trainingGoals = state.trainingGoals.filter((g) => g.id !== id);
    state.generations = state.generations.map((g) => (g.goalId === id ? { ...g, goalId: null } : g));
  },

  async examples(programId) {
    await delay(150);
    return state.examples
      .filter((e) => !programId || e.programId === programId)
      .map(exampleDto);
  },

  async createExample(input) {
    await delay(300);
    const program = state.programs.find((p) => p.id === input.programId);
    if (!program) throw new Error("program not found");
    if (state.examples.some((e) => e.programId === input.programId)) {
      throw new Error("program is already marked as an example");
    }
    const created: ProgramExampleDto = {
      id: `ex-${uuid().slice(0, 8)}`,
      programId: input.programId,
      goal: input.goal,
      level: input.level,
      daysPerWeek: input.daysPerWeek ?? Math.max(1, program.weeks[0].sessions.filter((x) => normalizeKind(x.kind) === "exercises").length),
      note: input.note ?? null,
      createdAt: new Date().toISOString(),
      program: withNames(program),
    };
    state.examples = [created, ...state.examples];
    return structuredClone(created);
  },

  async updateExample(id, patch) {
    await delay(250);
    const i = state.examples.findIndex((e) => e.id === id);
    if (i < 0) throw new Error("example not found");
    const current = state.examples[i];
    const updated: ProgramExampleDto = {
      ...current,
      ...(patch.goal !== undefined ? { goal: patch.goal } : {}),
      ...(patch.level !== undefined ? { level: patch.level } : {}),
      ...(patch.daysPerWeek !== undefined ? { daysPerWeek: patch.daysPerWeek } : {}),
      ...(patch.note !== undefined ? { note: patch.note } : {}),
    };
    state.examples[i] = updated;
    return exampleDto(updated);
  },

  async deleteExample(id) {
    await delay(200);
    const before = state.examples.length;
    state.examples = state.examples.filter((e) => e.id !== id);
    if (state.examples.length === before) throw new Error("example not found");
  },


  async clients() {
    await delay(250);
    return state.clients.filter((c) => c.status !== "archived").map(clientDto);
  },

  async clientsOverview() {
    await delay(250);
    // The same members as clients(); program, logs and link built like client(), sessionLogs() and clientPortal().
    return state.clients
      .filter((c) => c.status !== "archived")
      .map((c) => {
        const current = state.programs.find((p) => p.clientId === c.id && p.status === "active");
        return {
          client: clientDto(c),
          currentProgram: current ? withNames(current) : null,
          logs: state.logs
            .filter((l) => l.clientId === c.id)
            .sort((a, b) => b.date.localeCompare(a.date))
            .slice(0, 200)
            .map(overviewLog),
          portalEnabled: portalDto(c.id).enabled,
          portalLink: portalDto(c.id).link,
        };
      });
  },

  async planThreads(clientId) {
    await delay(250);
    const now = Date.now();
    const rank = { active: 0, draft: 1, archived: 2 } as const;
    return state.clients
      .filter((c) => c.status !== "archived" && (!clientId || c.id === clientId))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => {
        // As the API picks it: the active program, else the newest draft, else the newest archived.
        const p = state.programs
          .filter((x) => x.clientId === c.id)
          .sort((a, b) => rank[a.status] - rank[b.status] || b.createdAt.localeCompare(a.createdAt))[0];
        const firstLog = p ? state.logs.filter((l) => l.programId === p.id).map((l) => l.date).sort()[0] ?? null : null;
        const plannedWeeks = p?.weeks.length ?? 0;
        const pos = p?.status === "active"
          ? planBlockPosition({ id: p.id, startsOn: p.startsOn ?? null, activatedAt: p.activatedAt ?? null, createdAt: p.createdAt, plannedWeeks }, p.startsOn ? null : firstLog, now)
          : null;
        const g = state.generations.filter((x) => x.clientId === c.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        const last = state.messages.filter((m) => m.clientId === c.id).map((m) => m.createdAt).sort().at(-1) ?? null;
        return {
          client: { id: c.id, name: c.name, status: c.status, sessionsPerWeek: c.sessionsPerWeek ?? null },
          program: p
            ? { id: p.id, name: p.name, status: p.status, startsOn: p.startsOn ?? null, plannedWeeks, week: pos?.week ?? null, endsOn: pos?.endsOn ?? null }
            : null,
          generation: g
            ? { id: g.id, kind: g.kind ?? "block", status: g.status, targetWeek: g.targetWeek ?? null, createdAt: g.createdAt, version: revisionChain(state.generations, g.id).length }
            : null,
          pending: g?.status === "pending" && now - Date.parse(g.createdAt) < STALE_PENDING_MS,
          lastMessageAt: last,
        };
      });
  },

  async roster(query) {
    await delay(250);
    return mockRoster(query);
  },

  async client(id) {
    await delay(250);
    const client = state.clients.find((c) => c.id === id);
    if (!client) throw new Error("Member not found.");
    const programs = state.programs.filter((p) => p.clientId === id).map(withNames);
    return {
      client: clientDto(client),
      currentProgram: programs.find((p) => p.status === "active") ?? null,
      programs,
    };
  },

  async createClient(input) {
    await delay(350);
    const created = { ...input, id: uuid(), status: "active" as const };
    state.clients.push(created);
    return clientDto(created);
  },

  async updateClient(id, patch) {
    await delay(300);
    const i = state.clients.findIndex((c) => c.id === id);
    state.clients[i] = { ...state.clients[i], ...patch };
    // like the API: archiving a member turns their portal off
    if (patch.status === "archived") delete state.portal[id];
    return clientDto(state.clients[i]);
  },

  async weeksChoice() {
    await delay(100);
    return state.weeksChoice;
  },

  async setWeeksChoice(choice) {
    await delay(150);
    state.weeksChoice = choice;
    return choice;
  },

  async deloadSettings() {
    await delay(150);
    return effectiveDeload(state.deload);
  },

  async setDeloadSettings(settings) {
    await delay(250);
    state.deload = DeloadSettingsSchema.parse(settings);
    return structuredClone(state.deload);
  },

  async resetDeloadSettings() {
    await delay(200);
    state.deload = null;
    return { ...DEFAULT_DELOAD };
  },

  async setClientDeload(id, settings) {
    await delay(250);
    const c = state.clients.find((x) => x.id === id);
    if (!c) throw new Error("Member not found.");
    c.deloadSettings = DeloadSettingsSchema.parse(settings);
    return clientDto(c);
  },

  async resetClientDeload(id) {
    await delay(200);
    const c = state.clients.find((x) => x.id === id);
    if (!c) throw new Error("Member not found.");
    c.deloadSettings = null;
    return clientDto(c);
  },

  async program(id) {
    await delay(250);
    const p = state.programs.find((x) => x.id === id);
    if (!p) throw new Error("program not found");
    return withNames(p);
  },

  async programs(clientId) {
    await delay(250);
    return state.programs.filter((p) => p.clientId === clientId).map(withNames);
  },

  async saveProgram(id, weeks: ProgramWeekDto[], phasing?: ProgramPhasingDto | null, baseVersion?: number) {
    await delay(400);
    const parsed = ProgramWeeksWrite.safeParse(weeks);
    if (!parsed.success) {
      throw Object.assign(new Error("invalid weeks document"), { status: 422, issues: parsed.error.issues });
    }
    const i = state.programs.findIndex((p) => p.id === id);
    if (i < 0) throw new Error("program not found");
    const current = state.programs[i];
    // Same rule as the API: a save from an older version than the stored one loses nothing.
    if (baseVersion !== undefined && baseVersion !== current.version) {
      throw Object.assign(new Error("This program changed since you opened it. Reload to see the latest."), { status: 409 });
    }
    // Copy like the wire does: the page passes its live $state proxy, which structuredClone can't copy
    // and which later edits would change behind the "saved" version.
    const updated: ProgramDto = {
      ...current,
      // a repeated session id that a log names stays, as in the API
      weeks: uniqueIds(JSON.parse(JSON.stringify(weeks)), new Set(state.logs.flatMap((l) => (l.programId === id && l.programSessionId ? [l.programSessionId] : [])))),
      version: current.version + 1,
      // like the API: an edit to the live program puts new content live, so its editor approved it
      ...(current.status === "active" ? { approvedBy: "me" } : {}),
    };
    if (phasing !== undefined) {
      updated.phasing = phasing == null ? phasing : JSON.parse(JSON.stringify(phasing));
    }
    state.programs[i] = updated;
    return withNames(updated);
  },

  async setProgramStatus(id, status, startsOn) {
    await delay(300);
    const i = state.programs.findIndex((p) => p.id === id);
    const p = state.programs[i];
    if (startsOn !== undefined) {
      const issue = status === "active" ? startsOnIssue(startsOn, p.weeks.length, localDateOf(Date.now())) : "startsOn is set on activation only";
      if (issue) throw new Error(issue);
      p.startsOn = startsOn;
    }
    if (status === "active" && p.clientId) {
      for (const other of state.programs) {
        if (other.clientId === p.clientId && other.status === "active" && other.id !== id) {
          other.status = "archived";
        }
      }
      if (!p.activatedAt) p.activatedAt = new Date().toISOString();
      // activating is the approval gate (the API stamps the person)
      p.approvedBy = "me";
    }
    p.status = status;
    return withNames(p);
  },

  async deleteProgram(id) {
    await delay(250);
    const p = state.programs.find((x) => x.id === id);
    if (!p) throw Object.assign(new Error("program not found"), { status: 404 });
    if (p.status === "active") throw Object.assign(new Error("This program is active. Archive it first (activate another block), then it can be deleted if it was never logged."), { status: 409 });
    if (state.logs.some((l) => l.programId === id)) throw Object.assign(new Error("This program has logged sessions, so it can't be deleted. Archive it instead to keep the history."), { status: 409 });
    if (state.examples.some((e) => e.programId === id)) throw Object.assign(new Error("This program is in the example library. Remove it from the library first."), { status: 409 });
    state.programs = state.programs.filter((x) => x.id !== id);
  },

  async setProgramStartsOn(id, startsOn) {
    await delay(250);
    const p = state.programs.find((x) => x.id === id);
    if (!p) throw new Error("program not found");
    if (p.status !== "active") throw new Error("only an active program's start date can change");
    const issue = startsOnIssue(startsOn, p.weeks.length, localDateOf(Date.now()));
    if (issue) throw new Error(issue);
    p.startsOn = startsOn;
    return withNames(p);
  },

  async saveProgramDirection(id, direction) {
    await delay(200);
    const i = state.programs.findIndex((p) => p.id === id);
    if (i < 0) throw new Error("program not found");
    state.programs[i] = { ...state.programs[i], direction: direction ?? null };
    return withNames(state.programs[i]);
  },

  async saveProgramGoal(id, goalId) {
    await delay(200);
    const i = state.programs.findIndex((p) => p.id === id);
    if (i < 0) throw Object.assign(new Error("program not found"), { status: 404 });
    state.programs[i] = { ...state.programs[i], ...resolveMockGoal(goalId, state.programs[i]) };
    return withNames(state.programs[i]);
  },

  async createProgram(input) {
    await delay(450);
    const parsed = ProgramWeeksWrite.safeParse(input.weeks);
    if (!parsed.success) throw Object.assign(new Error("invalid weeks document"), { status: 422, issues: parsed.error.issues });
    const goal = resolveMockGoal(input.goalId, state.programs.find((p) => p.id === input.createdFromProgramId));
    const program: ProgramDto = {
      ...goal,
      id: `pg-${uuid().slice(0, 8)}`,
      trainerId: "me",
      clientId: input.clientId,
      name: input.name,
      description: input.description ?? null,
      status: "draft",
      version: 1,
      aiAssisted: false,
      approvedBy: null,
      createdFromProgramId: input.createdFromProgramId ?? null,
      direction: null,
      weeks: uniqueIds(input.weeks),
      createdAt: new Date().toISOString(),
      activatedAt: null,
      startsOn: null,
      phasing: input.phasing ?? null,
    };
    state.programs = [...state.programs, program];
    return withNames(program);
  },

  async exercises(query) {
    await delay(180);
    const q = (query ?? "").toLowerCase();
    return exercises
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .map((e) => ({ ...e, usedIn: mockUsage(e.id) }));
  },

  async createExercise(input) {
    await delay(300);
    const name = input.name.trim();
    if (exercises.some((e) => e.name.trim().toLowerCase() === name.toLowerCase())) {
      throw new Error(`"${name}" is already in the library`);
    }
    const created: ExerciseDto = {
      name,
      id: uuid(),
      primaryMuscleGroup: input.primaryMuscleGroup,
      secondaryMuscleGroups: (input.secondaryMuscleGroups ?? []).filter((m) => m !== input.primaryMuscleGroup),
      equipment: input.equipment,
      movementPatterns: orderPatterns(input.movementPatterns ?? []),
      functionalMovement: input.functionalMovement ?? null,
      note: input.note?.trim() || null,
      custom: true,
      archivedAt: null,
      usedIn: 0,
    };
    exercises.push(created);
    return created;
  },

  async patchExercise(id, input) {
    await delay(200);
    const i = exercises.findIndex((e) => e.id === id);
    if (i === -1) throw new Error("exercise not found");
    const cur = exercises[i];
    const { archived, ...rest } = input;
    if (!cur.custom && (rest.name ?? rest.primaryMuscleGroup ?? rest.secondaryMuscleGroups ?? rest.equipment) !== undefined) {
      throw new Error("library exercises can't change name, muscles or equipment — duplicate it instead");
    }
    const defined = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
    const updated: ExerciseDto = {
      ...cur,
      ...defined,
      ...(rest.movementPatterns ? { movementPatterns: orderPatterns(rest.movementPatterns) } : {}),
      ...(archived !== undefined ? { archivedAt: archived ? (cur.archivedAt ?? new Date().toISOString()) : null } : {}),
      usedIn: mockUsage(id),
    };
    exercises[i] = updated;
    return updated;
  },

  async deleteExercise(id) {
    await delay(200);
    const i = exercises.findIndex((e) => e.id === id);
    if (i === -1) throw new Error("exercise not found");
    if (!exercises[i].custom) throw new Error("library exercises can be hidden, not deleted");
    if (mockUsage(id)) throw new Error("used in a program — archive it instead");
    exercises.splice(i, 1);
  },

  async history(clientId): Promise<HistoryEntryDto[]> {
    await delay(300);
    const byExercise = new Map<string, { sets: string[]; best: number }>();
    for (const log of state.logs.filter((l) => l.clientId === clientId)) {
      for (const s of log.sets) {
        if (s.type !== "working") continue;
        const entry = byExercise.get(s.exerciseId) ?? { sets: [], best: 0 };
        entry.sets.push(
          `${s.weightKg ? `${s.weightKg}kg × ` : ""}${s.reps}${s.rpe ? ` @ RPE ${s.rpe}` : ""}`
        );
        entry.best = Math.max(entry.best, estimate1rm(s.weightKg ?? 0, s.reps));
        byExercise.set(s.exerciseId, entry);
      }
    }
    return [...byExercise.entries()].map(([id, h]) => ({
      exerciseId: id,
      exerciseName: nameOf(id),
      recentSets: h.sets.slice(-6),
      bestE1rm: h.best,
    }));
  },

  async sessionLogs(clientId, programId, opts) {
    await delay(250);
    return state.logs
      .filter(
        (l) =>
          l.clientId === clientId &&
          (!programId || l.programId === programId) &&
          (!opts?.from || l.date.slice(0, 10) >= opts.from),
      )
      // Newest first (on one day, the last saved), like the API — the limit keeps the newest.
      .reverse()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, opts?.limit ?? 200)
      .map(logDto);
  },

  async logSession(input: SessionLogInput) {
    await delay(500);
    // Undo after Replace, like the API: the removed log as it was, whatever else the input says —
    // unless the member has logged the session again since. A copy it doesn't know counts for nothing.
    const old = input.restore ? removedLogs.get(input.restore) : undefined;
    if (old) {
      const again = state.logs.some((l) => l.sessionLogId !== old.sessionLogId && l.programId === old.programId && !!l.programSessionId && l.programSessionId === old.programSessionId && l.loggedBy === "client");
      if (old.loggedBy === "client" && again) throw validationError("the replaced log can't be put back any more");
      if (!state.logs.some((l) => l.sessionLogId === old.sessionLogId)) state.logs.push(old);
      return { ...logDto(old), replaced: [] };
    }
    // Same rule as the API: never in the future (a day of slack for a phone ahead of the server).
    if (input.date > addDays(localDateOf(Date.now()), 1)) throw validationError("date is in the future");
    // Same cardio rule as the API: a completed log needs seconds and RPE (a minutes-only one is the old build's).
    if (input.kind === "cardio" && input.cardio && !(input.cardio.durationSec == null && input.cardio.durationMin != null)) {
      const issues = cardioLogIssues(upgradeCardioLog(input.cardio));
      if (issues.length) throw validationError(issues[0]);
    }
    mockSkipCheck(input.programId, input);
    const prepDone = mockPrepDone(input.programId, input.programSessionId, input.sets, input.prepDone);
    mockRepsCheck(input.programId, input.programSessionId, input.sets);
    // Same rule as the API: this exact program session again; ad-hoc logs never are.
    const dupes = input.programSessionId
      ? state.logs
          .filter(
            (l) =>
              l.clientId === input.clientId &&
              l.programId === input.programId &&
              l.programSessionId === input.programSessionId,
          )
          .reverse() // on one day, the last saved first
          .sort((a, b) => b.date.localeCompare(a.date))
      : [];
    const mode = input.onDuplicate ?? "reject";
    // like the API: a replace that names a log no longer there is a 409 with the newest one
    const stale = mode === "replace" && !!input.expectedLogId && dupes.length > 0 && !dupes.some((l) => l.sessionLogId === input.expectedLogId);
    if ((dupes.length > 0 && mode === "reject") || stale) {
      const [latest] = dupes;
      throw new DuplicateLogError({ id: latest.sessionLogId, date: latest.date, setCount: latest.sets.length, loggedBy: latest.loggedBy ?? "trainer", enteredBy: latest.enteredBy ?? null, others: dupes.length - 1 });
    }
    // Like the API, Replace removes the log it names (all of them when it names none) and hands
    // back what it removed so Undo can write it back.
    const replaced = mode === "replace" ? dupes.filter((l) => !input.expectedLogId || l.sessionLogId === input.expectedLogId) : [];
    if (!mockTeamCan("clients.write") && replaced.some((l) => l.loggedBy === "client" || l.enteredBy !== "me")) {
      throw Object.assign(new Error("Only a coach can replace a log someone else entered. Log it a second time to keep both."), { status: 403 });
    }
    if (replaced.length > 0) state.logs = state.logs.filter((l) => !replaced.includes(l));
    const stored: StoredLog = {
      sessionLogId: uuid(),
      enteredBy: "me",
      clientId: input.clientId,
      programId: input.programId,
      programSessionId: input.programSessionId ?? null,
      date: input.date,
      kind: normalizeKind(input.kind ?? "exercises"),
      cardio: input.cardio ? withDurationMin(upgradeCardioLog(structuredClone(input.cardio))) : null,
      prescription: logPrescriptionOf(input.programId, input.programSessionId, input.clientId, input.date),
      perceivedEnergy: input.perceivedEnergy,
      // Same as the API: an empty readiness or flag list stores as null.
      readiness: input.readiness && Object.keys(input.readiness).length > 0 ? { ...input.readiness } : null,
      flags: input.flags?.length ? input.flags.map((f) => ({ ...f })) : null,
      notes: input.notes,
      durationMin: input.durationMin ?? null,
      prepDone,
      // Same as the API: a replace keeps the coach's review; an Undo write-back restores it as it was.
      ...(input.review
        ? { trainerFeedback: input.review.trainerFeedback, reviewedAt: input.review.reviewedAt, reviewedBy: input.review.reviewedAt ? "me" : null }
        : carriedReview(replaced, "trainer")),
      sets: input.sets.map((s) => ({
        programExerciseId: s.programExerciseId ?? null,
        exerciseId: s.exerciseId,
        setNumber: s.setNumber,
        type: s.type,
        weightKg: s.weightKg,
        reps: s.reps,
        rpe: s.rpe,
        ...(s.asPlanned ? { asPlanned: true } : {}),
      })),
    };
    state.logs.push(stored);
    return {
      ...logDto(stored),
      replaced: replaced.map((l) => {
        const restore = `mock-restore-${uuid()}`;
        removedLogs.set(restore, l);
        return { ...logDto(l), restore };
      }),
    };
  },

  async clientPortal(clientId) {
    await delay(150);
    return portalDto(clientId);
  },
  async enableClientPortal(clientId) {
    await delay(250);
    state.portal[clientId] ??= { token: uuid().slice(0, 12), lastSeenAt: null };
    return portalDto(clientId);
  },
  async resetClientPortal(clientId) {
    await delay(250);
    if (state.portal[clientId]) state.portal[clientId] = { token: uuid().slice(0, 12), lastSeenAt: null };
    return portalDto(clientId);
  },
  async disableClientPortal(clientId) {
    await delay(250);
    delete state.portal[clientId];
    return portalDto(clientId);
  },
  async setClientPortalPermissions(clientId, patch) {
    await delay(200);
    if (!state.clients.some((c) => c.id === clientId)) throw Object.assign(new Error("client not found"), { status: 404 });
    return { permissions: setMockPortalPermissions(clientId, patch) };
  },

  async deleteSessionLog(id: string) {
    await delay(200);
    const before = state.logs.length;
    state.logs = state.logs.filter((l) => l.sessionLogId !== id);
    if (state.logs.length === before) throw Object.assign(new Error("log not found"), { status: 404 });
  },

  async reviewSessionLog(id, input) {
    await delay(200);
    const log = state.logs.find((l) => l.sessionLogId === id);
    if (!log) throw Object.assign(new Error("log not found"), { status: 404 });
    log.reviewedAt = input.reviewed ? new Date().toISOString() : null;
    log.reviewedBy = input.reviewed ? "me" : null;
    if (input.feedback !== undefined) log.trainerFeedback = input.feedback?.trim() ? input.feedback.trim() : null;
    return { id, reviewedAt: log.reviewedAt, reviewedBy: log.reviewedBy, trainerFeedback: log.trainerFeedback ?? null };
  },

  async hrProfiles(clientId) {
    await delay(120);
    return structuredClone(state.hrProfiles.filter((p) => p.clientId === clientId).sort((a, b) => a.version - b.version));
  },

  async createHrProfile(clientId, body) {
    await delay(250);
    const parsed = HrProfileInputSchema.safeParse(body.method === "custom" ? body : { ...body, zones: undefined });
    if (!parsed.success) throw Object.assign(validationError("invalid HR profile"), { issues: parsed.error.issues });
    const input = parsed.data;
    const zones = profileZones(input);
    if (!zones) throw validationError("these inputs don't give zones for this method");
    const version = Math.max(0, ...state.hrProfiles.filter((p) => p.clientId === clientId).map((p) => p.version)) + 1;
    const row: HrProfileDto = {
      id: `hr-${uuid().slice(0, 8)}`,
      clientId,
      version,
      effectiveFrom: input.effectiveFrom,
      method: input.method,
      restingHr: input.restingHr ?? null,
      maxHr: input.maxHr ?? null,
      maxHrTestedOn: input.maxHrTestedOn ?? null,
      lthr: input.lthr ?? null,
      zones: [...zones].sort((a, b) => a.zone - b.zone),
      createdAt: new Date().toISOString(),
    };
    state.hrProfiles.push(row);
    return structuredClone(row);
  },

  async assessments(clientId) {
    await delay(150);
    return structuredClone(state.assessments.filter((a) => a.clientId === clientId).sort((a, b) => a.testedOn.localeCompare(b.testedOn)));
  },

  async createAssessment(clientId, input) {
    await delay(250);
    const client = state.clients.find((c) => c.id === clientId);
    const result = estimateVo2(input.protocol, input.inputs, { sex: client?.sex, birthDate: client?.birthDate }, input.testedOn);
    if (!result.ok) throw validationError(result.error);
    const now = new Date().toISOString();
    const row: AssessmentDto = {
      id: `as-${uuid().slice(0, 8)}`,
      clientId,
      protocol: input.protocol,
      formulaVersion: result.formulaVersion,
      testedOn: input.testedOn,
      inputs: { ...input.inputs },
      result: result.value,
      notes: input.notes?.trim() || null,
      createdAt: now,
      updatedAt: now,
    };
    state.assessments.push(row);
    return structuredClone(row);
  },

  async patchAssessment(clientId, id, patch) {
    await delay(200);
    const cur = state.assessments.find((a) => a.id === id && a.clientId === clientId);
    if (!cur) throw Object.assign(new Error("assessment not found"), { status: 404 });
    const client = state.clients.find((c) => c.id === clientId);
    const protocol = patch.protocol ?? cur.protocol;
    const testedOn = patch.testedOn ?? cur.testedOn;
    const inputs = patch.inputs ?? cur.inputs;
    const result = estimateVo2(protocol, inputs, { sex: client?.sex, birthDate: client?.birthDate }, testedOn);
    if (!result.ok) throw validationError(result.error);
    Object.assign(cur, {
      protocol,
      testedOn,
      inputs: { ...inputs },
      result: result.value,
      formulaVersion: result.formulaVersion,
      ...(patch.notes !== undefined ? { notes: patch.notes?.trim() || null } : {}),
      updatedAt: new Date().toISOString(),
    });
    return structuredClone(cur);
  },

  async deleteAssessment(clientId, id) {
    await delay(150);
    const before = state.assessments.length;
    state.assessments = state.assessments.filter((a) => !(a.id === id && a.clientId === clientId));
    if (state.assessments.length === before) throw Object.assign(new Error("assessment not found"), { status: 404 });
  },

  async modalities() {
    await delay(120);
    return state.modalities.map(modalityDto);
  },

  async createModality(input) {
    await delay(200);
    const name = normalizeTypeName(input.name);
    if (!name) throw validationError("name is required");
    if (state.modalities.some((m) => m.name.toLowerCase() === name.toLowerCase())) throw conflict(`"${name}" is already a modality`);
    const row = { id: `md-${uuid().slice(0, 8)}`, name, metric: input.metric, presetKey: null, archivedAt: null, createdAt: new Date().toISOString() };
    state.modalities.push(row);
    return modalityDto(row);
  },

  async patchModality(id, patch) {
    await delay(150);
    const cur = state.modalities.find((m) => m.id === id);
    if (!cur) throw Object.assign(new Error("modality not found"), { status: 404 });
    if (cur.presetKey && (patch.name !== undefined || patch.metric !== undefined)) throw conflict("preset modalities can't be edited");
    if (patch.name !== undefined) {
      const name = normalizeTypeName(patch.name);
      if (!name) throw validationError("name is required");
      if (state.modalities.some((m) => m.id !== id && m.name.toLowerCase() === name.toLowerCase())) throw conflict(`"${name}" is already a modality`);
      cur.name = name;
    }
    if (patch.metric !== undefined) cur.metric = patch.metric;
    if (patch.archived !== undefined) cur.archivedAt = patch.archived ? (cur.archivedAt ?? new Date().toISOString()) : null;
    return modalityDto(cur);
  },

  async deleteModality(id) {
    await delay(150);
    const cur = state.modalities.find((m) => m.id === id);
    if (!cur) throw Object.assign(new Error("modality not found"), { status: 404 });
    if (cur.presetKey) throw conflict("preset modalities can only be archived");
    const n = modalityUsage(id);
    if (n) throw conflict(`used in ${n} program${n === 1 ? "" : "s"} — archive it instead`);
    state.modalities = state.modalities.filter((m) => m.id !== id);
  },

  async cardioTemplates() {
    await delay(120);
    return {
      presets: CARDIO_TEMPLATE_PRESETS.map((p) => ({ ...structuredClone(p), hidden: state.hiddenCardioPresets.includes(p.key) })),
      templates: state.cardioTemplates.map(templateDto),
    };
  },

  async createCardioTemplate(input) {
    await delay(200);
    const parsed = CardioTemplatePrescription.safeParse(input.prescription);
    if (!parsed.success) throw Object.assign(validationError("invalid cardio template"), { issues: parsed.error.issues });
    const name = input.name.trim();
    if (!name) throw validationError("name is required");
    const now = new Date().toISOString();
    const row = { id: `ct-${uuid().slice(0, 8)}`, name, prescription: parsed.data, basedOn: input.basedOn ?? null, archivedAt: null, createdAt: now, updatedAt: now };
    state.cardioTemplates.push(row);
    return templateDto(row);
  },

  async patchCardioTemplate(id, patch) {
    await delay(150);
    const cur = state.cardioTemplates.find((t) => t.id === id);
    if (!cur) throw Object.assign(new Error("template not found"), { status: 404 });
    if (patch.prescription !== undefined) {
      const parsed = CardioTemplatePrescription.safeParse(patch.prescription);
      if (!parsed.success) throw Object.assign(validationError("invalid cardio template"), { issues: parsed.error.issues });
      cur.prescription = parsed.data;
    }
    if (patch.name !== undefined) {
      if (!patch.name.trim()) throw validationError("name is required");
      cur.name = patch.name.trim();
    }
    if (patch.archived !== undefined) cur.archivedAt = patch.archived ? (cur.archivedAt ?? new Date().toISOString()) : null;
    cur.updatedAt = new Date().toISOString();
    return templateDto(cur);
  },

  async deleteCardioTemplate(id) {
    await delay(150);
    const before = state.cardioTemplates.length;
    state.cardioTemplates = state.cardioTemplates.filter((t) => t.id !== id);
    if (state.cardioTemplates.length === before) throw Object.assign(new Error("template not found"), { status: 404 });
  },

  async setCardioPresetHidden(key, hidden) {
    await delay(120);
    if (!cardioTemplatePreset(key)) throw Object.assign(new Error("preset not found"), { status: 404 });
    state.hiddenCardioPresets = hidden
      ? [...new Set([...state.hiddenCardioPresets, key])]
      : state.hiddenCardioPresets.filter((k) => k !== key);
    return [...state.hiddenCardioPresets];
  },

  async displayUnits() {
    await delay(60);
    return { ...state.units };
  },

  async setDisplayUnits(units) {
    await delay(120);
    const parsed = DisplayUnitsSchema.safeParse(units);
    if (!parsed.success) throw validationError("invalid units");
    state.units = parsed.data;
    return { ...state.units };
  },

  async generate(input) {
    const client = state.clients.find((c) => c.id === input.clientId);
    const basedOn = input.basedOnProgramId
      ? state.programs.find((p) => p.id === input.basedOnProgramId) ?? null
      : null;
    const isWeek = Boolean(input.targetWeek);
    // Same rules as the API: a week draft is the live program's upcoming week, nothing else.
    if (isWeek && basedOn) {
      if (basedOn.status !== "active") throw validationError("weekly generation requires an active program");
      if (input.targetWeek! > basedOn.weeks.length) throw validationError("target week is beyond the block");
      const logs = state.logs.filter((l) => l.programId === basedOn.id).map((l) => ({ programId: l.programId, date: l.date, sets: [] }));
      const currentWeek = weekOf(basedOn, logs);
      if (input.targetWeek !== currentWeek + 1) throw validationError(`target week must be the upcoming week (week ${currentWeek} + 1)`);
      const refusal = weekDraftRefusal(input.targetWeek!, loggedWeeks(basedOn as unknown as SignalProgram, state.logs), null, basedOn.version);
      if (refusal) throw validationError(refusal);
    }
    // A week draft keeps none of its own: its program has the goal.
    const goalId = isWeek ? null : resolveMockGoal(input.goalId, basedOn).goalId;
    const gen: GenerationDto = {
      id: uuid(),
      clientId: input.clientId,
      goalId,
      basedOnProgramId: input.basedOnProgramId ?? null,
      basedOnProgramVersion: isWeek ? (basedOn?.version ?? null) : null,
      kind: isWeek ? "week" : "block",
      targetWeek: input.targetWeek ?? null,
      direction: input.direction ?? basedOn?.direction ?? null,
      providerId: input.providerId ?? DEFAULT_PROVIDER_ID,
      model: input.providerId === "openai" ? "gpt-4o-mini" : "deepseek-flash",
      effort: input.effort ?? null,
      status: "pending",
      draft: null,
      error: null,
      parentGenerationId: null,
      revisionMessage: null,
      instructions: input.instructions ?? null,
      rejectReason: null,
      approvedProgramId: null,
      exampleProgramIds: [],
      createdAt: new Date().toISOString(),
    };
    state.generations.unshift(gen);

    // Simulated model latency — the demo should feel like real work is happening.
    const demo = demoSwitches(input.instructions);
    await delay(demo.slow ? 20_000 : 2200);

    if (gen.status !== "pending") {
      return structuredClone(gen);
    }
    if (demo.fail) return demoFail(gen);

    const routine = client?.id === "cl-maya" ? mayaDraft(basedOn) : genericDraft();
    let draft: AiDraftDto;
    if (isWeek) {
      // One week: the target week, keeping its A/B letter.
      const rotation = basedOn?.weeks.find((w) => w.week === input.targetWeek)?.rotation;
      const { sessions, ...rest } = routine;
      draft = { ...rest, name: `Week ${input.targetWeek}`, weeks: [{ week: input.targetWeek!, ...(rotation ? { rotation } : {}), sessions }] };
    } else {
      // Same as the API: the choice becomes the trainer's default for the next block.
      if (input.alternate !== undefined) state.weeksChoice = input.alternate ? "alternate" : "same";
      const plannedWeeks = input.plannedWeeks ?? nextBlockWeeks(basedOn);
      draft = mockBlock(routine, { plannedWeeks, alternate: input.alternate ?? false });
    }
    // Last logged working weight per exercise — drafts propose the next small jump.
    const lastW = new Map<string, number>();
    for (const log of [...state.logs].sort((a, b) => a.date.localeCompare(b.date))) {
      for (const s of log.sets) {
        if (s.type === "working" && s.weightKg != null) lastW.set(s.exerciseId, s.weightKg);
      }
    }
    // Mirror what the real API guarantees: every draft exercise is nameable,
    // and working sets carry a load target (last + 2.5kg, or leave RPE-driven).
    // Later weeks step on from there: +2.5 kg per earlier week with the same letter.
    const alternating = draft.weeks.some((w) => w.rotation);
    for (const [wi, w] of draft.weeks.entries()) {
      const steps = isWeek ? 0 : alternating ? Math.floor(wi / 2) : wi;
      const deload = draft.phasing?.weeks?.find((p) => p.week === w.week)?.directive === "deload";
      for (const s of w.sessions) {
        for (const e of s.exercises) {
          if (!e.exerciseName && e.exerciseId) e.exerciseName = nameOf(e.exerciseId);
          const last = e.exerciseId ? lastW.get(e.exerciseId) : undefined;
          if (last == null) continue;
          const next = Math.round((last + 2.5 * (1 + steps)) * (deload ? 0.9 : 1) * 2) / 2;
          for (const ps of e.prescribedSets) {
            if (ps.type === "working") ps.targetWeightKg = next;
          }
        }
      }
    }
    // Same deterministic retrieval the real API runs in loadContext.
    const exampleProgramIds = selectExamples(
      state.examples.map((e) => ({
        programId: e.programId,
        goal: e.goal,
        level: e.level,
        daysPerWeek: e.daysPerWeek,
        createdAt: e.createdAt,
      })),
      {
        goals: client?.goals ?? null,
        daysPerWeek: client?.sessionsPerWeek ?? null,
        level: client?.experience ?? null,
      },
      { excludeProgramId: input.basedOnProgramId ?? null, limit: 2 },
    ).map((m) => m.programId);
    gen.status = "validated";
    gen.draft = checkRoles(draft);
    gen.exampleProgramIds = exampleProgramIds;
    return structuredClone(gen);
  },

  async fillProgram(input) {
    const program = state.programs.find((p) => p.id === input.programId && p.clientId === input.clientId);
    if (!program) throw new Error("program not found");
    if (program.weeks.length > MAX_AI_BLOCK_WEEKS) throw new Error(`AI fills blocks of at most ${MAX_AI_BLOCK_WEEKS} weeks`);
    // Same rule as the API: up to the last logged week, at least the first week of each letter.
    const locked = fillLockedWeeks(program.weeks, loggedWeeks(program as unknown as SignalProgram, state.logs));
    if (locked.length >= program.weeks.length) throw new Error("nothing left to fill: every week is yours or logged");
    const gen: GenerationDto = {
      id: uuid(),
      clientId: input.clientId,
      basedOnProgramId: program.id,
      basedOnProgramVersion: program.version,
      kind: "fill",
      targetWeek: null,
      direction: program.direction ?? null,
      goalId: null,
      providerId: input.providerId ?? DEFAULT_PROVIDER_ID,
      model: "mock-draft-v1",
      effort: input.effort ?? null,
      status: "pending",
      draft: null,
      error: null,
      parentGenerationId: null,
      revisionMessage: null,
      instructions: input.instructions ?? null,
      rejectReason: null,
      approvedProgramId: null,
      exampleProgramIds: [],
      createdAt: new Date().toISOString(),
    };
    state.generations.unshift(gen);
    const demo = demoSwitches(input.instructions);
    await delay(demo.slow ? 20_000 : 2200);
    if (gen.status !== "pending") return structuredClone(gen);
    if (demo.fail) return demoFail(gen);
    const lockedWeeks = program.weeks
      .filter((w) => locked.includes(w.week))
      .map((w) => programWeekToDraftWeek(w as never, { locked: true }) as unknown as AiDraftWeekDto);
    for (const s of lockedWeeks.flatMap((w) => w.sessions)) for (const e of s.exercises) e.exerciseName ??= nameOf(e.exerciseId ?? "");
    gen.draft = {
      name: program.name,
      rationale: "Filled the rest of the block from your weeks: same exercises, +2.5 kg per week on loaded sets, lighter in the deload.",
      clientSummary: program.description ?? "",
      ...(program.phasing ? { phasing: program.phasing } : {}),
      weeks: mockFillWeeks(lockedWeeks, { plannedWeeks: program.weeks.length, alternate: isAlternating(program.weeks), phasing: program.phasing }),
    };
    gen.status = "validated";
    return structuredClone(gen);
  },

  async generations(clientId) {
    await delay(200);
    return state.generations.filter((g) => g.clientId === clientId);
  },

  async pendingGenerations() {
    await delay(80);
    const cutoff = Date.now() - STALE_PENDING_MS;
    return state.generations
      .filter((g) => g.status === "pending" && new Date(g.createdAt).getTime() >= cutoff)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, PENDING_GENERATIONS_LIMIT)
      .map((g) => ({
        id: g.id,
        clientId: g.clientId,
        clientName: state.clients.find((c) => c.id === g.clientId)?.name ?? "",
        kind: g.kind,
        targetWeek: g.targetWeek,
        createdAt: g.createdAt,
      }));
  },

  async generation(id) {
    const g = state.generations.find((g) => g.id === id);
    if (!g) throw new Error("generation not found");
    return structuredClone(g);
  },

  async savePhasing(generationId, phasing) {
    await delay(300);
    const parent = state.generations.find((g) => g.id === generationId);
    if (!parent || parent.status !== "validated" || !parent.draft) throw new Error("generation is not validated");
    if (parent.kind === "week") throw new Error("week drafts follow the block's plan");
    if (parent.kind === "fill") throw new Error("fill drafts follow the program's plan");
    if (canon(parent.draft.phasing ?? null) === canon(phasing)) throw new Error("phasing is unchanged");
    const child: GenerationDto = {
      ...structuredClone(parent),
      id: uuid(),
      status: "validated",
      // Same as the API: a new length grows or cuts the draft's weeks.
      draft: { ...(resizeDraftWeeks(structuredClone(parent.draft) as AiProgramDraftSchema, phasing.plannedWeeks) as GenerationDto["draft"] & object), phasing: structuredClone(phasing) },
      parentGenerationId: parent.id,
      revisionMessage: "Block plan edited by you",
      manualEdit: true,
      approvedProgramId: null,
      rejectReason: null,
      createdAt: new Date().toISOString(),
    };
    state.generations.unshift(child);
    return structuredClone(child);
  },

  async editDraft(generationId, ops): Promise<DraftEditResultDto> {
    await delay(250);
    const parent = state.generations.find((g) => g.id === generationId);
    if (!parent) throw new Error("generation not found");
    if (parent.status !== "validated" || !parent.draft) throw new Error(`generation is ${parent.status}, not validated`);
    const child = state.generations.find((g) => g.parentGenerationId === parent.id && (g.status === "pending" || g.status === "validated"));
    if (child?.status === "pending") throw new Error("a revision is already running for this generation");
    if (child) throw new Error("only the latest version can be edited");
    // Demo exercise ids are not uuids: parse with stand-ins, then put the demo ids back.
    const parsed = DraftEditOps.safeParse(swapExerciseIds(ops, toStandIn));
    if (!parsed.success) throw new Error("invalid edit");
    const replay = swapExerciseIds(parsed.data, fromStandIn);
    let edit: ReturnType<typeof applyDraftEdit>;
    try {
      edit = applyDraftEdit(parent.draft as AiProgramDraftSchema, replay, mergedLabels(), { keepOrder: parent.trainerOrder });
    } catch (err) {
      if (err instanceof DraftEditError) throw new Error(err.message);
      throw err;
    }
    if (!edit.changed) throw new Error("the draft is unchanged");
    edit = { ...edit, draft: asStored(edit.draft) };
    // Same as the API: an edit (an Undo's weeks included) brings in only exercises the library has.
    const ids = (d: { weeks: { sessions: { exercises: { exerciseId?: string }[] }[] }[] }) =>
      new Set(d.weeks.flatMap((w) => w.sessions.flatMap((s) => s.exercises.flatMap((e) => (e.exerciseId ? [e.exerciseId] : [])))));
    const had = ids(parent.draft as AiProgramDraftSchema);
    const unknown = [...ids(edit.draft)].filter((x) => !had.has(x) && !exercises.some((e) => e.id === x));
    if (unknown.length) throw new Error(`not in your exercise library: ${unknown.join(", ")}`);
    // No full schema check here: demo exercise ids are not uuids. The ops keep sessions valid.

    const target = parent;
    const version = revisionChain(state.generations, target.id).length;
    const own = (m: (typeof state.messages)[number]) => m.clientId === target.clientId;
    // Same rule as the API: fold into a hand-edit version with an edit note that no open proposal targets.
    const foldable =
      target.manualEdit === true &&
      state.messages.some((m) => m.kind === "edit" && m.generationId === target.id) &&
      !state.messages.some(
        (m) => own(m) && m.kind === "proposal" && m.proposal?.parentGenerationId === target.id && !m.proposal.builtGenerationId
      );
    if (foldable) {
      const before = state.generations.find((g) => g.id === target.parentGenerationId);
      const labels = mergedLabels();
      const same =
        !!before?.draft &&
        sameDraft(
          canonicalDraft(before.draft as AiProgramDraftSchema, labels, { keepOrder: before.trainerOrder }),
          canonicalDraft(edit.draft, labels, { keepOrder: true })
        );
      const last = state.messages.filter(own).at(-1);
      const ownNote = last?.kind === "edit" && last.generationId === target.id ? last : null;
      const next = foldDraftEdit({ version, revisionMessage: target.revisionMessage, lastNote: ownNote?.content ?? null, changes: edit.changes, same });
      target.draft = edit.draft as GenerationDto["draft"];
      target.revisionMessage = next.revisionMessage;
      target.trainerOrder = true;
      let message = ownNote;
      if (message) message.content = next.note;
      else {
        message = { id: uuid(), clientId: target.clientId, role: "trainer", kind: "edit", content: next.note, generationId: target.id, createdAt: new Date().toISOString() };
        state.messages.push(message);
      }
      const { clientId: _c, ...dto } = message;
      return structuredClone({ generation: target, message: dto, undo: [edit.inverse], folded: true, version, changes: edit.changes });
    }

    const now = new Date().toISOString();
    const generation: GenerationDto = {
      ...structuredClone(parent),
      id: uuid(),
      status: "validated",
      draft: edit.draft as GenerationDto["draft"],
      parentGenerationId: parent.id,
      revisionMessage: draftEditRevisionMessage(edit.changes),
      manualEdit: true,
      trainerOrder: true,
      approvedProgramId: null,
      rejectReason: null,
      createdAt: now,
    };
    state.generations.unshift(generation);
    const message: ChatMessageDto & { clientId: string } = {
      id: uuid(),
      clientId: parent.clientId,
      role: "trainer",
      kind: "edit",
      content: draftEditNote(version + 1, edit.changes),
      generationId: generation.id,
      createdAt: now,
    };
    state.messages.push(message);
    const { clientId: _c, ...dto } = message;
    return structuredClone({ generation, message: dto, undo: [edit.inverse], folded: false, version: version + 1, changes: edit.changes });
  },

  async reviseGeneration(id, message) {
    const parent = state.generations.find((g) => g.id === id);
    if (!parent || parent.status !== "validated" || !parent.draft) {
      throw new Error("generation is not validated");
    }
    assertWeekDraftApplies(parent);
    const child: GenerationDto = {
      id: uuid(),
      clientId: parent.clientId,
      basedOnProgramId: parent.basedOnProgramId,
      basedOnProgramVersion: parent.basedOnProgramVersion ?? null,
      kind: parent.kind ?? "block",
      targetWeek: parent.targetWeek ?? null,
      direction: parent.direction ?? null,
      goalId: parent.goalId ?? null,
      providerId: parent.providerId,
      model: parent.model,
      status: "pending",
      draft: null,
      error: null,
      parentGenerationId: parent.id,
      revisionMessage: message,
      trainerOrder: parent.trainerOrder ?? false,
      instructions: null,
      rejectReason: null,
      approvedProgramId: null,
      exampleProgramIds: parent.exampleProgramIds ?? [],
      createdAt: new Date().toISOString(),
    };
    state.generations.unshift(child);

    await delay(2200);

    if (child.status !== "pending") {
      return structuredClone(child);
    }

    child.status = "validated";
    child.draft = checkRoles(mockReviseDraft(parent.draft as any, message) as any);
    return structuredClone(child);
  },

  /** Mirrors /v1/ai/imports with the mock provider: the Week 11–12 sample reads fully, other text reads as unused. */
  async createImport(input) {
    const text = importLines(input.text).join("\n");
    if (text.length > IMPORT_MAX_CHARS) throw new Error(`notes are over ${IMPORT_MAX_CHARS.toLocaleString()} characters`);
    const lines = importLines(text);
    const chunks = chunkLines(lines);
    if (chunks.length === 0) throw new Error("nothing to read — paste some notes");
    const now = new Date().toISOString();
    const row: ImportDto = {
      id: uuid(),
      clientId: input.clientId,
      text,
      providerId: input.providerId ?? DEFAULT_PROVIDER_ID,
      model: input.model ?? "deepseek-flash",
      effort: input.effort ?? "max",
      status: "pending",
      chunksTotal: chunks.length,
      chunksDone: 0,
      result: null,
      error: null,
      historyProgramIds: null,
      createdAt: now,
      updatedAt: now,
    };
    state.imports.unshift(row);
    const outcomes: ImportChunkOutcome[] = [];
    for (const c of chunks) {
      // simulated model latency per chunk, so progress shows
      await delay(1300);
      if (row.status !== "pending") return structuredClone(row);
      outcomes.push({ ...c, ok: true, data: mockImportExtraction(lines, c.from, c.to) });
      row.chunksDone++;
    }
    const glossary = mergeGlossary(state.glossary);
    const result = buildImportResult(text, outcomes, glossary);
    const catalog = exercises.filter((e) => !e.archivedAt);
    const abbreviations = glossaryAbbreviations(glossary);
    for (const w of result.weeks)
      for (const d of w.days)
        for (const se of d.sessions) for (const e of se.exercises) e.match = matchExercise(e, catalog, state.aliases, abbreviations);
    Object.assign(row, { status: "done", result, updatedAt: new Date().toISOString() });
    return structuredClone(row);
  },

  async importRow(id) {
    await delay(120);
    const row = state.imports.find((r) => r.id === id);
    if (!row) throw new Error("import not found");
    return structuredClone(row);
  },

  async imports(clientId) {
    await delay(120);
    return state.imports
      .filter((r) => r.clientId === clientId)
      .slice(0, 5)
      .map(({ text, result: _result, error: _error, effort: _effort, updatedAt: _updatedAt, ...rest }) => ({ ...rest, preview: text.slice(0, 120) }));
  },

  async cancelImport(id) {
    await delay(150);
    const row = state.imports.find((r) => r.id === id);
    if (!row) throw new Error("import not found");
    if (row.status !== "pending") throw new Error(`import is ${row.status}, not pending`);
    row.status = "cancelled";
    return structuredClone(row);
  },

  /** Mirrors POST /v1/ai/imports/:id/history: the plan is rebuilt from the stored result. */
  async saveImportHistory(id, input) {
    await delay(400);
    const row = state.imports.find((r) => r.id === id);
    if (!row) throw new Error("import not found");
    if (row.status !== "done" || !row.result) throw new Error(`import is ${row.status}, not done`);
    if (row.historyProgramIds) throw new Error("history already saved — undo it first");
    if (input.weekStarts.length !== row.result.weeks.length) throw new Error("one start date per week");
    const latest = addDays(new Date().toISOString().slice(0, 10), 1);
    if (input.weekStarts.some((d) => !isIsoDate(d) || d > latest)) throw new Error("a week starts after today");
    const known = new Map(exercises.map((e) => [e.id, e.name]));
    if (Object.values(input.exercises).some((x) => !known.has(x))) throw new Error("unknown exercises");
    const client = state.clients.find((c) => c.id === row.clientId);
    const plan = buildImportHistory(row.result, {
      weekStarts: input.weekStarts,
      trainingDays: client?.trainingDays ?? null,
      exerciseIds: input.exercises,
      exerciseNames: Object.fromEntries(known),
      today: latest,
    });
    if (plan.programs.length === 0) throw new Error("nothing to save — no logged numbers could be used");
    const savedOn = new Date().toISOString().slice(0, 10);
    const saved = plan.programs.map((p) => {
      const program: ProgramDto = {
        id: `pg-${uuid().slice(0, 8)}`,
        trainerId: "me",
        clientId: row.clientId,
        name: p.name,
        description: `Imported from notes on ${savedOn}`,
        status: "archived",
        version: 1,
        aiAssisted: false,
        approvedBy: null,
        createdFromProgramId: null,
        direction: null,
        goalId: null,
        goalName: null,
        weeks: p.weeks,
        createdAt: new Date().toISOString(),
        activatedAt: `${p.activatedAt}T00:00:00.000Z`,
        startsOn: p.activatedAt,
        phasing: null,
      };
      state.programs = [...state.programs, program];
      for (const l of p.logs) {
        state.logs.push({
          sessionLogId: uuid(),
          clientId: row.clientId,
          programId: program.id,
          programSessionId: l.programSessionId,
          date: l.date,
          kind: "exercises",
          cardio: null,
          perceivedEnergy: undefined,
          notes: l.notes,
          sets: l.sets.map((x) => ({ ...x, type: "working" as const, rpe: undefined })),
        });
      }
      return { id: program.id, name: program.name };
    });
    row.historyProgramIds = saved.map((p) => p.id);
    const logs = plan.programs.flatMap((p) => p.logs);
    return { programs: saved, sessions: logs.length, sets: logs.reduce((n, l) => n + l.sets.length, 0), skipped: plan.skipped };
  },

  /** Mirrors DELETE /v1/ai/imports/:id/history: programs go, their logs with them. */
  async undoImportHistory(id) {
    await delay(250);
    const row = state.imports.find((r) => r.id === id);
    if (!row) throw new Error("import not found");
    const ids = new Set(row.historyProgramIds ?? []);
    if (!row.historyProgramIds) throw new Error("no saved history to undo");
    const removed = state.programs.filter((p) => ids.has(p.id)).length;
    state.programs = state.programs.filter((p) => !ids.has(p.id));
    state.logs = state.logs.filter((l) => !ids.has(l.programId));
    row.historyProgramIds = null;
    return { removed };
  },

  async roleLabels() {
    await delay(80);
    return structuredClone(mergedLabels());
  },

  async createRoleLabel(input) {
    await delay(150);
    const name = cleanText(input.name);
    const description = cleanText(input.description);
    if (!name) throw new Error("name is required");
    if (!description) throw new Error("say what the label means");
    const labels = mergedLabels();
    const rank = rankAfter(labels, input.after);
    const chip = input.chip ? cleanText(input.chip) || null : null;
    const archived = labels.find((l) => l.id && l.archived && l.name.toLowerCase() === name.toLowerCase());
    if (archived) {
      state.roleLabels = state.roleLabels.map((r) => (r.id === archived.id ? { ...r, name, chip, description, rank, archivedAt: null } : r));
      return roleLabelDto((l) => l.id === archived.id);
    }
    assertLabelNameFree(name);
    const id = uuid();
    state.roleLabels = [...state.roleLabels, { id, builtinKey: null, name, chip, description, rank, archivedAt: null }];
    return roleLabelDto((l) => l.id === id);
  },

  async patchRoleLabel(idOrKey, patch) {
    await delay(120);
    if (isBuiltinRole(idOrKey)) {
      if (patch.name !== undefined && cleanText(patch.name) !== EXERCISE_ROLE_INFO[idOrKey].name) throw new Error("built-in labels keep their name");
      const current = roleLabelDto((l) => l.key === idOrKey);
      const row = state.roleLabels.find((r) => r.builtinKey === idOrKey) ?? {
        id: uuid(),
        builtinKey: idOrKey,
        name: overrideRowName(idOrKey),
        chip: null,
        description: null,
        rank: current.rank,
        archivedAt: null,
      };
      const next = {
        ...row,
        ...(patch.chip !== undefined ? { chip: cleanText(patch.chip) || null } : {}),
        ...(patch.description !== undefined ? { description: cleanText(patch.description) || null } : {}),
        ...(patch.rank !== undefined ? { rank: patch.rank } : {}),
      };
      state.roleLabels = [...state.roleLabels.filter((r) => r.id !== row.id), next];
      return roleLabelDto((l) => l.key === idOrKey);
    }
    const row = state.roleLabels.find((r) => r.id === idOrKey && !r.builtinKey);
    if (!row) throw new Error("label not found");
    const next = { ...row };
    if (patch.name !== undefined) {
      const name = cleanText(patch.name);
      if (!name) throw new Error("name is required");
      if (name.toLowerCase() !== row.name.toLowerCase()) assertLabelNameFree(name, `label:${row.id}`);
      next.name = name;
    }
    if (patch.chip !== undefined) next.chip = cleanText(patch.chip) || null;
    if (patch.description !== undefined) {
      const description = cleanText(patch.description);
      if (!description) throw new Error("say what the label means");
      next.description = description;
    }
    if (patch.rank !== undefined) next.rank = patch.rank;
    state.roleLabels = state.roleLabels.map((r) => (r.id === row.id ? next : r));
    return roleLabelDto((l) => l.id === row.id);
  },

  async archiveRoleLabel(id) {
    await delay(120);
    if (isBuiltinRole(id)) throw new Error("built-in labels can't be removed");
    const row = state.roleLabels.find((r) => r.id === id && !r.builtinKey);
    if (!row) throw new Error("label not found");
    state.roleLabels = state.roleLabels.map((r) => (r.id === id ? { ...r, archivedAt: new Date().toISOString() } : r));
    return roleLabelDto((l) => l.id === id);
  },

  async saveAliases(items) {
    await delay(150);
    for (const i of items) {
      const alias = normalizeAlias(i.alias);
      if (!alias) throw new Error("alias is empty");
      if (!exercises.some((e) => e.id === i.exerciseId)) throw new Error("exercise not found");
      // like the API: a re-save replaces the same words stored in the legacy mark-stripped form
      const legacy = legacyNormalizeAlias(i.alias);
      if (legacy !== alias) state.aliases = state.aliases.filter((a) => !(a.trainerId !== null && a.alias === legacy));
      const mine = state.aliases.find((a) => a.trainerId !== null && a.alias === alias);
      if (mine) Object.assign(mine, { exerciseId: i.exerciseId, source: i.source });
      else state.aliases.push({ id: uuid(), alias, exerciseId: i.exerciseId, trainerId: "me", source: i.source });
    }
  },

  async aliases() {
    await delay(120);
    return aliasDtos();
  },

  async patchAlias(id, exerciseId) {
    await delay(150);
    const row = personalAlias(id);
    if (!exercises.some((e) => e.id === exerciseId)) throw new Error("exercise not found");
    Object.assign(row, { exerciseId, source: "manual" });
    return aliasDtos().find((a) => a.id === id)!;
  },

  async deleteAlias(id) {
    await delay(150);
    personalAlias(id);
    state.aliases = state.aliases.filter((a) => a.id !== id);
  },

  async glossary() {
    await delay(120);
    return structuredClone(mergeGlossary(state.glossary));
  },

  async createGlossaryTerm(input) {
    await delay(150);
    const term = cleanText(input.term);
    const meaning = cleanText(input.meaning);
    if (!term) throw new Error("term is required");
    if (!meaning) throw new Error("say what it means");
    assertTermFree(term);
    const id = uuid();
    state.glossary.push({ id, trainerId: "me", term, meaning, kind: input.kind });
    return glossaryDto(id);
  },

  async patchGlossaryTerm(id, patch) {
    await delay(150);
    const row = personalTerm(id);
    const next = { ...row };
    if (patch.term !== undefined) {
      next.term = cleanText(patch.term);
      if (!next.term) throw new Error("term is required");
      assertTermFree(next.term, id);
    }
    if (patch.meaning !== undefined) {
      next.meaning = cleanText(patch.meaning);
      if (!next.meaning) throw new Error("say what it means");
    }
    if (patch.kind !== undefined) next.kind = patch.kind;
    Object.assign(row, next);
    return glossaryDto(id);
  },

  async deleteGlossaryTerm(id) {
    await delay(150);
    personalTerm(id);
    state.glossary = state.glossary.filter((g) => g.id !== id);
  },

  async cancelGeneration(id) {
    await delay(150);
    const g = state.generations.find((g) => g.id === id);
    if (!g) throw new Error("generation not found");
    if (g.status !== "pending") throw new Error(`generation is ${g.status}, not pending`);
    g.status = "cancelled";
    return structuredClone(g);
  },

  async approveGeneration(id) {
    await delay(600);
    const gen = state.generations.find((g) => g.id === id);
    if (!gen || !gen.draft) throw new Error("generation not found");
    // Mirrors the API: a draft is approved at most once (a second tab, a retry).
    if (gen.status === "approved") throw Object.assign(new Error("This draft was already approved."), { status: 409 });
    const client = state.clients.find((c) => c.id === gen.clientId);
    // Mirrors the API: draft sessions get seq per kind in draft order; code places them.
    const toSessions = (draftSessions: AiDraftSessionDto[]): ProgramSessionDto[] => {
      const seq = { exercises: 0, cardio: 0 };
      return draftSessions.map((s) => {
        const kind = s.kind === "cardio" ? ("cardio" as const) : ("exercises" as const);
        const exercises =
          kind === "cardio"
            ? []
            : normalizeGroups(
                orderByBlock(fitBlocks(shownExerciseOrder(s.exercises, mergedLabels(), { keepOrder: gen.trainerOrder }))).map((e, ei) => ({
                  id: uuid(),
                  exerciseId: e.exerciseId ?? e.exerciseName ?? uuid(),
                  exerciseName: e.exerciseName ?? nameOf(e.exerciseId ?? ""),
                  role: e.role,
                  order: ei,
                  prescribedSets: e.prescribedSets,
                  notes: e.notes,
                  ...(e.group ? { group: e.group } : {}),
                  ...(e.block ? { block: e.block } : {}),
                }))
              );
        return {
          id: uuid(),
          name: s.name,
          seq: ++seq[kind],
          weekday: s.weekday ?? null,
          order: 0,
          kind,
          notes: s.notes,
          exercises,
          cardio: kind === "cardio" ? s.cardio : null,
        };
      });
    };
    const template = toSessions(draftWeek(gen.draft).sessions);

    if (gen.kind === "fill") {
      // Same as the API: only the AI's weeks, skipping any logged since; each keeps its calendar and letter.
      const prog = state.programs.find((p) => p.id === gen.basedOnProgramId);
      if (!prog) throw new Error("program not found");
      if (gen.basedOnProgramVersion != null && gen.basedOnProgramVersion !== prog.version) {
        throw Object.assign(new Error("This program changed after the fill was drafted. Draft the fill again."), { status: 409 });
      }
      const logged = new Set(loggedWeeks(prog as unknown as SignalProgram, state.logs));
      const writes = gen.draft.weeks.filter((w) => !w.locked && !logged.has(w.week) && prog.weeks.some((x) => x.week === w.week));
      if (!writes.length) {
        throw Object.assign(new Error("Every remaining week has been logged since this fill was drafted; nothing to write."), { status: 409 });
      }
      for (const w of writes) {
        const old = prog.weeks.find((x) => x.week === w.week);
        if (!old) continue;
        const oldAt = new Map(old.sessions.map((s) => [sessionKey(s), s]));
        const sessions = withCompactOrder(
          toSessions(w.sessions).map((s) => {
            const o = oldAt.get(sessionKey(s));
            return o ? { ...s, weekday: o.weekday ?? null, order: o.order } : { ...s, weekday: null, order: 99 };
          })
        );
        prog.weeks = prog.weeks.map((x) => (x.week === w.week ? { ...x, sessions } : x));
      }
      prog.version += 1;
      gen.status = "approved";
      gen.approvedProgramId = prog.id;
      return withNames(prog);
    }

    if (gen.kind === "week") {
      const targetProg = state.programs.find((p) => p.id === gen.basedOnProgramId);
      if (!targetProg) throw new Error("based-on program not found");
      assertWeekDraftApplies(gen);
      // Keep the old week's placement by session key; new sessions land unscheduled.
      const oldWeek = targetProg.weeks.find((w) => w.week === gen.targetWeek);
      const oldAt = new Map((oldWeek?.sessions ?? []).map((s) => [sessionKey(s), s]));
      const sessions = withCompactOrder(
        template.map((s) => {
          const old = oldAt.get(sessionKey(s));
          return old ? { ...s, weekday: old.weekday ?? null, order: old.order } : { ...s, weekday: null, order: 99 };
        })
      );
      targetProg.weeks = targetProg.weeks.map((w) =>
        w.week === gen.targetWeek ? { ...w, sessions } : w
      );
      targetProg.version += 1;
      gen.status = "approved";
      gen.approvedProgramId = targetProg.id;
      return withNames(targetProg);
    }

    // Every draft week becomes its program week (letter kept); AI weekdays that
    // pass the placement rules stay, the rest are re-placed.
    const built: ProgramWeekDto[] = gen.draft.weeks.map((w) => ({
      week: w.week,
      ...(w.rotation ? { rotation: w.rotation } : {}),
      sessions: w.week === gen.draft!.weeks[0].week ? template : toSessions(w.sessions),
    }));
    const weeks = placeWeeks(built, client, patternOf, { keepWeekdays: true });
    const program: ProgramDto = {
      id: uuid(),
      trainerId: "me",
      clientId: gen.clientId,
      name: gen.draft.name,
      description: gen.draft.clientSummary,
      status: "draft",
      version: 1,
      aiAssisted: true,
      approvedBy: "me",
      createdFromProgramId: gen.basedOnProgramId,
      direction: null,
      // picked while it was live, so an archived goal still lands; its name is the one it has now
      ...goalOfDraft(gen),
      createdAt: new Date().toISOString(),
      activatedAt: null,
      startsOn: null,
      phasing: gen.draft.phasing ?? null,
      weeks,
    };
    state.programs.unshift(program);
    gen.status = "approved";
    gen.approvedProgramId = program.id;
    return withNames(program);
  },

  async rejectGeneration(id, reason) {
    await delay(300);
    const gen = state.generations.find((g) => g.id === id);
    if (!gen) throw Object.assign(new Error("generation not found"), { status: 404 });
    // Mirrors the API: only a draft still waiting for review; an approve that got there first wins.
    if (gen.status !== "validated") {
      throw Object.assign(new Error(gen.status === "approved" ? "This draft was already approved." : `generation is ${gen.status}, not validated`), { status: 409 });
    }
    gen.status = "rejected";
    gen.rejectReason = reason ?? null;
    return gen;
  },

  async generateClientMessage(input) {
    await delay(800);
    const client = state.clients.find((c) => c.id === input.clientId);
    if (!client) throw new Error("Member not found.");
    const program = state.programs.find((p) => p.id === input.programId);
    if (!program) throw new Error("program not found");
    if (program.clientId !== input.clientId) {
      throw new Error("program does not belong to client");
    }
    const clientLogs = state.logs
      .filter((l) => l.clientId === input.clientId)
      .map((l) => ({
        programId: l.programId,
        date: l.date,
        programSessionId: l.programSessionId ?? null,
        kind: l.kind,
        cardio: l.cardio ?? null,
        flags: l.flags ?? null,
        sets: l.sets,
      }));
    const stats = weekSummary({
      program,
      logs: clientLogs,
      week: input.week,
      catalog: exercises.map((e) => ({ id: e.id, name: e.name })),
    });
    if (!stats) throw new Error(`week ${input.week} has no logged sessions`);

    const message = cannedClientMessage(stats);
    const row: ClientMessageDto = {
      id: uuid(),
      clientId: input.clientId,
      programId: input.programId,
      week: input.week,
      providerId: input.providerId ?? "mock",
      model: "mock-draft-v1",
      status: "validated",
      draft: { message },
      stats,
      finalText: null,
      error: null,
      createdAt: new Date().toISOString(),
    };
    state.clientMessages.unshift(row);
    return structuredClone(row);
  },

  async clientMessages(clientId) {
    await delay(200);
    return state.clientMessages
      .filter((m) => m.clientId === clientId)
      .map((m) => structuredClone(m));
  },

  async clientMessage(id) {
    const row = state.clientMessages.find((m) => m.id === id);
    if (!row) throw new Error("client message not found");
    return structuredClone(row);
  },

  async approveClientMessage(id, text) {
    await delay(400);
    const row = state.clientMessages.find((m) => m.id === id);
    if (!row) throw new Error("client message not found");
    if (row.status !== "validated") {
      throw new Error(`client message is ${row.status}, not validated`);
    }
    if (!row.draft) throw new Error("client message has no draft");
    if (text !== undefined && !text.trim()) throw new Error("text must not be empty");
    row.status = "approved";
    row.finalText = (text ?? row.draft.message).trim();
    return structuredClone(row);
  },

  async rejectClientMessage(id) {
    await delay(300);
    const row = state.clientMessages.find((m) => m.id === id);
    if (!row) throw new Error("client message not found");
    row.status = "rejected";
    return structuredClone(row);
  },

  async preferences() {
    await delay(150);
    return structuredClone(state.preferences);
  },

  async distillPreferences(input) {
    // Simulated distillation latency — matches the generate feel.
    await delay(2500);
    const clientId = input.clientId ?? null;
    const scoped = clientId
      ? state.generations.filter((g) => g.clientId === clientId)
      : state.generations;
    // Oldest-first, mirroring the server's gather order.
    const rows = [...scoped].reverse();

    const signals: PreferenceSignal[] = [];
    for (const gen of rows) {
      const clientName = state.clients.find((c) => c.id === gen.clientId)?.name ?? null;
      if (gen.instructions && gen.instructions.trim().length > 0) {
        signals.push({ kind: "instruction", clientName, at: gen.createdAt, text: gen.instructions });
      }
      if (gen.revisionMessage && gen.revisionMessage.trim().length > 0) {
        signals.push({ kind: "revision", clientName, at: gen.createdAt, text: gen.revisionMessage });
      }
      if (gen.rejectReason && gen.rejectReason.trim().length > 0) {
        signals.push({ kind: "reject", clientName, at: gen.createdAt, text: gen.rejectReason });
      }
      if (gen.approvedProgramId && gen.draft) {
        const prog = state.programs.find((p) => p.id === gen.approvedProgramId);
        if (prog) {
          const diffText = diffRowsToText(
            diffSources(
              aiDraftToDiffSource(gen.draft as never),
              programWeeksToDiffSource(prog.weeks)
            )
          );
          if (diffText.length > 0) {
            signals.push({ kind: "approved-diff", clientName, at: gen.createdAt, text: diffText });
          }
        }
      }
    }

    if (signals.length === 0) throw Object.assign(new Error("no feedback signals to distill"), { status: 422 });

    const document = mockDistillPreferences(signals);
    const existing = state.preferences.find((p) =>
      clientId ? p.clientId === clientId : p.clientId === null
    );
    if (existing) {
      existing.document = document;
      existing.providerId = input.providerId ?? existing.providerId;
      existing.model = input.model ?? existing.model;
      existing.updatedAt = new Date().toISOString();
      return structuredClone(existing);
    }
    const row: PreferencesDto = {
      id: uuid(),
      clientId,
      clientName: clientId
        ? state.clients.find((c) => c.id === clientId)?.name ?? null
        : null,
      document,
      providerId: input.providerId ?? DEFAULT_PROVIDER_ID,
      model: input.model ?? "deepseek-flash",
      updatedAt: new Date().toISOString(),
    };
    state.preferences.unshift(row);
    return structuredClone(row);
  },

  async deletePreference(id) {
    await delay(200);
    const idx = state.preferences.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error("preference not found");
    state.preferences.splice(idx, 1);
  },

  /** Same shared rule engine the API runs — over the in-memory fixtures. */
  async notifications(): Promise<SignalDto[]> {
    await delay(250);
    return openSignals();
  },

  async snoozeSignal(id, until) {
    snoozeUntil(id, until);
  },

  async chains() {
    await delay(120);
    return state.chains.map((c) => ({ ...c, muscleGroups: [...c.muscleGroups] }));
  },

  async updateChain(id: string, input: { muscleGroups: string[] }) {
    await delay(200);
    const parsed = KineticChainInput.safeParse(input);
    if (!parsed.success) {
      throw new Error("invalid chain");
    }
    const idx = state.chains.findIndex((c) => c.id === id);
    if (idx === -1) {
      throw new Error("chain not found");
    }
    const updated: KineticChainDto = {
      ...state.chains[idx],
      muscleGroups: [...parsed.data.muscleGroups],
    };
    state.chains[idx] = updated;
    return { ...updated, muscleGroups: [...updated.muscleGroups] };
  },

  async chainWeek(clientId: string): Promise<ChainWeekDto> {
    await delay(150);
    const d = new Date();
    const dayOffset = (d.getDay() + 6) % 7;
    const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dayOffset);
    const weekStart = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;

    const clientLogs = state.logs.filter((l) => l.clientId === clientId && l.date >= weekStart);
    const counts = chainSetCounts(state.chains, clientLogs, exercises, weekStart);

    return {
      weekStart,
      chains: state.chains.map((c) => ({
        id: c.id,
        name: c.name,
        muscleGroups: [...c.muscleGroups],
        sets: counts[c.id] ?? 0,
      })),
    };
  },

  async chatMessages(clientId) {
    await delay(200);
    return structuredClone(state.messages.filter((m) => m.clientId === clientId));
  },

  async sendChatMessage(input) {
    await delay(1200);
    const client = state.clients.find((c) => c.id === input.clientId);
    if (!client) throw new Error("Member not found.");
    const trimmed = input.message.trim();
    if (!trimmed) throw new Error("message must not be empty");

    const trainerRow: ChatMessageDto & { clientId: string } = {
      id: uuid(),
      clientId: input.clientId,
      role: "trainer",
      kind: "chat",
      content: trimmed,
      generationId: null,
      createdAt: new Date().toISOString(),
    };
    const assistantRow: ChatMessageDto & { clientId: string } = {
      id: uuid(),
      clientId: input.clientId,
      role: "assistant",
      kind: "chat",
      content: mockChatReply(trimmed, client.name),
      generationId: null,
      createdAt: new Date().toISOString(),
    };
    state.messages.push(trainerRow, assistantRow);
    return structuredClone([trainerRow, assistantRow]);
  },

  async chatTurn(input) {
    const trimmed = input.message.trim();
    if (!trimmed) throw new Error("message must not be empty");

    // Without a target draft it is a plain Q&A turn.
    if (!input.generationId) {
      const rows = await mockApi.sendChatMessage({
        clientId: input.clientId,
        message: trimmed,
        providerId: input.providerId,
      });
      return { messages: rows, generation: null };
    }

    const about = state.generations.find((g) => g.id === input.generationId);
    if (about) assertWeekDraftApplies(about);

    // Question-shaped messages never draft (same heuristic as the API mock).
    const question = /^(why|what|how|who|when|where|which|does|do|is|are|can|could|should|\?)/i.test(trimmed);
    // Reply-only turns answer fast; revising mirrors live revise latency so
    // the chat page's generating state is observable in demo mode.
    await delay(question ? 1200 : 2200);

    const client = state.clients.find((c) => c.id === input.clientId);
    const now = new Date().toISOString();
    const trainerRow: ChatMessageDto & { clientId: string } = {
      id: uuid(),
      clientId: input.clientId,
      role: "trainer",
      kind: "revision",
      content: trimmed,
      generationId: null,
      createdAt: now,
    };

    if (question) {
      const assistantRow: ChatMessageDto & { clientId: string } = {
        id: uuid(),
        clientId: input.clientId,
        role: "assistant",
        kind: "chat",
        content: mockChatReply(trimmed, client?.name ?? null),
        generationId: null,
        createdAt: new Date().toISOString(),
      };
      state.messages.push(trainerRow, assistantRow);
      return {
        messages: structuredClone([trainerRow, assistantRow]),
        generation: null,
      };
    }

    const target = state.generations.find((g) => g.id === input.generationId);
    if (!target) throw new Error("generation not found");
    const assistantRow: ChatMessageDto & { clientId: string } = {
      id: uuid(),
      clientId: input.clientId,
      role: "assistant",
      kind: "proposal",
      content: `Proposed: ${trimmed}`,
      generationId: null,
      proposal: {
        ...mockProposal(target.draft as any, trimmed),
        parentGenerationId: input.generationId,
        builtGenerationId: null,
        requestMessageId: trainerRow.id,
      },
      createdAt: new Date().toISOString(),
    };
    state.messages.push(trainerRow, assistantRow);
    return {
      messages: structuredClone([trainerRow, assistantRow]),
      generation: null,
    };
  },

  async buildProposal(messageId, _opts) {
    const row = state.messages.find((m) => m.id === messageId);
    if (!row || row.kind !== "proposal" || !row.proposal) throw new Error("proposal not found");
    if (row.proposal.builtGenerationId) throw new Error("proposal already built");
    const parent = state.generations.find((g) => g.id === row.proposal!.parentGenerationId);
    if (state.generations.some((g) => g.parentGenerationId === parent?.id && g.manualEdit && g.status === "validated")) {
      throw new Error("the draft was edited by hand since this proposal — ask again");
    }
    if (parent) assertWeekDraftApplies(parent);
    const pending: GenerationDto = {
      ...structuredClone(parent!),
      id: uuid(),
      status: "pending",
      parentGenerationId: parent!.id,
      createdAt: new Date().toISOString(),
    };
    state.generations.unshift(pending);
    await delay(4000);
    if (pending.status === "cancelled") {
      const err: ChatMessageDto & { clientId: string } = {
        id: uuid(),
        clientId: row.clientId,
        role: "assistant" as const,
        kind: "error" as const,
        content: "Build cancelled. The draft is unchanged.",
        generationId: pending.id,
        createdAt: new Date().toISOString(),
      };
      state.messages.push(err);
      return { messages: structuredClone([err]), generation: structuredClone(pending) };
    }
    state.generations.splice(state.generations.indexOf(pending), 1);
    // History shows the trainer's request, not the proposal summary.
    const requestText = state.messages.find((m) => m.id === row.proposal!.requestMessageId)?.content ?? row.proposal.summary;
    const child = reviseDraftInState(state, parent!.id, requestText);
    // Same as the API: keep only the proposed changes, list the rest.
    const scoped = scopeToProposal(parent!.draft as any, mockApplyProposal(child.draft as any, row.proposal), row.proposal);
    child.draft = scoped.draft as any;
    child.discardedChanges = scoped.discarded;
    row.proposal.builtGenerationId = child.id;
    // Same as the API: a change repeated across weeks counts once.
    const n = mergeWeekChanges(diffDrafts(parent!.draft as any, child.draft as any)).length;
    const d = mergeWeekChanges(scoped.discarded).length;
    const out: ChatMessageDto & { clientId: string } = {
      id: uuid(),
      clientId: row.clientId,
      role: "assistant" as const,
      kind: "draft" as const,
      content: `Built from the proposal: ${n} ${n === 1 ? "change" : "changes"}.${d ? ` The AI also changed ${d} ${d === 1 ? "thing" : "things"} outside the proposal. Kept as before.` : ""}\n\n${draftNoticeText(child.draft as any)}`,
      generationId: child.id,
      createdAt: new Date().toISOString(),
    };
    state.messages.push(out);
    return { messages: structuredClone([out]), generation: structuredClone(child) };
  },

  async clearChat(clientId) {
    await delay(200);
    state.messages = state.messages.filter((m) => m.clientId !== clientId);
  },

  async rateLlmOutput(input) {
    await delay(150);
    const comment = input.comment?.trim() || null;
    const correction = input.correction?.trim() || null;
    const verdict: LlmVerdictDto = {
      id: uuid(),
      subjectKind: input.subjectKind,
      subjectId: input.subjectId,
      signal: input.signal,
      reasonTags: [...(input.reasonTags ?? [])],
      comment,
      correction,
      scope: input.scope ?? "once",
      createdAt: new Date().toISOString(),
    };
    verdicts.set(input.subjectId, verdict);
    if (input.violatedRuleId) markViolated(input.violatedRuleId);
    const learned = await learnFrom({
      subjectKind: input.subjectKind,
      subjectId: input.subjectId,
      anchor: null,
      comment,
      correction,
      scope: input.scope ?? "once",
      reasonTags: input.reasonTags,
      feedbackId: verdict.id,
    });
    return { ...verdict, reasonTags: [...verdict.reasonTags], ...learned };
  },
  async clearLlmVerdict(_kind, subjectId) {
    await delay(120);
    verdicts.delete(subjectId);
  },
  async llmVerdicts(subjectIds) {
    await delay(80);
    return subjectIds.flatMap((id) => {
      const v = verdicts.get(id);
      return v ? [{ ...v, reasonTags: [...v.reasonTags] }] : [];
    });
  },
  async recordLlmSignal() {
    // Demo mode keeps no dataset — implicit signals are accepted and dropped.
  },

  async addNote(input) {
    await delay(200);
    const comment = input.comment.trim() || null;
    const correction = input.correction?.trim() || null;
    if (!comment && !correction) throw new Error("write a note or what to do instead");
    if (!subjectClientId(input.subjectKind, input.subjectId)) throw new Error("subject not found");
    if (input.violatedRuleId && !rules.some((r) => r.id === input.violatedRuleId && r.status === "active")) {
      throw new Error("rule not found");
    }
    const note: LlmNoteDto = {
      id: uuid(),
      subjectKind: input.subjectKind,
      subjectId: input.subjectId,
      anchor: JSON.parse(JSON.stringify(input.anchor)) as NoteAnchorDto, // may be a $state proxy
      anchorText: anchorText(input.anchor),
      comment,
      correction,
      scope: input.scope ?? "once",
      ruleId: input.violatedRuleId ?? null,
      createdAt: new Date().toISOString(),
    };
    notes.push(note);
    if (input.violatedRuleId) markViolated(input.violatedRuleId);
    const learned = await learnFrom({ ...note, feedbackId: note.id });
    return { note: structuredClone(note), ...learned };
  },
  async llmNotes(subjectIds) {
    await delay(60);
    return structuredClone(notes.filter((n) => subjectIds.includes(n.subjectId)));
  },
  async applyNote(noteId) {
    const note = notes.find((n) => n.id === noteId);
    if (!note) throw new Error("note not found");
    if (note.subjectKind !== "generation") throw new Error("only notes on a draft can be applied");
    await delay(900);
    return structuredClone(reviseDraftInState(state, note.subjectId, noteRevisionText(note)));
  },

  async coachingRules() {
    await delay(120);
    return rules.map((r) => ruleView(r, true));
  },
  async createCoachingRule(input) {
    await delay(150);
    const text = input.text.trim();
    if (text.length < 3) throw new Error("rule is too short");
    const now = new Date().toISOString();
    const rule: CoachingRuleDto = {
      id: uuid(),
      clientId: input.clientId ?? null,
      clientName: null,
      text,
      category: input.category ?? "style",
      status: "active",
      source: "manual",
      appliedCount: 0,
      violatedCount: 0,
      createdAt: now,
      updatedAt: now,
      sources: [],
    };
    rules.unshift(rule);
    return ruleView(rule);
  },
  async updateCoachingRule(id, patch) {
    await delay(120);
    const rule = findRule(id);
    if (patch.text !== undefined) rule.text = patch.text.trim();
    if (patch.category !== undefined) rule.category = patch.category;
    if (patch.clientId !== undefined) rule.clientId = patch.clientId;
    if (patch.status !== undefined) rule.status = patch.status;
    rule.updatedAt = new Date().toISOString();
    return ruleView(rule);
  },
  async confirmCoachingRule(id, input) {
    await delay(120);
    const rule = findRule(id);
    if (rule.status !== "proposed") throw new Error(`rule is ${rule.status}, not proposed`);
    const clientId = input.scope === "always" ? null : (input.clientId ?? rule.clientId);
    if (input.scope === "client" && !clientId) throw new Error("which client? pass clientId");
    rule.status = "active";
    rule.clientId = clientId;
    if (input.text?.trim()) rule.text = input.text.trim();
    rule.updatedAt = new Date().toISOString();
    for (const n of notes) if (rule.sources?.some((s) => s.id === n.id) && !n.ruleId) n.ruleId = rule.id;
    return ruleView(rule);
  },
  async dismissCoachingRule(id) {
    await delay(100);
    const rule = findRule(id);
    if (rule.status !== "proposed") throw new Error("only a proposed rule can be dismissed");
    rule.status = "retired";
    rule.updatedAt = new Date().toISOString();
    return ruleView(rule);
  },
  async deleteCoachingRule(id) {
    await delay(100);
    findRule(id);
    rules = rules.filter((r) => r.id !== id);
  },
  async extractChatRule(input) {
    await delay(500);
    const gen = state.generations.find((g) => g.id === input.generationId);
    if (!gen || !gen.revisionMessage || !gen.parentGenerationId) throw new Error("only a revised draft can teach a rule");
    const learned = await learnFrom({
      subjectKind: "generation",
      subjectId: gen.id,
      anchor: null,
      comment: gen.revisionMessage,
      correction: null,
      scope: input.scope ?? "client",
      feedbackId: null,
      source: "chat",
    });
    if (!learned.rule) throw new Error(learned.ruleError ?? "nothing to learn");
    return learned.rule;
  },
};

// ---------------------------------------------------------------------------
// Demo notes + coaching rules (in memory)
// ---------------------------------------------------------------------------

const notes: LlmNoteDto[] = [];
let rules: CoachingRuleDto[] = [];

function findRule(id: string): CoachingRuleDto {
  const rule = rules.find((r) => r.id === id);
  if (!rule) throw new Error("rule not found");
  return rule;
}

function markViolated(ruleId: string) {
  const rule = rules.find((r) => r.id === ruleId && r.status === "active");
  if (rule) rule.violatedCount += 1;
}

/** A copy with the client's name filled in; sources only on the list. */
function ruleView(rule: CoachingRuleDto, withSources = false): CoachingRuleDto {
  const clientName = rule.clientId ? (state.clients.find((c) => c.id === rule.clientId)?.name ?? null) : null;
  const { sources, ...rest } = structuredClone(rule);
  return withSources ? { ...rest, clientName, sources: sources ?? [] } : { ...rest, clientName };
}

function subjectClientId(kind: LlmSubjectKindDto, id: string): string | null {
  if (kind === "generation") return state.generations.find((g) => g.id === id)?.clientId ?? null;
  if (kind === "chat_message") return state.messages.find((m) => m.id === id)?.clientId ?? null;
  return state.clientMessages.find((m) => m.id === id)?.clientId ?? null;
}

/** Same contract as the API: scope "once" learns nothing; otherwise one proposed rule. */
async function learnFrom(input: {
  subjectKind: LlmSubjectKindDto;
  subjectId: string;
  anchor: NoteAnchorDto | null;
  comment: string | null;
  correction: string | null;
  scope: NoteScopeDto;
  reasonTags?: readonly string[];
  feedbackId: string | null;
  source?: "note" | "chat";
}): Promise<LearnedDto> {
  if (input.scope === "once" || (!input.comment && !input.correction)) return { rule: null, ruleError: null };
  // like the API: proposing a rule is AI writing
  if (!mockFeatureOn("aiDrafts")) return { rule: null, ruleError: "AI writing is off for this account" };
  await delay(500);
  const extracted = mockExtractRule({ ...input, scope: input.scope });
  const clientId = input.scope === "client" ? subjectClientId(input.subjectKind, input.subjectId) : null;
  const now = new Date().toISOString();
  const rule: CoachingRuleDto = {
    id: uuid(),
    clientId,
    clientName: null,
    text: extracted.rule,
    category: extracted.category,
    status: "proposed",
    source: input.source ?? "note",
    appliedCount: 0,
    violatedCount: 0,
    createdAt: now,
    updatedAt: now,
    sources: input.feedbackId
      ? [{ id: input.feedbackId, anchorText: anchorText(input.anchor), comment: input.comment, correction: input.correction, createdAt: now }]
      : [{ id: uuid(), anchorText: "chat revision", comment: input.comment, correction: input.correction, createdAt: now }],
  };
  rules.unshift(rule);
  return { rule: ruleView(rule), ruleError: null };
}

/** Demo verdicts: latest 👍/👎 per subject, in memory. */
const verdicts = new Map<string, LlmVerdictDto>();

/** The name of the program session a log was saved against, when the demo program still has it. */
function sessionNameOf(programId: string, sessionId: string | null | undefined): string | null {
  if (!sessionId) return null;
  const program = state.programs.find((p) => p.id === programId);
  return program?.weeks.flatMap((w) => w.sessions).find((s) => s.id === sessionId)?.name ?? null;
}

/** Open signals over the demo fixtures, snooze-filtered and loudest first — the mock of the API's openSignals. */
function openSignals(): SignalDto[] {
  const signals: SignalDto[] = [];
  for (const client of state.clients) {
    if (client.status === "archived") continue;
    const current =
      state.programs.find((p) => p.clientId === client.id && p.status === "active") ?? null;
    const clientLogs = state.logs
      .filter((l) => l.clientId === client.id)
      .map((l) => ({
        programId: l.programId, date: l.date, programSessionId: l.programSessionId ?? null, kind: l.kind, cardio: l.cardio ?? null, flags: l.flags ?? null, sets: l.sets,
        perceivedEnergy: l.perceivedEnergy ?? null, readiness: l.readiness ?? null, notes: l.notes ?? null, loggedBy: l.loggedBy ?? "trainer",
        id: l.sessionLogId, sessionName: l.prescription?.session.name ?? sessionNameOf(l.programId, l.programSessionId),
      }));
    if (current) signals.push(...computeSignals(current, clientLogs, nameOf, client.sessionsPerWeek, undefined, deloadRulesText(effectiveDeload(state.deload, client.deloadSettings))));
    // Cardio targets are a client attribute — checked with or without a program (F18).
    if (client.cardioTarget) {
      const behind = cardioBehindSignal(
        { programId: current?.id ?? null, clientId: client.id },
        client.cardioTarget,
        clientLogs,
        Date.now(),
        client.createdAt ?? null,
        // like the API: the block week of the active program, else Mon–Sun; quiet after the block ends
        cardioWeekStart(current, clientLogs, localDateOf(Date.now())),
        cardioTargetEnded(current, clientLogs, localDateOf(Date.now()))
      );
      if (behind) signals.push(behind);
    }
    const owner = { programId: current?.id ?? null, clientId: client.id };
    signals.push(...painFlagSignals(owner, clientLogs, nameOf), ...lowReadinessSignals(owner, clientLogs), ...clientNoteSignals(owner, clientLogs), ...clientLogSignals(owner, clientLogs));
  }
  return activeSignals(signals).sort(bySeverity);
}

const ROSTER_RANK = { active: 0, paused: 1, archived: 2 } as const;

/** Same filter/sort/page as GET /v1/clients/roster, over the demo state. */
function mockRoster(query: RosterQuery): RosterPageDto {
  const limit = query.limit ?? DEFAULT_PAGE_LIMIT;
  if (!isPageLimit(limit)) throw Object.assign(new Error(`limit must be one of ${PAGE_LIMITS.join(", ")}`), { status: 422 });
  const status = query.status ?? "all";
  const q = query.q?.trim().toLowerCase() ?? "";
  const scoped = state.clients.filter(
    (c) => !q || c.name.toLowerCase().includes(q) || (c.email ?? "").toLowerCase().includes(q)
  );
  // `all` is everyone still on the roster: archived members only show under the archived filter.
  const counts = { all: 0, active: 0, paused: 0, archived: 0 };
  for (const c of scoped) {
    counts[c.status]++;
    if (c.status !== "archived") counts.all++;
  }

  const lastOf = new Map<string, string>();
  for (const l of state.logs) {
    const d = l.date.slice(0, 10);
    if ((lastOf.get(l.clientId) ?? "") < d) lastOf.set(l.clientId, d);
  }
  const byName = (a: ClientDto, b: ClientDto) => a.name.localeCompare(b.name);
  const sorted = scoped
    .filter((c) => (status === "all" ? c.status !== "archived" : c.status === status))
    .sort(
      query.sort === "last"
        ? (a, b) => (lastOf.get(b.id) ?? "").localeCompare(lastOf.get(a.id) ?? "") || byName(a, b)
        : query.sort === "recent"
          ? (a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")
          : (a, b) => ROSTER_RANK[a.status] - ROSTER_RANK[b.status] || byName(a, b)
    );
  const page = pageOf(sorted, query.page ?? 1, limit);

  const attention = new Map<string, number>();
  for (const s of openSignals()) if (s.clientId && !FEED_ONLY_KINDS.has(s.kind)) attention.set(s.clientId, (attention.get(s.clientId) ?? 0) + 1);

  const items = page.items.map((c) => {
    const p = state.programs.find((x) => x.clientId === c.id && x.status === "active");
    const logs = p ? state.logs.filter((l) => l.programId === p.id).map((l) => ({ programId: l.programId, date: l.date, sets: [] })) : [];
    return {
      id: c.id,
      name: c.name,
      email: c.email,
      status: c.status,
      goals: c.goals,
      limitations: c.limitations,
      sessionsPerWeek: c.sessionsPerWeek,
      trainingDays: c.trainingDays ?? [],
      cardioTarget: c.cardioTarget ?? null,
      createdAt: c.createdAt ?? "",
      lastSessionAt: lastOf.get(c.id) ?? null,
      program: p
        ? { id: p.id, name: p.name, goalName: p.goalName ?? null, week: weekOf(p, logs), weeks: p.weeks.length }
        : null,
      attention: attention.get(c.id) ?? 0,
    };
  });
  return { ...page, items, counts };
}

export const mockApi: TrainerApi = withKindAlias(rawMockApi);

/** The client portal's mock runs over this same state, as the demo client. */
/**
 * Swap the demo members, programs, logs and portal links for the 25-member roster until the
 * returned function puts them back. For tests that compare request counts across roster sizes.
 */
function useBigRoster(): () => void {
  const saved = { clients: state.clients, programs: state.programs, logs: state.logs, portal: state.portal };
  const big = bigRoster();
  Object.assign(state, { clients: big.clients, programs: big.programs, logs: big.logs, portal: big.portal });
  return () => Object.assign(state, saved);
}

export { useBigRoster as mockUseBigRoster, state as mockState, logDto as mockLogDto, nameOf as mockExerciseName, logPrescriptionOf as mockLogPrescription };
