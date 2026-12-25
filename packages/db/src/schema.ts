import {
  type AnyPgColumn,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  smallint,
  jsonb,
  numeric,
  pgTable,
  pgView,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql, type SQL } from "drizzle-orm";
import { normalizeKind, normalizeKinds, upgradeDraft } from "@pt/shared";
import type {
  WeeksChoice,
  AiClientMessageDraft,
  AiProgramDraft,
  GenerationKind,
  SlotChange,
  CardioLog,
  CardioMetric,
  CardioTarget,
  CardioTemplatePrescription,
  DisplayUnits,
  PortalPermissions,
  HrZoneMethod,
  HrZones,
  LogPrescription,
  Vo2Protocol,
  DeloadSettings,
  OneRepMaxes,
  ClientExperience,
  ClientSex,
  ClientStatus,
  ExampleLevel,
  FeedbackAiMeta,
  FeedbackShip,
  FeedbackAiMode,
  FeedbackAuthorKind,
  FeedbackContext,
  FeedbackEmailPrefs,
  FeedbackKind,
  FeedbackStatus,
  FeedbackVisibility,
  FeedbackAttachmentKind,
  FunctionalMovement,
  GenerationStatus,
  AliasSource,
  ImportResult,
  ImportStatus,
  LlmCallStatus,
  LlmPurpose,
  LlmSignal,
  LlmSubjectKind,
  MovementPattern,
  NoteAnchor,
  NoteScope,
  CoachingRuleCategory,
  CoachingRuleSource,
  CoachingRuleStatus,
  Phasing,
  ProgramStatus,
  ProgramWeek,
  SessionKind,
  SessionTypeFormat,
  LoggedBy,
  SetType,
  StoredChatProposal,
  WeekPlan,
  WeekSummaryStats,
  BuiltinRole,
  GlossaryKind,
  Readiness,
  SessionFlag,
  PlatformRole,
} from "@pt/shared";

/**
 * Session kind alias (docs/kind-rename-plan.md): columns that hold a session
 * kind or a session type format pass through the shared normalizer both ways,
 * so a "lifting" value (release-1 rows, AI history, an old client) reads as
 * "exercises" and is never written back. Same column types in SQL.
 */
const kindText = <T extends string>() =>
  customType<{ data: T; driverData: string }>({
    dataType: () => "text",
    toDriver: (v) => normalizeKind(v),
    fromDriver: (v) => normalizeKind(v) as T,
  });

/** jsonb whose nested `kind` / `format` values pass through the alias (normalizeKinds) on read and write. */
const kindJsonb = <T>() =>
  customType<{ data: T; driverData: unknown }>({
    dataType: () => "jsonb",
    toDriver: (v) => JSON.stringify(normalizeKinds(v)),
    fromDriver: (v) => normalizeKinds(typeof v === "string" ? JSON.parse(v) : v) as T,
  });

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export const trainers = pgTable("trainers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  /** Google account id (`sub`) — set on first Google sign-in. */
  googleSub: text("google_sub").unique(),
  avatarUrl: text("avatar_url"),
  /** Platform role (admin / support); null = an ordinary trainer. ADMIN_EMAIL is admin whatever this says. */
  platformRole: text("platform_role").$type<PlatformRole>(),
  /** Set by the platform admin to block sign-in; null = access allowed. */
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
  lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true }),
  /** Opt-out switch for feedback emails (new items, replies, status changes). */
  feedbackEmails: boolean("feedback_emails").notNull().default(true),
  /** Which feedback emails, under the master switch above. */
  feedbackEmailPrefs: jsonb("feedback_email_prefs")
    .$type<FeedbackEmailPrefs>()
    .notNull()
    .default(sql`'{"newTickets":true,"replies":"all","status":true}'::jsonb`),
  /** Feedback auto-reply agent: off / drafts / auto. Only the admin's value is read. */
  feedbackAiMode: text("feedback_ai_mode").$type<FeedbackAiMode>().notNull().default("drafts"),
  /** Secret for unsubscribe links in emails; created on first email, resettable. */
  emailToken: text("email_token").unique(),
  /** The trainer's deload rule — null = the built-in default (read through `effectiveDeload`). */
  deloadSettings: jsonb("deload_settings").$type<DeloadSettings>(),
  /** Built-in scheme presets (SCHEME_PRESETS keys) this trainer has hidden from the picker. */
  hiddenSchemePresets: text("hidden_scheme_presets").array().notNull().default(sql`'{}'::text[]`),
  /** The generate page's last Weeks choice (FB-013); null = same every week. */
  lastWeeksChoice: text("last_weeks_choice").$type<WeeksChoice>(),
  /** kg/lb and km/mi for showing and entering values; null = metric. Storage stays metric. */
  displayUnits: jsonb("display_units").$type<DisplayUnits>(),
  /** Built-in cardio templates (CARDIO_TEMPLATE_PRESETS keys) this trainer has hidden. */
  hiddenCardioPresets: text("hidden_cardio_presets").array().notNull().default(sql`'{}'::text[]`),
  /** Non-null = this account is a team (and its display name, "Kai's Studio"); null = a solo account. */
  teamName: text("team_name"),
  /** This person has no usable account of their own: they always work inside a team (docs/teams-plan.md). */
  memberOnly: boolean("member_only").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Signed-in browser sessions. `id` is the sha256 of the cookie token, never the token itself. */
export const authSessions = pgTable("auth_sessions", {
  id: text("id").primaryKey(),
  trainerId: uuid("trainer_id")
    .notNull()
    .references(() => trainers.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** "View as trainer": while `acting_until` is in the future this session sees this trainer's account. */
  actingAsTrainerId: uuid("acting_as_trainer_id").references(() => trainers.id, { onDelete: "set null" }),
  actingUntil: timestamp("acting_until", { withTimezone: true }),
  /** Allow-edits unlock: writes go through (and are recorded) until this time; never past `acting_until`. */
  actingWritesUntil: timestamp("acting_writes_until", { withTimezone: true }),
  /** The open `impersonations` audit row for the current view. */
  impersonationId: uuid("impersonation_id").references((): AnyPgColumn => impersonations.id, { onDelete: "set null" }),
  /**
   * The account this session works in (a team the person is a member of); null = the default
   * (their own account, or a member-only person's first team). Only applies while the
   * membership is live — the resolver checks it on every request and never writes.
   */
  workspaceTrainerId: uuid("workspace_trainer_id").references(() => trainers.id, { onDelete: "set null" }),
});

export const clients = pgTable("clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id")
    .notNull()
    .references(() => trainers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  email: text("email"),
  status: text("status").$type<ClientStatus>().notNull().default("active"),
  goals: text("goals"),
  limitations: text("limitations"),
  /** Exercise sessions per week (cardio does not count). */
  sessionsPerWeek: integer("sessions_per_week"),
  /** Planned training weekdays as ISO ints (1=Mon … 7=Sun). */
  trainingDays: jsonb("training_days").$type<number[]>(),
  /** Standing weekly cardio target {unit, value} — null = none. */
  cardioTarget: jsonb("cardio_target").$type<CardioTarget>(),
  /** ISO weekdays available for cardio — null = trainingDays. */
  cardioDays: jsonb("cardio_days").$type<number[]>(),
  /** ISO weekday the long run is pinned to — null = placer decides. */
  longRunDay: integer("long_run_day"),
  /** Current 1RMs, exerciseId → { kg, date } — null = none recorded. Drives %1RM loads. */
  oneRepMaxes: jsonb("one_rep_maxes").$type<OneRepMaxes>(),
  /** Client basics — all optional. Dates are calendar days (string mode, no TZ shift). */
  experience: text("experience").$type<ClientExperience>(),
  birthDate: date("birth_date", { mode: "string" }),
  sex: text("sex").$type<ClientSex>(),
  bodyweightKg: real("bodyweight_kg"),
  heightCm: real("height_cm"),
  /** Day the client started with this trainer. Admin-only — never sent to the AI. */
  startedOn: date("started_on", { mode: "string" }),
  /** Contact phone. Admin-only — never sent to the AI. */
  phone: text("phone"),
  /** This client's deload rule — null = the trainer's (read through `effectiveDeload`). */
  deloadSettings: jsonb("deload_settings").$type<DeloadSettings>(),
  /** Client portal on since — null = off. The client can sign in only while set. */
  portalEnabledAt: timestamp("portal_enabled_at", { withTimezone: true }),
  /** The client's Google account id (`sub`) — linked on their first Google sign-in. */
  portalGoogleSub: text("portal_google_sub").unique(),
  /** Reusable access-link secret (like `trainers.email_token`); reset rotates it. */
  portalToken: text("portal_token").unique(),
  /** Last portal visit, stamped at most hourly. */
  portalLastSeenAt: timestamp("portal_last_seen_at", { withTimezone: true }),
  /** The member's own kg/lb and km/mi choice in the portal; null = metric. */
  displayUnits: jsonb("display_units").$type<DisplayUnits>(),
  /** What this client may see and do in the portal (`PortalPermissions`, partial); null = everything on. */
  portalPermissions: jsonb("portal_permissions").$type<PortalPermissions>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Client portal sessions — mirrors `auth_sessions`; `id` is the sha256 of the cookie token. */
export const clientSessions = pgTable(
  "client_sessions",
  {
    id: text("id").primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("client_sessions_client_idx").on(t.clientId)]
);

// ---------------------------------------------------------------------------
// Exercise library
// ---------------------------------------------------------------------------

export const exercises = pgTable("exercises", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** null = global seed library (packages/db/library); non-null = trainer custom. */
  trainerId: uuid("trainer_id").references(() => trainers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  primaryMuscleGroup: text("primary_muscle_group").notNull(),
  secondaryMuscleGroups: jsonb("secondary_muscle_groups")
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  equipment: text("equipment").notNull(),
  /** Ordered movement patterns; the first is the primary. Empty = untagged. */
  movementPatterns: jsonb("movement_patterns")
    .$type<MovementPattern[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  /** Deprecated: the primary pattern, still written so a rollback keeps working. Drop after the next release. */
  legacyMovementPattern: text("movement_pattern").$type<MovementPattern>(),
  functionalMovement: text("functional_movement").$type<FunctionalMovement>(),
  /** Trainer's setup cues — shown in programs and passed to the AI. */
  note: text("note"),
  /** Set = archived (custom) or hidden (seed): out of pickers and AI catalogs; programs and logs keep it. */
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Training goals — what a block is for (see @pt/shared trainingGoals)
// ---------------------------------------------------------------------------

export const trainingGoals = pgTable(
  "training_goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The account (a team's goals belong to its owner's account). */
    trainerId: uuid("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** lower(name): names are unique per trainer in any letter case. */
    nameKey: text("name_key")
      .notNull()
      .generatedAlwaysAs((): SQL => sql`lower(${trainingGoals.name})`),
    /** A `TRAINING_GOAL_PRESETS` key = a locked preset (archive/restore only); null = the trainer's own goal. */
    presetKey: text("preset_key"),
    /** Set = out of the picker; programs that carry it keep it. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("training_goals_trainer_name_unique").on(t.trainerId, t.nameKey)]
);
export type TrainingGoalRow = typeof trainingGoals.$inferSelect;

// ---------------------------------------------------------------------------
// Programs — versioned documents
// ---------------------------------------------------------------------------

export const programs = pgTable("programs", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id")
    .notNull()
    .references(() => trainers.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  description: text("description"),
  status: text("status").$type<ProgramStatus>().notNull().default("draft"),
  version: integer("version").notNull().default(1),
  createdFromProgramId: uuid("created_from_program_id"),
  aiAssisted: boolean("ai_assisted").notNull().default(false),
  /** Whole-program document, validated by shared ProgramWeeksDocument on write. */
  sessions: kindJsonb<ProgramWeek[]>()("sessions").notNull(),
  /** Stamped on first activation. */
  activatedAt: timestamp("activated_at", { withTimezone: true }),
  /** The day Week 1 starts (YYYY-MM-DD); block-week math derives from it. Null = legacy anchor
   *  (the earlier of activation and the first log). */
  startsOn: date("starts_on", { mode: "string" }),
  /** Periodization plan (scheme copy) — structured input to signals + AI context. */
  phasing: jsonb("phasing").$type<Phasing>(),
  /** Standing direction (block-level steer) — every weekly generation follows it. */
  direction: text("direction"),
  /** What this block is for, the trainer's pick; null = no goal. */
  goalId: uuid("goal_id").references(() => trainingGoals.id, { onDelete: "set null" }),
  /** The goal's name, kept with the program; a rename of the trainer's own goal updates it. */
  goalName: text("goal_name"),
  /** The person who last put this program's content live through an approval gate: activating it
   *  or approving an AI draft into it. Hand edits don't stamp it; null on older rows. */
  approvedBy: uuid("approved_by").references(() => trainers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Logging — normalized for history queries (AI context)
// ---------------------------------------------------------------------------

export const sessionLogs = pgTable("session_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  programId: uuid("program_id")
    .notNull()
    .references(() => programs.id, { onDelete: "cascade" }),
  /** Which prescribed session this was; null = freestyle workout. */
  programSessionId: uuid("program_session_id"),
  date: date("date").notNull(),
  /** "exercises" (sets below) or "cardio" (payload in `cardio`). */
  kind: kindText<SessionKind>()("kind").notNull().default("exercises"),
  /** Cardio actuals when kind = "cardio". */
  cardio: jsonb("cardio").$type<CardioLog>(),
  notes: text("notes"),
  perceivedEnergy: integer("perceived_energy"),
  /** Pre-session sleep and soreness, 1–5 each; null on older rows. */
  readiness: jsonb("readiness").$type<Readiness>(),
  /** Per-exercise pain / technique / skipped flags; null on older rows. */
  flags: jsonb("flags").$type<SessionFlag[]>(),
  /** Movement-prep items ticked: program-exercise ids of the session's prep slots (a checklist, no sets). */
  prepDone: jsonb("prep_done").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  /** Who entered it: the trainer, or the client in the portal (check constraint). */
  loggedBy: text("logged_by").$type<LoggedBy>().notNull().default("trainer"),
  /** Minutes from the first entry to Save, when the client logged it live in the portal; null otherwise. */
  durationMin: integer("duration_min"),
  /** The prescribed session this log fulfils, copied when the log was written; null on older and freestyle logs. */
  prescription: kindJsonb<LogPrescription>()("prescription"),
  /** Coach review stamp; null = not reviewed. */
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewedBy: uuid("reviewed_by").references(() => trainers.id, { onDelete: "set null" }),
  /** The person who saved it (a team member, or the owner); null on older rows and on logs the client saved in the portal. */
  enteredBy: uuid("entered_by").references(() => trainers.id, { onDelete: "set null" }),
  /** The coach's note on this log, shown to the member in the portal. */
  trainerFeedback: text("trainer_feedback"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Cardio module (docs/cardio-plan.md)
// ---------------------------------------------------------------------------

/** Versioned HR zones per member: a change adds a version; logs resolve by date (profileOn). */
export const clientHrProfiles = pgTable(
  "client_hr_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    /** 1, 2, 3… per client; unique per client in code. */
    version: integer("version").notNull(),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    method: text("method").$type<HrZoneMethod>().notNull(),
    restingHr: integer("resting_hr"),
    maxHr: integer("max_hr"),
    maxHrTestedOn: date("max_hr_tested_on", { mode: "string" }),
    lthr: integer("lthr"),
    /** Five bpm bands, computed by the server (or the trainer's custom table). */
    zones: jsonb("zones").$type<HrZones>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("client_hr_profiles_client_effective_idx").on(t.clientId, t.effectiveFrom)]
);
export type ClientHrProfileRow = typeof clientHrProfiles.$inferSelect;

/** VO2max field tests; `result` is computed by the server from `inputs` with the shared formula. */
export const assessments = pgTable(
  "assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    protocol: text("protocol").$type<Vo2Protocol>().notNull(),
    formulaVersion: text("formula_version").notNull(),
    testedOn: date("tested_on", { mode: "string" }).notNull(),
    inputs: jsonb("inputs").$type<Record<string, number>>().notNull(),
    result: real("result").notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("assessments_client_tested_idx").on(t.clientId, t.testedOn)]
);
export type AssessmentRow = typeof assessments.$inferSelect;

/** A trainer's saved cardio templates (the built-in ones live in code). */
export const cardioTemplates = pgTable(
  "cardio_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trainerId: uuid("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prescription: jsonb("prescription").$type<CardioTemplatePrescription>().notNull(),
    /** The preset key or template id it was saved from. */
    basedOn: text("based_on"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cardio_templates_trainer_idx").on(t.trainerId)]
);
export type CardioTemplateRow = typeof cardioTemplates.$inferSelect;

/** Cardio modalities, managed like session types: presets (archive/restore) plus the trainer's own. */
export const cardioModalities = pgTable(
  "cardio_modalities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trainerId: uuid("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    metric: text("metric").$type<CardioMetric>().notNull(),
    /** A MODALITY_PRESETS key = a locked preset; null = the trainer's own. */
    presetKey: text("preset_key"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cardio_modalities_trainer_name_idx").on(t.trainerId, sql`lower(${t.name})`)]
);
export type CardioModalityRow = typeof cardioModalities.$inferSelect;

export const setLogs = pgTable("set_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionLogId: uuid("session_log_id")
    .notNull()
    .references(() => sessionLogs.id, { onDelete: "cascade" }),
  /** Mirrors program_exercises.id inside the program jsonb; null = ad-hoc. */
  programExerciseId: uuid("program_exercise_id"),
  exerciseId: uuid("exercise_id")
    .notNull()
    .references(() => exercises.id, { onDelete: "restrict" }),
  setNumber: integer("set_number").notNull(),
  type: text("type").$type<SetType>().notNull().default("working"),
  weightKg: numeric("weight_kg", { precision: 6, scale: 2 }),
  reps: integer("reps").notNull(),
  rpe: numeric("rpe", { precision: 3, scale: 1 }),
  /** Saved untouched from the prescription (portal one-tap save): not evidence for RPE or stall rules. */
  asPlanned: boolean("as_planned").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// AI generation audit trail
// ---------------------------------------------------------------------------

/**
 * jsonb AI program draft. Old one-week drafts (`sessions`) read back as
 * `weeks[]` (upgradeDraft), so every reader sees the current shape; the
 * column itself is unchanged.
 */
const draftJsonb = customType<{ data: AiProgramDraft; driverData: unknown }>({
  dataType: () => "jsonb",
  toDriver: (v) => JSON.stringify(v),
  fromDriver: (v) => upgradeDraft(typeof v === "string" ? JSON.parse(v) : v) as AiProgramDraft,
});

export const aiGenerations = pgTable("ai_generations", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id")
    .notNull()
    .references(() => trainers.id, { onDelete: "cascade" }),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  basedOnProgramId: uuid("based_on_program_id").references(() => programs.id, {
    onDelete: "set null",
  }),
  /** Fill and week drafts: the program's version when it was drafted (revisions inherit it) — apply refuses a changed program. */
  basedOnProgramVersion: integer("based_on_program_version"),
  kind: text("kind").$type<GenerationKind>().notNull().default("block"),
  targetWeek: integer("target_week"),
  direction: text("direction"),
  /** Block drafts: the goal the approved program takes. Week and fill drafts leave it null (the program has it). */
  goalId: uuid("goal_id").references(() => trainingGoals.id, { onDelete: "set null" }),
  providerId: text("provider_id").notNull(),
  model: text("model").notNull(),
  effort: text("effort"),
  status: text("status").$type<GenerationStatus>().notNull().default("pending"),
  draft: draftJsonb("draft"),
  error: text("error"),
  parentGenerationId: uuid("parent_generation_id").references((): AnyPgColumn => aiGenerations.id, {
    onDelete: "set null",
  }),
  revisionMessage: text("revision_message"),
  /** True when the trainer edited this version by hand (no AI call), e.g. the block plan. */
  manualEdit: boolean("manual_edit").notNull().default(false),
  /** True once the trainer has hand-edited the exercise order: it is kept as stored (no role sort) on screen and through approve. Children inherit it. */
  trainerOrder: boolean("trainer_order").notNull().default(false),
  /** Proposal builds: the AI's changes outside the proposal, reverted before storing (null = not a scoped build). */
  discardedChanges: jsonb("discarded_changes").$type<SlotChange[]>(),
  instructions: text("instructions"),
  rejectReason: text("reject_reason"),
  approvedProgramId: uuid("approved_program_id").references((): AnyPgColumn => programs.id, {
    onDelete: "set null",
  }),
  /** Example programs whose text was injected into this generation's prompt. */
  exampleProgramIds: jsonb("example_program_ids")
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Trainer = typeof trainers.$inferSelect;
export type ClientRow = typeof clients.$inferSelect;
export type ExerciseRow = typeof exercises.$inferSelect;
export type ProgramRow = typeof programs.$inferSelect;
export type SessionLogRow = typeof sessionLogs.$inferSelect;
export type SetLogRow = typeof setLogs.$inferSelect;
export type AiGenerationRow = typeof aiGenerations.$inferSelect;

// ---------------------------------------------------------------------------
// Paste import (docs/paste-import-plan.md) — stored so a long read survives a
// dropped connection and can be cancelled; settle only moves a pending row.
// ---------------------------------------------------------------------------

export const aiImports = pgTable(
  "ai_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trainerId: uuid("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    /** The paste as sent (≤ 20,000 characters). */
    text: text("text").notNull(),
    providerId: text("provider_id").notNull(),
    model: text("model").notNull(),
    effort: text("effort"),
    status: text("status").$type<ImportStatus>().notNull().default("pending"),
    chunksTotal: integer("chunks_total").notNull().default(0),
    chunksDone: integer("chunks_done").notNull().default(0),
    /** Null until done. */
    result: kindJsonb<ImportResult>()("result"),
    error: text("error"),
    /** History import (v2): the archived programs saved from this import's logged numbers; null = not saved. */
    historyProgramIds: uuid("history_program_ids").array(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_imports_client_idx").on(t.clientId, t.createdAt)]
);
export type AiImportRow = typeof aiImports.$inferSelect;

/** A name as a trainer writes it → one exercise. trainer_id null = global (seeded, admin-only). */
export const exerciseAliases = pgTable(
  "exercise_aliases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trainerId: uuid("trainer_id").references(() => trainers.id, { onDelete: "cascade" }),
    /** normalizeAlias(): lowercase, trimmed, punctuation removed, single spaces. */
    alias: text("alias").notNull(),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    source: text("source").$type<AliasSource>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("exercise_aliases_trainer_alias_key").on(t.trainerId, t.alias).nullsNotDistinct()]
);
export type ExerciseAliasRow = typeof exerciseAliases.$inferSelect;

/**
 * Role labels (docs/role-labels-plan.md). A row with builtin_key overrides a
 * built-in's chip/description/rank for that trainer (key and name stay
 * fixed); a row without one is the trainer's own label, stored on program
 * exercises as `label:<id>`. trainer_id null = global (none yet).
 */
export const roleLabels = pgTable(
  "role_labels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trainerId: uuid("trainer_id").references(() => trainers.id, { onDelete: "cascade" }),
    builtinKey: text("builtin_key").$type<BuiltinRole>(),
    name: text("name").notNull(),
    /** Chip text; null = the name. */
    chip: text("chip"),
    /** Required for the trainer's own labels (the app checks); null on an override = the built-in's. */
    description: text("description"),
    /** Sort position; built-in defaults are 100, 200, … */
    rank: doublePrecision("rank").notNull(),
    /** Set = out of the picker and AI list; programs still render it. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("role_labels_trainer_name_idx").on(t.trainerId, sql`lower(${t.name})`),
    uniqueIndex("role_labels_trainer_builtin_idx").on(t.trainerId, t.builtinKey).where(sql`${t.builtinKey} is not null`),
  ]
);
export type RoleLabelRow = typeof roleLabels.$inferSelect;

/**
 * Glossary (vocabulary, paste import v1.1): shorthand, techniques and
 * equipment words, printed into the import prompt; abbreviation-kind terms
 * also expand names for matching. trainer_id null = global (seeded); a
 * personal term with the same lower(term) overrides it.
 */
export const glossaryTerms = pgTable(
  "glossary_terms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trainerId: uuid("trainer_id").references(() => trainers.id, { onDelete: "cascade" }),
    /** As written ("CARs"); unique and matched case-insensitively. */
    term: text("term").notNull(),
    /** ≤ 200 chars (check constraint). */
    meaning: text("meaning").notNull(),
    kind: text("kind").$type<GlossaryKind>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("glossary_terms_trainer_term_idx").on(t.trainerId, sql`lower(${t.term})`)]
);
export type GlossaryTermRow = typeof glossaryTerms.$inferSelect;

export const chatMessages = pgTable("chat_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id")
    .notNull()
    .references(() => trainers.id, { onDelete: "cascade" }),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  /** "trainer" = the human; "assistant" = the AI. */
  role: text("role").$type<"trainer" | "assistant">().notNull(),
  /** chat = plain Q&A · revision = trainer's revise send · draft = draft-ready notice · error = failed call · proposal = AI-proposed change list awaiting Build · edit = trainer's hand edit of a draft (no AI call). */
  kind: text("kind").$type<"chat" | "revision" | "draft" | "error" | "proposal" | "edit">().notNull().default("chat"),
  content: text("content").notNull(),
  /** Generation this message concerns (revision sends and their draft/error replies). */
  generationId: uuid("generation_id").references((): AnyPgColumn => aiGenerations.id, {
    onDelete: "set null",
  }),
  /** Proposal turn payload (kind "proposal"); null for every other kind. */
  proposal: kindJsonb<StoredChatProposal>()("proposal"),
  /** Set by "Clear chat": hidden from the thread, kept for the LLM dataset. */
  hiddenAt: timestamp("hidden_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type ChatMessageRow = typeof chatMessages.$inferSelect;

// ---------------------------------------------------------------------------
// Trainer library — instruction templates + periodization schemes
// ---------------------------------------------------------------------------

/** Standing rules for AI generations (RPE caps, block conventions, equipment). */
export const promptTemplates = pgTable("prompt_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id")
    .notNull()
    .references(() => trainers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Trainer-owned week-by-week progression schemes. Programs keep their own
 *  phasing copy, so deleting a scheme never rewrites history. */
export const periodizationSchemes = pgTable("periodization_schemes", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id")
    .notNull()
    .references(() => trainers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  weeks: jsonb("weeks").$type<WeekPlan[]>().notNull(),
  description: text("description"),
  /** The preset key or scheme id this one was duplicated from. */
  basedOn: text("based_on"),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Gold-standard programs the AI uses as few-shot examples (trainer-curated). */
export const programExamples = pgTable("program_examples", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id")
    .notNull()
    .references(() => trainers.id, { onDelete: "cascade" }),
  programId: uuid("program_id")
    .notNull()
    .references(() => programs.id, { onDelete: "cascade" })
    .unique(),
  goal: text("goal").notNull(),
  level: text("level").$type<ExampleLevel>().notNull(),
  daysPerWeek: integer("days_per_week").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type ProgramExampleRow = typeof programExamples.$inferSelect;

// ---------------------------------------------------------------------------
// Notifications — signals are derived state; only snoozes + outbox persist
// -----------------------------------------------------------------------------

export const signalSnoozes = pgTable(
  "signal_snoozes",
  {
    signalId: text("signal_id").notNull(),
    trainerId: uuid("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    snoozedUntil: timestamp("snoozed_until", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.signalId, t.trainerId] })]
);

/** Write-path dedupe queue; consumed by the (L5) email dispatcher. */
export const signalOutbox = pgTable("signal_outbox", {
  signalId: text("signal_id").primaryKey(),
  kind: text("kind").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  status: text("status").notNull().default("pending"), // pending | sent | failed
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const kineticChains = pgTable("kinetic_chains", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id").notNull().references(() => trainers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  muscleGroups: jsonb("muscle_groups").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("kinetic_chains_trainer_name_key").on(t.trainerId, t.name)]);

/** Distilled standing preferences — the trainer's learned style, injected into every prompt. */
export const trainerPreferences = pgTable("trainer_preferences", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id")
    .notNull()
    .references(() => trainers.id, { onDelete: "cascade" }),
  /** null = trainer-wide style document. */
  clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
  document: text("document").notNull(),
  providerId: text("provider_id").notNull(),
  model: text("model").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type TrainerPreferenceRow = typeof trainerPreferences.$inferSelect;

export type PromptTemplateRow = typeof promptTemplates.$inferSelect;
export type PeriodizationSchemeRow = typeof periodizationSchemes.$inferSelect;
export type SignalSnoozeRow = typeof signalSnoozes.$inferSelect;
export type SignalOutboxRow = typeof signalOutbox.$inferSelect;
export type KineticChainRow = typeof kineticChains.$inferSelect;

// ---------------------------------------------------------------------------
// Client-facing weekly messages — AI-drafted, trainer-approved, copy-to-LINE
// ---------------------------------------------------------------------------

export const clientMessages = pgTable("client_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id")
    .notNull()
    .references(() => trainers.id, { onDelete: "cascade" }),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  programId: uuid("program_id").references(() => programs.id, { onDelete: "set null" }),
  week: integer("week").notNull(),
  providerId: text("provider_id").notNull(),
  model: text("model").notNull(),
  status: text("status").$type<GenerationStatus>().notNull().default("pending"),
  draft: jsonb("draft").$type<AiClientMessageDraft>(),
  /** Deterministic stats snapshot the prompt was built from. */
  stats: jsonb("stats").$type<WeekSummaryStats>(),
  /** Final trainer-approved text (set on approve). */
  finalText: text("final_text"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type ClientMessageRow = typeof clientMessages.$inferSelect;

// ---------------------------------------------------------------------------
// Feedback mode — trainer comments pinned to a UI element (see @pt/shared feedback)
// ---------------------------------------------------------------------------

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const feedbackItems = pgTable("feedback_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Human handle FB-<number>. */
  number: serial("number").notNull(),
  /** Who filed it; null for items filed before authorship was recorded. */
  trainerId: uuid("trainer_id").references(() => trainers.id, { onDelete: "set null" }),
  status: text("status").$type<FeedbackStatus>().notNull().default("new"),
  /** bug / behaviour / idea / question, picked when filing; null on tickets filed before kinds. */
  kind: text("kind").$type<FeedbackKind>(),
  /** Trainer's words, verbatim. */
  comment: text("comment").notNull(),
  /** Owner's triage decision; outranks the comment for the coding agent. */
  triageNote: text("triage_note"),
  route: text("route").notNull(),
  /** `file:line:column` of the clicked element. */
  source: text("source"),
  context: jsonb("context").$type<FeedbackContext>().notNull(),
  /** App version that was live when the item was marked done. */
  shippedIn: text("shipped_in"),
  /** Last edit of the comment or the ticket's images (reporter or admin); null = never edited. No history is kept. */
  editedAt: timestamp("edited_at", { withTimezone: true }),
  editedBy: uuid("edited_by").references(() => trainers.id, { onDelete: "set null" }),
  /** The open ticket this one repeats; closing that one closes this one too. Never a chain. */
  duplicateOf: uuid("duplicate_of").references((): AnyPgColumn => feedbackItems.id, { onDelete: "set null" }),
  /** The fix agent's pull request (a GitHub URL) and when it was opened; admin-only. A closed-unmerged PR may be replaced. */
  fixPr: text("fix_pr"),
  fixPrAt: timestamp("fix_pr_at", { withTimezone: true }),
  /** The team account the ticket was filed from; null = the reporter's own account. Stamped by the server. */
  workspaceTrainerId: uuid("workspace_trainer_id").references(() => trainers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("feedback_items_trainer_idx").on(t.trainerId),
  index("feedback_items_duplicate_of_idx").on(t.duplicateOf),
]);
export type FeedbackItemRow = typeof feedbackItems.$inferSelect;

/** A feedback item's thread: replies, plus one entry per status change. */
export const feedbackComments = pgTable("feedback_comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemId: uuid("item_id").notNull().references(() => feedbackItems.id, { onDelete: "cascade" }),
  trainerId: uuid("trainer_id").references(() => trainers.id, { onDelete: "set null" }),
  kind: text("kind").$type<"reply" | "status">().notNull(),
  /** Reply text; null for status entries. */
  body: text("body"),
  /** Status moved to; null for replies. */
  status: text("status").$type<FeedbackStatus>(),
  /** human; ai (the auto-reply agent) or system (a release closing the ticket) — trainer_id is null for both. */
  authorKind: text("author_kind").$type<FeedbackAuthorKind>().notNull().default("human"),
  /** public; draft = unsent AI reply; private = AI triage note. Only the admin sees non-public rows. */
  visibility: text("visibility").$type<FeedbackVisibility>().notNull().default("public"),
  /** AI rows: verdict, confidence, citations and the ticket basis answered. */
  aiMeta: jsonb("ai_meta").$type<FeedbackAiMeta>(),
  /** Release rows (author_kind 'system'): the commit that closed the ticket and the version it went live in. */
  ship: jsonb("ship").$type<FeedbackShip>(),
  /** AI rows: the logged agent run that wrote it (llm_calls, purpose `feedback_answer`). */
  llmCallId: uuid("llm_call_id").references((): AnyPgColumn => llmCalls.id, { onDelete: "set null" }),
  /** A status change (or its Won't-fix reason) the admin made without telling the reporter: no email, no unread badge. */
  silent: boolean("silent").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("feedback_comments_item_idx").on(t.itemId, t.createdAt)]);
export type FeedbackCommentRow = typeof feedbackComments.$inferSelect;

/**
 * Images on a ticket (`comment_id` null) or on one reply: the captured element
 * and page screenshots, plus images the trainer uploaded. Limits (count, size,
 * type) live in @pt/shared feedback.
 */
export const feedbackAttachments = pgTable("feedback_attachments", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemId: uuid("item_id").notNull().references(() => feedbackItems.id, { onDelete: "cascade" }),
  /** The reply it belongs to; null = on the ticket itself. */
  commentId: uuid("comment_id").references(() => feedbackComments.id, { onDelete: "cascade" }),
  kind: text("kind").$type<FeedbackAttachmentKind>().notNull(),
  mime: text("mime").notNull(),
  /** The image itself. */
  bytes: bytea("bytes").notNull(),
  /** Pixel size; null when it could not be read (some screenshots copied by 0046). */
  width: integer("width"),
  height: integer("height"),
  /** Order within its ticket or reply, from 0. */
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("feedback_attachments_item_idx").on(t.itemId, t.commentId, t.position)]);
export type FeedbackAttachmentRow = typeof feedbackAttachments.$inferSelect;

/** When each trainer last looked at each item — drives the unread count. */
export const feedbackReads = pgTable("feedback_reads", {
  trainerId: uuid("trainer_id").notNull().references(() => trainers.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").notNull().references(() => feedbackItems.id, { onDelete: "cascade" }),
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.trainerId, t.itemId] })]);

/** Tickets a trainer muted: no emails about them, whatever their prefs. */
export const feedbackMutes = pgTable("feedback_mutes", {
  trainerId: uuid("trainer_id").notNull().references(() => trainers.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").notNull().references(() => feedbackItems.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.trainerId, t.itemId] })]);

/**
 * One row per notification email the app tried to send. Deliberately thin:
 * no address and no body — the recipient is a trainer id (address is joined
 * and masked on read), the label names the event, not its content.
 */
export const emailLog = pgTable("email_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id").references(() => trainers.id, { onDelete: "set null" }),
  /** e.g. `feedback.reply` */
  kind: text("kind").notNull(),
  /** Content-free description, e.g. `FB-12 · Accepted`. */
  label: text("label").notNull(),
  feedbackItemId: uuid("feedback_item_id").references(() => feedbackItems.id, { onDelete: "set null" }),
  /** null = delivered to the provider; otherwise why it wasn't. */
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("email_log_created_at_idx").on(t.createdAt)]);

// ---------------------------------------------------------------------------
// App settings — platform-wide, admin-owned values keyed by name (e.g. `login_theme`)
// ---------------------------------------------------------------------------

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** Who saved it last; null once that account is removed. */
  updatedBy: uuid("updated_by").references(() => trainers.id, { onDelete: "set null" }),
});

// ---------------------------------------------------------------------------
// Session types — trainer-owned labels over the fixed formats (see @pt/shared sessionTypes)
// ---------------------------------------------------------------------------

export const sessionTypes = pgTable(
  "session_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trainerId: uuid("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** "exercises" (exercises + sets), "cardio" (cardio prescription) or, for Metabolic presets, "any" (the session decides). */
    format: kindText<SessionTypeFormat>()("format").notNull(),
    /** A `SESSION_TYPE_PRESETS` key = a locked preset (archive/restore only); null = the trainer's own type.
     *  One row per preset per trainer rides on the name index (preset names are locked). */
    presetKey: text("preset_key"),
    /** Set = out of the picker and AI list; programs keep the captured name. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("session_types_trainer_name_idx").on(t.trainerId, sql`lower(${t.name})`)]
);
export type SessionTypeRow = typeof sessionTypes.$inferSelect;

// ---------------------------------------------------------------------------
// LLM interaction log (docs/llm-logging-plan.md) — append-only
// ---------------------------------------------------------------------------

/** Content-addressed prompt text: each message is stored once, calls reference the hash. */
export const llmBlobs = pgTable("llm_blobs", {
  sha256: text("sha256").primaryKey(),
  content: text("content").notNull(),
  bytes: integer("bytes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export interface LlmRequestRef {
  role: "system" | "user" | "assistant";
  sha: string;
}

/** One row per provider HTTP attempt (mock included, flagged). */
export const llmCalls = pgTable(
  "llm_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Groups the attempts (and calls) of one user action. */
    turnId: uuid("turn_id").notNull(),
    purpose: text("purpose").$type<LlmPurpose>().notNull(),
    trainerId: uuid("trainer_id").references(() => trainers.id, { onDelete: "set null" }),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    generationId: uuid("generation_id").references(() => aiGenerations.id, { onDelete: "set null" }),
    chatMessageId: uuid("chat_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    clientMessageId: uuid("client_message_id").references(() => clientMessages.id, { onDelete: "set null" }),
    providerId: text("provider_id").notNull(),
    model: text("model").notNull(),
    effort: text("effort"),
    temperature: real("temperature"),
    maxTokens: integer("max_tokens"),
    jsonMode: boolean("json_mode").notNull(),
    /** `<builder>:<hash of the prompt module source>` — evals by prompt version. */
    promptVersion: text("prompt_version").notNull(),
    /** API build that made the call ("0.1.3+42a93f5"). */
    appBuild: text("app_build"),
    attempt: integer("attempt").notNull().default(1),
    /** The exact messages, in order, as blob references. */
    requestBlobIds: jsonb("request_blob_ids").$type<LlmRequestRef[]>().notNull(),
    /** Structured inputs, so a new prompt builder can re-render this case. */
    context: jsonb("context").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    responseRaw: text("response_raw"),
    reasoning: text("reasoning"),
    parsed: kindJsonb<unknown>()("parsed"),
    status: text("status").$type<LlmCallStatus>().notNull(),
    error: text("error"),
    httpStatus: integer("http_status"),
    finishReason: text("finish_reason"),
    tokensIn: integer("tokens_in"),
    tokensOut: integer("tokens_out"),
    tokensReasoning: integer("tokens_reasoning"),
    tokensCached: integer("tokens_cached"),
    latencyMs: integer("latency_ms"),
    isMock: boolean("is_mock").notNull().default(false),
    /** Set when retention pruned response_raw/reasoning. */
    prunedAt: timestamp("pruned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("llm_calls_trainer_idx").on(t.trainerId, t.createdAt),
    index("llm_calls_purpose_idx").on(t.purpose, t.status),
    index("llm_calls_generation_idx").on(t.generationId),
    index("llm_calls_turn_idx").on(t.turnId),
    index("llm_calls_chat_message_idx").on(t.chatMessageId),
    index("llm_calls_client_message_idx").on(t.clientMessageId),
  ]
);
export type LlmCallRow = typeof llmCalls.$inferSelect;

/** Every verdict on an LLM output, explicit (thumbs) or implicit (approve, reject, …). Insert-only. */
export const llmFeedback = pgTable(
  "llm_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trainerId: uuid("trainer_id").references(() => trainers.id, { onDelete: "set null" }),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    callId: uuid("call_id").references(() => llmCalls.id, { onDelete: "set null" }),
    subjectKind: text("subject_kind").$type<LlmSubjectKind>().notNull(),
    /** No FK: the subject row may be deleted; the verdict stays. */
    subjectId: uuid("subject_id").notNull(),
    signal: text("signal").$type<LlmSignal>().notNull(),
    score: smallint("score"),
    reasonTags: text("reason_tags").array().notNull().default(sql`'{}'::text[]`),
    comment: text("comment"),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    /** Detailed notes (§10): the exact part judged. */
    anchor: jsonb("anchor").$type<NoteAnchor>(),
    /** What the trainer would do instead. */
    correction: text("correction"),
    scope: text("scope").$type<NoteScope>(),
    /** The rule this note is about: the one it says was broken, or (set once at confirm) the one it produced. */
    ruleId: uuid("rule_id").references((): AnyPgColumn => coachingRules.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("llm_feedback_subject_idx").on(t.subjectKind, t.subjectId),
    index("llm_feedback_call_idx").on(t.callId),
  ]
);
export type LlmFeedbackRow = typeof llmFeedback.$inferSelect;

/**
 * Standing rules learned from notes (or written by hand). Only `active` rules
 * reach a prompt, and only after the trainer confirms. client_id null = all
 * clients; client-scoped rules go with their client.
 */
export const coachingRules = pgTable(
  "coaching_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trainerId: uuid("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    category: text("category").$type<CoachingRuleCategory>().notNull().default("style"),
    status: text("status").$type<CoachingRuleStatus>().notNull().default("proposed"),
    source: text("source").$type<CoachingRuleSource>().notNull(),
    sourceFeedbackIds: jsonb("source_feedback_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    appliedCount: integer("applied_count").notNull().default(0),
    violatedCount: integer("violated_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("coaching_rules_trainer_idx").on(t.trainerId, t.status)]
);
export type CoachingRuleRow = typeof coachingRules.$inferSelect;

/** Dataset views (migration 0027) — read-only. */
export const llmExamples = pgView("llm_examples", {
  callId: uuid("call_id").notNull(),
  turnId: uuid("turn_id").notNull(),
  purpose: text("purpose").$type<LlmPurpose>().notNull(),
  trainerId: uuid("trainer_id"),
  clientId: uuid("client_id"),
  generationId: uuid("generation_id"),
  chatMessageId: uuid("chat_message_id"),
  clientMessageId: uuid("client_message_id"),
  providerId: text("provider_id").notNull(),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  isMock: boolean("is_mock").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  label: text("label").$type<"gold" | "silver" | "negative" | "unlabeled">().notNull(),
  signals: text("signals").array().notNull(),
  reasonTags: text("reason_tags").array().notNull(),
  comments: text("comments").array().notNull(),
  editPayload: jsonb("edit_payload").$type<Record<string, unknown>>(),
}).existing();

export const llmPairs = pgView("llm_pairs", {
  kind: text("kind").$type<"revision" | "sibling">().notNull(),
  trainerId: uuid("trainer_id"),
  clientId: uuid("client_id"),
  preferredGenerationId: uuid("preferred_generation_id").notNull(),
  preferredCallId: uuid("preferred_call_id").notNull(),
  nonPreferredGenerationId: uuid("non_preferred_generation_id").notNull(),
  nonPreferredCallId: uuid("non_preferred_call_id").notNull(),
  critique: text("critique"),
  isMock: boolean("is_mock").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}).existing();

// ---------------------------------------------------------------------------
// Request log — failed and slow API requests, so a feedback ticket's request id
// leads to what the server saw. Thin and short-lived: no bodies, 14 days.
// ---------------------------------------------------------------------------

export const requestLogs = pgTable(
  "request_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The `x-request-id` the response carried (and the browser recorded). */
    requestId: text("request_id").notNull(),
    method: text("method").notNull(),
    /** The matched route pattern (`/v1/feedback/:id`), never the URL with ids or query. */
    route: text("route").notNull(),
    status: integer("status").notNull(),
    durationMs: integer("duration_ms").notNull(),
    /** Who called, when a session was resolved. */
    trainerId: uuid("trainer_id").references(() => trainers.id, { onDelete: "set null" }),
    /** Who was really signed in, when they were viewing as `trainer_id` (admin impersonation). */
    actorId: uuid("actor_id").references(() => trainers.id, { onDelete: "set null" }),
    /** What went wrong, redacted and capped at 500 characters; null for a slow success. */
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("request_logs_request_id_idx").on(t.requestId), index("request_logs_created_at_idx").on(t.createdAt)]
);
export type RequestLogRow = typeof requestLogs.$inferSelect;

// ---------------------------------------------------------------------------
// View as trainer — the admin's audited views of a trainer's account
// ---------------------------------------------------------------------------

export const IMPERSONATION_END_REASONS = ["stop", "expired", "flag_off", "disabled"] as const;
export type ImpersonationEndReason = (typeof IMPERSONATION_END_REASONS)[number];

/** One view: who looked at whose account, from which ticket, and how it ended. */
export const impersonations = pgTable(
  "impersonations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    adminId: uuid("admin_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    trainerId: uuid("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    ticketId: uuid("ticket_id").references(() => feedbackItems.id, { onDelete: "set null" }),
    reason: text("reason"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    endedBy: text("ended_by").$type<ImpersonationEndReason>(),
  },
  (t) => [index("impersonations_trainer_id_idx").on(t.trainerId, t.startedAt)]
);
export type ImpersonationRow = typeof impersonations.$inferSelect;

/** A write made during a view with edits allowed. Never the body — just what and when. */
export const impersonationWrites = pgTable(
  "impersonation_writes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    impersonationId: uuid("impersonation_id")
      .notNull()
      .references(() => impersonations.id, { onDelete: "cascade" }),
    method: text("method").notNull(),
    /** The matched route pattern (`/v1/clients/:id`), never the URL. */
    route: text("route").notNull(),
    status: integer("status").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("impersonation_writes_impersonation_id_idx").on(t.impersonationId)]
);
export type ImpersonationWriteRow = typeof impersonationWrites.$inferSelect;

// ---------------------------------------------------------------------------
// Trainer features — the platform admin's per-trainer overrides (see @pt/shared features).
// No row = the trainer inherits the global value.
// ---------------------------------------------------------------------------

export const trainerFeatures = pgTable(
  "trainer_features",
  {
    trainerId: uuid("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    /** A `TRAINER_FEATURES` name. */
    feature: text("feature").notNull(),
    /** One of that feature's `FEATURE_VALUES`; an unknown value reads as inherit. */
    value: text("value").notNull(),
    /** The admin who set it; null once that account is removed. */
    updatedBy: uuid("updated_by").references(() => trainers.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.trainerId, t.feature] })]
);
export type TrainerFeatureRow = typeof trainerFeatures.$inferSelect;

// ---------------------------------------------------------------------------
// Teams — a member works inside the owner's account (docs/teams-plan.md). The
// owner's `trainers` row is the account (`team_name` set); the owner has no row here.
// ---------------------------------------------------------------------------

export const teamMembers = pgTable(
  "team_members",
  {
    /** The owner's account. */
    workspaceTrainerId: uuid("workspace_trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    /** The person. */
    memberTrainerId: uuid("member_trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    /** `coach` or `assistant` (MEMBER_ROLES); an unknown value counts as no membership. */
    role: text("role").notNull().default("coach"),
    /** Who added them (the admin); null once that account is removed. */
    addedBy: uuid("added_by").references(() => trainers.id, { onDelete: "set null" }),
    /** Also the tie-break for a member-only person's first team. */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Set while an owner's invite waits for the person (4c): they accept it, or a new email's first
     * sign-in does. Not a membership until then. null = a member (every admin add).
     */
    invitedAt: timestamp("invited_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceTrainerId, t.memberTrainerId] }),
    index("team_members_member_idx").on(t.memberTrainerId),
  ]
);
export type TeamMemberRow = typeof teamMembers.$inferSelect;

/**
 * Every change to a team, newest read first (Platform → Trainers › a team's history). Written in
 * the same transaction as the change. The member's email and name are copied so the row still
 * reads after the person is deleted (`member_trainer_id` goes null).
 */
export const teamMemberEvents = pgTable(
  "team_member_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The team's account. */
    workspaceTrainerId: uuid("workspace_trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    /** The member the change is about; null for a team-wide change or once they are deleted. */
    memberTrainerId: uuid("member_trainer_id").references(() => trainers.id, { onDelete: "set null" }),
    memberEmail: text("member_email"),
    memberName: text("member_name"),
    /** TEAM_EVENT_ACTIONS (@pt/shared). */
    action: text("action").notNull(),
    /** The old and new value where the action has one (a name, a role). */
    fromValue: text("from_value"),
    toValue: text("to_value"),
    /** Who made the change; null once that account is removed. */
    actorTrainerId: uuid("actor_trainer_id").references(() => trainers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("team_member_events_workspace_idx").on(t.workspaceTrainerId, t.createdAt)]
);
export type TeamMemberEventRow = typeof teamMemberEvents.$inferSelect;
