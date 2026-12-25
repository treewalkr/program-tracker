import type { TeamCapability } from "@pt/shared";
import type { Session } from "$lib/api/auth";
import { sessionCan } from "$lib/access";

/**
 * What the session's role in a team hides (docs/teams-plan.md §7). Hidden, not disabled: the API
 * answers 403 to each of these anyway (`your role can't do that`), and the error toast says so.
 * A solo trainer, an owner and a coach (but for account settings) see everything; an assistant
 * reads everything and writes session logs and assessments only.
 */
export interface RoleEntries {
  /** `ai.use`: Plan, Templates, Coaching rules; a member's Chat / Generate / Message; draft review; paste; thumbs on AI output. */
  ai: boolean;
  /** `clients.write`: Add member, profile and status, deload override, HR zones, portal, the review box on a log, snooze. */
  members: boolean;
  /** `programs.write`: New program, edit mode, activate / archive / delete, start date, direction, examples. */
  programs: boolean;
  /** `library.write`: add / edit / archive in the libraries (the pages stay readable). */
  library: boolean;
}

export const roleEntries = (session: Session | undefined): RoleEntries => ({
  ai: sessionCan(session, "ai.use"),
  members: sessionCan(session, "clients.write"),
  programs: sessionCan(session, "programs.write"),
  library: sessionCan(session, "library.write"),
});

/**
 * Whether this session may replace a log (the API's rule): Replace deletes it, so an assistant
 * (no `clients.write`) replaces only a log they entered, never the member's or a coach's.
 */
export function mayReplaceLog(session: Session | undefined, log: { loggedBy?: string; enteredBy?: string | null } | null | undefined): boolean {
  if (sessionCan(session, "clients.write")) return true;
  // the demo (an open session) is "me"
  const me = session?.kind === "signedIn" ? session.trainer.id : "me";
  return !!log && log.loggedBy !== "client" && log.enteredBy === me;
}

/** Sidebar entries that need a team capability; every other entry shows to every role. */
const NAV_NEEDS: Record<string, TeamCapability> = {
  "/plan": "ai.use",
  "/templates": "ai.use",
  "/rules": "ai.use",
};

/** Whether the sidebar shows `href` to this session. */
export const navShows = (session: Session | undefined, href: string): boolean => {
  const cap = NAV_NEEDS[href];
  return !cap || sessionCan(session, cap);
};

/**
 * Where a direct visit to a page this role can't use goes (the path without its language prefix),
 * or null = the page shows. A member's AI screens and New program go back to the member; the
 * AI-only pages and Add member go to their list.
 */
export function roleRedirect(path: string, session: Session | undefined): string | null {
  const ai = sessionCan(session, "ai.use");
  if (!ai && /^\/(plan|templates|rules)(\/|$)/.test(path)) return path.startsWith("/plan") ? "/clients" : "/";
  if (path === "/clients/new" && !sessionCan(session, "clients.write")) return "/clients";
  const member = /^\/clients\/([^/]+)\/(chat|generate|message|programs\/new)(\/|$)/.exec(path);
  if (member && member[1] !== "new") {
    const needs: TeamCapability = member[2] === "programs/new" ? "programs.write" : "ai.use";
    if (!sessionCan(session, needs)) return `/clients/${member[1]}`;
  }
  return null;
}

/**
 * The program page's "Approved by …" (teams): who last put this program live, activating it or
 * approving an AI draft into it. Shown only with teams on, and not for your own approval in your
 * own account (a solo trainer sees nothing new). null = no line.
 */
export function approvedByLine(
  session: Session | undefined,
  program: { approvedBy?: string | null; approvedByName?: string | null },
): string | null {
  if (!session || session.kind === "signedOut" || !session.flags?.teams) return null;
  if (!program.approvedBy || !program.approvedByName) return null;
  // the demo (an open session) is "me"
  const me = session.kind === "signedIn" ? session.trainer.id : "me";
  const own = session.workspace?.own ?? true;
  if (program.approvedBy === me) return own ? null : "Approved by you";
  return `Approved by ${program.approvedByName}`;
}
