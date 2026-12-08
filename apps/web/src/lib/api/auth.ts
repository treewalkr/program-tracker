import type { MemberRole, PlatformCapability, PlatformRole, TeamCapability, TeamRole } from "@pt/shared";
import { client } from "./treaty";
import { apiErrorText } from "./errors";
import { splitLang, withLang } from "../portal/lang";
import { featureOn, sessionCan } from "../access";

export interface SessionTrainer {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  /** A full platform admin. Kept for older APIs; read rights through `sessionCan` (lib/access). */
  isAdmin: boolean;
}

/** Why a view as a trainer stopped applying (it stays on the session until Stop clears it). */
export type ViewEnded = "expired" | "flag_off" | "disabled";

/** The admin behind a "view as trainer": who is really looking, at whom, until when. */
export interface Impersonator {
  actor: { id: string; name: string; email: string; avatarUrl: string | null };
  trainer: { id: string; name: string; email: string; avatarUrl: string | null };
  ticket: { id: string; number: number; handle: string } | null;
  /** ISO; the view ends then. */
  until: string;
  /** ISO while Allow edits is on; null = read-only. */
  writesUntil: string | null;
  /** null while the view is live. */
  ended: ViewEnded | null;
  /** The viewer may Allow edits; missing from an older API (where only the admin could view, so yes). */
  canAllowEdits?: boolean;
}

/** The plan chat's mode (Settings › Features): old builder only, both side by side, or plan chat only. */
export type PlanChatMode = "off" | "both" | "only";

/** Feature switches the web reads off the session. */
export interface SessionFlags {
  /** Admin-only: View as trainer. */
  impersonation: boolean;
  /** The /plan chat (Settings › Features), for every trainer while it's on (both or only). */
  planChat: boolean;
  /** Which mode; missing from an older API, where `planChat` alone means both. */
  planChatMode?: PlanChatMode;
  /** Teams of trainers (the switcher, the admin's team tools); missing from an older API = off. */
  teams?: boolean;
}

/** One place a person may work: their own account (role owner) or a team's. */
export interface SessionWorkspace {
  id: string;
  /** The team's name, else the owner's name. */
  name: string;
  /** The person's own account. */
  own: boolean;
  role: TeamRole;
}

/** Why a stored team stopped applying (or why a team-only person has none). */
export type WorkspaceEnded = "removed" | "flag_off" | "disabled";

/**
 * Teams on a session (`/auth/me`): where it works and what the person may do there. Every field is
 * missing from an older API, which means the person's own account with every team capability.
 */
export interface SessionTeams {
  /** null = a team-only person with no team (the dead end page). */
  workspace?: (SessionWorkspace & { capabilities: TeamCapability[] }) | null;
  /** Their own account first (never for a team-only person), then their teams. */
  workspaces?: SessionWorkspace[];
  memberOnly?: boolean;
  workspaceEnded?: WorkspaceEnded | null;
  /** Owners' invites waiting for this person to join or decline (4c). */
  invites?: SessionInvite[];
  /** This session works in a team: one the person owns, or one they work in (Settings → Team shows). */
  inTeam?: boolean;
}

/** An owner's invite waiting for this person: the team, the role offered, who sent it. */
export interface SessionInvite {
  workspaceId: string;
  /** The team's name. */
  name: string;
  role: MemberRole;
  invitedBy: string | null;
  at: string;
}

/**
 * This account's per-trainer features (`/auth/me` › `features`; the platform admin sets them per
 * trainer). Off = hidden, never shown locked. Missing from an older API, where everything is on.
 */
export interface SessionFeatures {
  /** AI generate, fill and revise, Draft chat (and so the plan chat, which drafts with AI). */
  aiDrafts: boolean;
  /** Paste import. */
  imports: boolean;
  /** The client portal: a member's portal card and links. */
  clientPortal: boolean;
}
export type SessionFeature = keyof SessionFeatures;

/**
 * Platform rights on a session (`/auth/me`): the person's role and what this
 * session may do now (none during a live view). Missing from an older API.
 */
export interface SessionAccess {
  platformRole?: PlatformRole | null;
  capabilities?: PlatformCapability[];
}

/** `signedOut` = the API answered 401; `open` = auth is off server-side (AUTH_DISABLED), or the demo. */
export type Session =
  | ({ kind: "signedIn"; trainer: SessionTrainer; impersonator?: Impersonator | null; flags?: SessionFlags; features?: SessionFeatures } & SessionAccess &
      SessionTeams)
  | { kind: "signedOut" }
  | ({ kind: "open"; flags?: SessionFlags; features?: SessionFeatures } & SessionAccess & SessionTeams);

/**
 * Whether the /plan chat is switched on for this session: this account's plan chat (its override,
 * else the flag), and AI drafts, which the plan chat builds with — without them its links and
 * screens fall back to the old builder, where writing by hand and reviewing drafts still work.
 */
export const planChatOn = (session: Session | undefined): boolean =>
  session?.kind !== "signedOut" && session?.flags?.planChat === true && featureOn(session, "aiDrafts") && sessionCan(session, "ai.use");

/** The plan chat's mode for this session: off unless it's on; on without a mode (an older API) is both. */
export const planChatModeOf = (session: Session | undefined): PlanChatMode =>
  !planChatOn(session) ? "off" : session?.kind !== "signedOut" && session?.flags?.planChatMode === "only" ? "only" : "both";

/** Plan chat only: the old program-building screens give way to the plan chat. */
export const planChatOnly = (session: Session | undefined): boolean => planChatModeOf(session) === "only";

/** The error text an Eden error carries (`{ error }` bodies), else a status line. */
function errorText(error: { value: unknown; status?: unknown }): string {
  return apiErrorText(error);
}

/**
 * Trainer session over Eden. Sign-in itself is a full-page navigation to
 * /v1/auth/google (an OAuth redirect), so it has no client call.
 */
export const authApi = {
  async session(): Promise<Session> {
    const { data, error } = await client.v1.auth.me.get();
    if (error) {
      if (error.status === 401) return { kind: "signedOut" };
      throw new Error(`session check failed: ${String(error.status)}`);
    }
    const access = { platformRole: data.platformRole, capabilities: data.capabilities };
    if (!data.trainer) return { kind: "open", flags: data.flags, features: data.features, ...access };
    const teams: SessionTeams = "workspace" in data
      ? {
          workspace: data.workspace,
          workspaces: data.workspaces,
          memberOnly: data.memberOnly,
          workspaceEnded: data.workspaceEnded,
          invites: data.invites?.map((i) => ({ ...i, at: String(i.at) })),
          inTeam: data.inTeam,
        }
      : {};
    return { kind: "signedIn", trainer: data.trainer, impersonator: data.impersonator, flags: data.flags, features: data.features, ...access, ...teams };
  },
  /** Work in a team's account (`null` = your own). The caller reloads: the old page's ids are another account's. */
  async switchWorkspace(workspaceId: string | null): Promise<SessionWorkspace> {
    const { data, error } = await client.v1.auth.workspace.post({ workspaceId });
    if (error) throw new Error(errorText(error));
    return data.workspace;
  },
  /** Accept a team's invite: a member from now on, and this session works there. The caller reloads. */
  async acceptInvite(workspaceId: string): Promise<SessionWorkspace> {
    const { data, error } = await client.v1.auth.invites({ workspaceId }).post();
    if (error) throw new Error(errorText(error));
    return data.workspace;
  },
  async declineInvite(workspaceId: string): Promise<void> {
    const { error } = await client.v1.auth.invites({ workspaceId }).delete();
    if (error) throw new Error(errorText(error));
  },
  /** End a view as a trainer; where to go next (the ticket, else the admin console). */
  async stopViewing(): Promise<string> {
    const { data, error } = await client.v1.auth.impersonate.stop.post();
    if (error) throw new Error(errorText(error));
    return data.returnTo;
  },
  /** Allow edits during a view; `confirm` is the trainer's first name. Returns when edits switch off (ISO). */
  async allowEdits(confirm: string): Promise<string> {
    const { data, error } = await client.v1.auth.impersonate["allow-edits"].post({ confirm });
    if (error) throw new Error(errorText(error));
    return data.writesUntil;
  },
  async lockEdits(): Promise<void> {
    const { error } = await client.v1.auth.impersonate.lock.post();
    if (error) throw new Error(errorText(error));
  },
  async signOut(): Promise<void> {
    await client.v1.auth.logout.post();
  },
  signInHref: (returnTo = "/") => `/v1/auth/google?returnTo=${encodeURIComponent(returnTo)}`,
};

/** Only same-app paths — never `//evil.com` or absolute URLs. */
export const safeReturnTo = (v: string | null | undefined) => (v && v.startsWith("/") && !v.startsWith("//") ? v : "/");

/** A hash worth carrying through sign-in: an in-page anchor like `#FB-042`, nothing else. */
const ANCHOR = /^#[\w-]{1,64}$/;

/**
 * The hash of the page being left. `load`'s URL refuses to show its hash, so
 * on a first load it comes from the address bar — when that is the same page,
 * maybe still without its language prefix (`/feedback#FB-042` → `/en/feedback`).
 */
function anchorOf(from: URL): string {
  let hash = "";
  try {
    hash = from.hash;
  } catch {
    // SvelteKit's load URL throws on .hash
  }
  if (!hash && typeof window !== "undefined") {
    const here = window.location;
    const same = splitLang(here.pathname).path + here.search === splitLang(from.pathname).path + from.search;
    if (same) hash = here.hash;
  }
  return ANCHOR.test(hash) ? hash : "";
}

/**
 * Send the browser to /login in the page's language, remembering where it
 * was: `returnTo` is the unprefixed path (and its `#anchor`, so an emailed
 * ticket link survives sign-in), prefixed again on the way back.
 */
export function toLogin(from: URL): string {
  const { lang, path } = splitLang(from.pathname);
  const back = path + from.search;
  const login =
    back === "/" || back.startsWith("/login")
      ? "/login"
      : `/login?returnTo=${encodeURIComponent(back + anchorOf(from))}`;
  return lang ? withLang(login, lang) : login;
}
