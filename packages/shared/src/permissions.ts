/**
 * Platform permissions: who may run the platform itself (trainer accounts,
 * feature flags, feedback triage, "view as trainer"), apart from each
 * trainer's own data. A fixed role → capability map, no policy engine.
 *
 * - `trainers.platform_role` stores the role (null = an ordinary trainer).
 * - ADMIN_EMAIL is always `admin`, whatever the column says (break-glass).
 * - During a "view as trainer" the session has no platform capabilities.
 *
 * Later (teams) adds workspace capabilities to the same `can()`; nothing here
 * models them yet.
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

export const isPlatformRole = (v: unknown): v is PlatformRole =>
  typeof v === "string" && (PLATFORM_ROLES as readonly string[]).includes(v);

/** A role's capabilities, in PLATFORM_CAPABILITIES order; none for no (or an unknown) role. */
export const capabilitiesOf = (role: PlatformRole | string | null | undefined): PlatformCapability[] =>
  isPlatformRole(role) ? [...ROLE_CAPABILITIES[role]] : [];

/** Whether a capability list includes `cap`. */
export const can = (capabilities: readonly PlatformCapability[] | null | undefined, cap: PlatformCapability): boolean =>
  capabilities?.includes(cap) ?? false;

/** What each role is for, one line each — the role picker's descriptions. */
export const PLATFORM_ROLE_INFO: Record<PlatformRole, { label: string; description: string }> = {
  admin: { label: "Admin", description: "Everything: trainers, roles, features, settings and feedback" },
  support: { label: "Support", description: "Answers feedback, reads the trainer list, views as a trainer (read-only)" },
};
