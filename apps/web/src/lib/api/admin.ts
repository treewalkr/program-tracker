import type { ClientExperience, ClientSex, ClientStatus, MemberRole, PlatformRole, ProgramWeek, TeamEventAction, TrainerFeature } from "@pt/shared";
import { client } from "./treaty";
import { apiErrorText } from "./errors";

export interface TrainerAccount {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  /** invited = added, never signed in; active = has signed in; disabled = blocked by the admin. */
  access: "invited" | "active" | "disabled";
  /** The env admin (ADMIN_EMAIL): access, role and views locked. */
  isAdmin: boolean;
  /** admin / support (the env admin is always admin); null = an ordinary trainer. Missing from an older API. */
  platformRole?: PlatformRole | null;
  clientCount: number;
  createdAt: string;
  lastSignInAt: string | null;
  /** When access was turned off; null while it's on. */
  disabledAt: string | null;
  /** This trainer's feature overrides (`feature → value`); empty = every feature inherits. On the list only; missing from an older API. */
  featureOverrides?: Partial<Record<TrainerFeature, string>>;
  /** Non-null = this account is a team, by this name. Missing from an older API. */
  teamName?: string | null;
  /** Works only inside a team: no account of their own. Missing from an older API. */
  memberOnly?: boolean;
  /**
   * The teams this person is in: the owner's account id and the stored role; `invited` = an owner's
   * invite they haven't accepted yet (missing from an API before 4c). Missing from an older API.
   */
  teams?: { workspaceId: string; role: string; invited?: boolean }[];
}

/** One change in a team's history: who changed what, when. The member's name and email outlive the person. */
export interface TeamEvent {
  id: string;
  action: TeamEventAction;
  memberId: string | null;
  memberEmail: string | null;
  memberName: string | null;
  /** Before and after: a role, the team's name, "team only". */
  from: string | null;
  to: string | null;
  /** null = the admin who made it was since deleted. */
  actorName: string | null;
  at: string;
}

/** Add a team member: an existing trainer, or someone new by email and name. */
export type AddMember = ({ trainerId: string } | { email: string; name: string }) & { role: MemberRole; memberOnly?: boolean };

/** One feature for one trainer, as the admin sees it (Platform → Trainers › Features). */
export interface TrainerFeatureState {
  feature: TrainerFeature;
  /** What the trainer gets now. */
  value: string;
  /** Their override; null = inherit the global value. */
  override: string | null;
  /** What every trainer without an override gets. */
  global: string;
  /** The env kill switch forces it off, whatever the override says. */
  killed: boolean;
  /** The values an override may take, off first. */
  values: string[];
  updatedAt: string | null;
}

/** A trainer's features, as read and as saved. */
export interface TrainerFeatures {
  trainer: { id: string; name: string };
  features: TrainerFeatureState[];
}

/** One client in the admin's read-only directory — no contact details or client notes. */
export interface AdminClient {
  id: string;
  name: string;
  status: ClientStatus;
  experience: ClientExperience | null;
  /** YYYY-MM-DD: the trainer's "client since", else the day the client was added. */
  clientSince: string;
  /** YYYY-MM-DD of the latest logged session; null = never logged. */
  lastSessionAt: string | null;
  trainer: { id: string; name: string; access: TrainerAccount["access"] };
  /** The client's active programme; null = none active. */
  programme: AdminProgrammeRef | null;
}

/** An active programme's place in its block: `week` is clamped to `of`; `over` = past the plan. */
export interface AdminProgrammeRef {
  id: string;
  name: string;
  week: number;
  of: number;
  over: boolean;
}

/** One client, read-only: basics and this week of the active programme. Age only — never the birth date. */
export interface AdminClientDetail {
  client: {
    id: string;
    name: string;
    status: ClientStatus;
    experience: ClientExperience | null;
    age: number | null;
    sex: ClientSex | null;
    bodyweightKg: number | null;
    heightCm: number | null;
    sessionsPerWeek: number | null;
    /** ISO weekdays, 1 = Mon … 7 = Sun. */
    trainingDays: number[] | null;
    /** YYYY-MM-DD. */
    clientSince: string;
    /** YYYY-MM-DD; null = never logged. */
    lastSessionAt: string | null;
    trainer: AdminClient["trainer"];
  };
  programme:
    | (AdminProgrammeRef & {
        version: number;
        aiAssisted: boolean;
        /** YYYY-MM-DD of the first activation; null = never stamped. */
        activatedAt: string | null;
        thisWeek: ProgramWeek;
      })
    | null;
}

/** LLM dataset counts (real calls only; mock calls are counted apart). */
export interface LlmDatasetStats {
  byPurpose: { purpose: string; gold: number; silver: number; negative: number; unlabeled: number }[];
  attempts: { status: string; n: number }[];
  mockCalls: number;
  feedback: { explicit: number; implicit: number };
  pairs: number;
  tokens: { in: number; out: number };
}

/** One notification email, rendered from sample data by the live templates. */
export interface EmailPreview {
  id: string;
  group: "New tickets" | "Replies" | "Status changes";
  title: string;
  trigger: string;
  recipients: string;
  from: string;
  email: { to: string; subject: string; text: string; html: string; headers?: Record<string, string> };
}

/** One notification email the app tried to send. Recipient address is masked; no content is kept. */
export interface SentEmail {
  id: string;
  kind: string;
  label: string;
  /** null = handed to the provider; otherwise why not. */
  error: string | null;
  sentAt: string;
  /** null when the account was removed. */
  recipient: { name: string; email: string } | null;
  feedbackNumber: number | null;
}

/** What each flag can be set to: impersonation and teams are on/off, the plan chat a three-way mode. */
export interface FeatureFlagValues {
  impersonation: "off" | "on";
  plan_chat: "off" | "both" | "only";
  /** Missing from an API older than teams. */
  teams: "off" | "on";
}

/**
 * A feature flag's state: `value` is the stored choice, `enabled` = stored as anything but off and
 * not killed; `killed` = an env kill switch (e.g. IMPERSONATION=off) overrides the stored value.
 */
export type FeatureFlag = {
  [N in keyof FeatureFlagValues]: {
    name: N;
    /** Missing from an API older than the plan chat mode (a rollback): `flagValueOf` reads `stored` instead. */
    value?: FeatureFlagValues[N];
    enabled: boolean;
    stored: boolean;
    killed: boolean;
    updatedAt: string | null;
  };
}[keyof FeatureFlagValues];

/** A flag's stored choice; an older API sends only `stored`: on is "both" for the plan chat, "on" for the rest. */
export const flagValueOf = (f: FeatureFlag): FeatureFlagValues[FeatureFlag["name"]] =>
  f.value ?? (!f.stored ? "off" : f.name === "plan_chat" ? "both" : "on");

/** One admin view of a trainer's account. */
export interface AccessLogEntry {
  id: string;
  admin: { id: string; name: string };
  ticket: { id: string; number: number; handle: string } | null;
  reason: string | null;
  startedAt: string;
  /** null while the view is still on. */
  endedAt: string | null;
  endedBy: "stop" | "expired" | "flag_off" | "disabled" | null;
  /** Writes made with Allow edits on: what and when, never the body. */
  writes: { method: string; route: string; status: number; at: string }[];
}

/** A UTC calendar day as `YYYY-MM-DD`, whether Eden revived it into a Date or left it a string. */
const calendarDay = (d: string | Date): string => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);

/** The API's `{ error }` message, or a fallback. */
const message = (error: { status: unknown; value: unknown }) => apiErrorText(error);

/** Platform admin console over Eden — live API only. */
export const adminApi = {
  async trainers(): Promise<TrainerAccount[]> {
    const { data, error } = await client.v1.admin.trainers.get();
    if (error) throw new Error(message(error));
    return data.trainers;
  },
  async addTrainer(body: { name: string; email: string }): Promise<TrainerAccount> {
    const { data, error } = await client.v1.admin.trainers.post(body);
    if (error) throw new Error(message(error));
    return data;
  },
  async updateTrainer(id: string, body: { name?: string; disabled?: boolean; memberOnly?: boolean }): Promise<TrainerAccount> {
    const { data, error } = await client.v1.admin.trainers({ id }).patch(body);
    if (error) throw new Error(message(error));
    return data;
  },
  /** Grant (admin, support) or clear (null) a trainer's platform role. */
  async setRole(id: string, role: PlatformRole | null): Promise<TrainerAccount> {
    const { data, error } = await client.v1.admin.trainers({ id }).role.put({ role });
    if (error) throw new Error(message(error));
    return data;
  },
  async clients(): Promise<AdminClient[]> {
    const { data, error } = await client.v1.admin.clients.get();
    if (error) throw new Error(message(error));
    // Eden revives YYYY-MM-DD strings into Dates; these are calendar days.
    return data.clients.map((c) => ({
      ...c,
      clientSince: calendarDay(c.clientSince),
      lastSessionAt: c.lastSessionAt == null ? null : calendarDay(c.lastSessionAt),
    }));
  },
  /** null = no such client. */
  async client(id: string): Promise<AdminClientDetail | null> {
    const { data, error } = await client.v1.admin.clients({ id }).get();
    if (error) {
      if (error.status === 404) return null;
      throw new Error(message(error));
    }
    const { client: c, programme: p } = data;
    return {
      client: {
        ...c,
        clientSince: calendarDay(c.clientSince),
        lastSessionAt: c.lastSessionAt == null ? null : calendarDay(c.lastSessionAt),
      },
      programme: p && { ...p, activatedAt: p.activatedAt == null ? null : calendarDay(p.activatedAt) },
    };
  },
  async llmStats(): Promise<LlmDatasetStats> {
    const { data, error } = await client.v1.admin["llm-stats"].get();
    if (error) throw new Error(message(error));
    return data;
  },
  async emails(): Promise<EmailPreview[]> {
    const { data, error } = await client.v1.admin.emails.get();
    if (error) throw new Error(message(error));
    return data.emails;
  },
  async sentEmails(): Promise<SentEmail[]> {
    const { data, error } = await client.v1.admin["email-log"].get({ query: {} });
    if (error) throw new Error(message(error));
    return data.sends;
  },
  async removeTrainer(id: string): Promise<void> {
    const { error } = await client.v1.admin.trainers({ id }).delete();
    if (error) throw new Error(message(error));
  },
  async flags(): Promise<FeatureFlag[]> {
    const { data, error } = await client.v1.admin.flags.get();
    if (error) throw new Error(message(error));
    return data.flags;
  },
  /** `legacy`: the API is older than the plan chat mode (its flags had no `value`), so it takes `{ on }`. */
  async setFlag<N extends FeatureFlag["name"]>(name: N, value: FeatureFlagValues[N], legacy = false): Promise<FeatureFlag> {
    const { data, error } = await client.v1.admin.flags({ name }).put(legacy ? { on: value !== "off" } : { value });
    if (error) throw new Error(message(error));
    return data;
  },
  /** One trainer's features: effective value, override (or inherit), global value, env kill. */
  async trainerFeatures(id: string): Promise<TrainerFeatures> {
    const { data, error } = await client.v1.admin.trainers({ id }).features.get();
    if (error) throw new Error(message(error));
    return data;
  },
  /** Set one trainer's override of a feature; null = inherit the global value again. */
  async setTrainerFeature(id: string, feature: TrainerFeature, value: string | null): Promise<TrainerFeatures> {
    const { data, error } = await client.v1.admin.trainers({ id }).features({ feature }).put({ value });
    if (error) throw new Error(message(error));
    return data;
  },
  /** null = no such trainer. */
  async accessLog(id: string): Promise<{ trainer: { id: string; name: string }; views: AccessLogEntry[] } | null> {
    const { data, error } = await client.v1.admin.trainers({ id })["access-log"].get();
    if (error) {
      if (error.status === 404) return null;
      throw new Error(message(error));
    }
    return data;
  },
  /** Make the account a team (its name), rename it, or dissolve it (null). Answers the whole list. */
  async setTeam(id: string, name: string | null): Promise<TrainerAccount[]> {
    const { data, error } = await client.v1.admin.trainers({ id }).team.put({ name });
    if (error) throw new Error(message(error));
    return data.trainers;
  },
  async addMember(teamId: string, body: AddMember): Promise<TrainerAccount[]> {
    const { data, error } = await client.v1.admin.trainers({ id: teamId }).team.members.post(body);
    if (error) throw new Error(message(error));
    return data.trainers;
  },
  async setMemberRole(teamId: string, memberId: string, role: MemberRole): Promise<TrainerAccount[]> {
    const { data, error } = await client.v1.admin.trainers({ id: teamId }).team.members({ memberId }).patch({ role });
    if (error) throw new Error(message(error));
    return data.trainers;
  },
  /** `lockedOut`: a team-only person who now has no team to work in. */
  async removeMember(teamId: string, memberId: string): Promise<{ trainers: TrainerAccount[]; lockedOut: boolean }> {
    const { data, error } = await client.v1.admin.trainers({ id: teamId }).team.members({ memberId }).delete();
    if (error) throw new Error(message(error));
    return data;
  },
  /** A team's history of member changes, newest first (teams, 4b). */
  async teamHistory(teamId: string): Promise<TeamEvent[]> {
    const { data, error } = await client.v1.admin.trainers({ id: teamId }).team.history.get();
    if (error) throw new Error(message(error));
    return data.events;
  },
  /** View the app as a trainer (read-only, 30 min); returns the in-app path to open. */
  async startViewing(body: { trainerId: string; ticketId?: string }): Promise<string> {
    const { data, error } = await client.v1.admin.impersonate.post(body);
    if (error) throw new Error(message(error));
    return data.returnTo;
  },
};
