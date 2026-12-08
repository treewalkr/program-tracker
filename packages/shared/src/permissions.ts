/**
 * Platform permissions: who may run the platform itself (trainer accounts,
 * feature flags, feedback triage, "view as trainer"), apart from each
 * trainer's own data. A fixed role → capability map, no policy engine.
 *
 * - `trainers.platform_role` stores the role (null = an ordinary trainer).
 * - ADMIN_EMAIL is always `admin`, whatever the column says (break-glass).
 * - During a "view as trainer" the session has no platform capabilities.
 *
 * Teams (below) add team capabilities: what a member may do inside the account
 * they work in. Both families go through the same `can()`; a session's
 * `capabilities` list stays platform-only (it doubles as "has a platform role").
 */

export const PLATFORM_ROLES = ["admin", "support"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const PLATFORM_CAPABILITIES = [
  /** See the trainer accounts list. */
  "trainers.read",
  /** Add, rename, disable, re-enable and remove trainers; read their access logs. */
  "trainers.manage",
  /** Start a read-only "view as trainer". */
  "impersonate.view",
  /** Allow edits during a view. */
  "impersonate.edit",
  /** See every ticket, reply (and send AI drafts), change a ticket's status. */
  "feedback.answer",
  /** Delete, export, edit others' tickets, link duplicates, discard drafts, the AI answers mode. */
  "feedback.manage",
  /** Feature flags. */
  "flags.manage",
  /** Login page, email templates and log, the all-members directory, LLM stats. */
  "platform.settings",
  /** Grant or clear another account's platform role. */
  "roles.manage",
] as const;
export type PlatformCapability = (typeof PLATFORM_CAPABILITIES)[number];

/** The fixed map. `admin` can do everything; `support` answers feedback and looks. */
export const ROLE_CAPABILITIES: Readonly<Record<PlatformRole, readonly PlatformCapability[]>> = {
  admin: PLATFORM_CAPABILITIES,
  support: ["trainers.read", "impersonate.view", "feedback.answer"],
};

export const isPlatformCapability = (v: unknown): v is PlatformCapability =>
  typeof v === "string" && (PLATFORM_CAPABILITIES as readonly string[]).includes(v);

export const isPlatformRole = (v: unknown): v is PlatformRole =>
  typeof v === "string" && (PLATFORM_ROLES as readonly string[]).includes(v);

/** A role's capabilities, in PLATFORM_CAPABILITIES order; none for no (or an unknown) role. */
export const capabilitiesOf = (role: PlatformRole | string | null | undefined): PlatformCapability[] =>
  isPlatformRole(role) ? [...ROLE_CAPABILITIES[role]] : [];

/** Whether a capability list includes `cap`. */
export const can = <C extends Capability>(capabilities: readonly C[] | null | undefined, cap: C): boolean =>
  capabilities?.includes(cap) ?? false;

/** What each role is for, one line each — the role picker's descriptions. */
export const PLATFORM_ROLE_INFO: Record<PlatformRole, { label: string; description: string }> = {
  admin: { label: "Admin", description: "Everything: trainers, roles, features, settings and feedback" },
  support: { label: "Support", description: "Answers feedback, reads the trainer list, views as a trainer (read-only)" },
};

// ---------------------------------------------------------------------------
// Teams: what a person may do inside the account they work in
// ---------------------------------------------------------------------------

/**
 * A person's role in the account a request works in. `owner` = their own account
 * (every solo trainer); `coach` and `assistant` are stored on `team_members.role`.
 * An unknown stored value counts as no membership (fail closed).
 */
export const TEAM_ROLES = ["owner", "coach", "assistant"] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];
/** The roles a membership row may hold (the owner has no row). */
export const MEMBER_ROLES = ["coach", "assistant"] as const satisfies readonly TeamRole[];

/**
 * A team's limits (teams, 4c): invites waiting at once, and people in it — members and invites
 * together, the owner not counted. Each has one refusal, whatever the email.
 */
export const TEAM_MAX_WAITING_INVITES = 10;
export const TEAM_MAX_PEOPLE = 50;
export const TEAM_LIMIT_ERRORS = {
  invites: "too many invites waiting — cancel one first",
  full: "this team is full",
} as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const TEAM_CAPABILITIES = [
  /** Save, replace and delete a session log. */
  "logs.write",
  /** Add, edit and delete an assessment. */
  "assessments.write",
  /** The coach's side of a member: profile, status, deload override, HR zones, portal access, log reviews, snoozing a signal. */
  "clients.write",
  /** Programs and the example library. */
  "programs.write",
  /** Exercises, schemes, session types, modalities, cardio templates, chains, vocabulary. */
  "library.write",
  /** Everything under /v1/ai and /v1/client-messages. */
  "ai.use",
  /** Account settings (the default deload rule) and the team itself (Settings → Team). */
  "workspace.manage",
] as const;
export type TeamCapability = (typeof TEAM_CAPABILITIES)[number];

/** Either family: what `can()` takes. */
export type Capability = PlatformCapability | TeamCapability;

/** The fixed map: owner ⊇ coach ⊇ assistant. Reads need no capability. */
export const TEAM_ROLE_CAPABILITIES: Readonly<Record<TeamRole, readonly TeamCapability[]>> = {
  owner: TEAM_CAPABILITIES,
  coach: ["logs.write", "assessments.write", "clients.write", "programs.write", "library.write", "ai.use"],
  assistant: ["logs.write", "assessments.write"],
};

export const isTeamRole = (v: unknown): v is TeamRole => typeof v === "string" && (TEAM_ROLES as readonly string[]).includes(v);
export const isMemberRole = (v: unknown): v is MemberRole =>
  typeof v === "string" && (MEMBER_ROLES as readonly string[]).includes(v);
export const isTeamCapability = (v: unknown): v is TeamCapability =>
  typeof v === "string" && (TEAM_CAPABILITIES as readonly string[]).includes(v);

/** A team role's capabilities, in TEAM_CAPABILITIES order; none for an unknown role. */
export const teamCapabilitiesOf = (role: TeamRole | string | null | undefined): TeamCapability[] =>
  isTeamRole(role) ? [...TEAM_ROLE_CAPABILITIES[role]] : [];

/** What each member role is for, one line each — the role picker's descriptions. */
export const MEMBER_ROLE_INFO: Record<MemberRole, { label: string; description: string }> = {
  coach: { label: "Coach", description: "Works on every member: programs, logs, AI drafts and libraries" },
  assistant: { label: "Assistant", description: "Reads everything; saves session logs and assessments" },
};

/** What a team's history records (`team_member_events.action`): one row per change, written with the change. */
export const TEAM_EVENT_ACTIONS = [
  "team_created",
  "team_renamed",
  "team_closed",
  /** The owner's access turned off: the team stops applying for every member. */
  "team_paused",
  "team_resumed",
  "member_added",
  "member_removed",
  "role_changed",
  "member_only_set",
  "member_only_cleared",
  /** The owner invited someone by email (4c): not a member until they accept, or a new email signs in. */
  "member_invited",
  /** The person accepted (or, invited by a new email, signed in for the first time): now a member. */
  "invite_accepted",
  "invite_declined",
  /** The invite was taken back before the person accepted it. */
  "invite_cancelled",
  /** A member left the team themself. */
  "member_left",
] as const;
export type TeamEventAction = (typeof TEAM_EVENT_ACTIONS)[number];
