import { MEMBER_ROLE_INFO, isMemberRole } from "@pt/shared";
import type { SelectOption } from "./ui/select/options";
import type { Session, SessionWorkspace } from "./api/auth";

/**
 * The places this session may work (teams), as the sidebar's switcher lists them:
 * "Your account" first, then each team with the person's role as its fact.
 */
export function workspaceOptions(workspaces: readonly SessionWorkspace[]): SelectOption[] {
  return workspaces.map((w) => ({
    value: w.id,
    label: w.own ? "Your account" : w.name,
    hint: w.own ? undefined : isMemberRole(w.role) ? MEMBER_ROLE_INFO[w.role].label.toLowerCase() : w.role,
  }));
}

/** Whether the switcher shows: two or more places to work. */
export const showSwitcher = (workspaces: readonly SessionWorkspace[] | undefined): boolean => (workspaces?.length ?? 0) >= 2;

/** The session's places to work and where it is now; none from an older API, signed out or AUTH_DISABLED. */
export function sessionWorkspaces(session: Session | undefined): { current: SessionWorkspace | null; all: SessionWorkspace[] } {
  if (!session || session.kind === "signedOut") return { current: null, all: [] };
  return { current: session.workspace ?? null, all: session.workspaces ?? [] };
}

/**
 * The brand's sub-label: the team's name inside a team (a team-only person in one team has no
 * switcher, so this says where they are); "Trainer workspace" otherwise, as it always read.
 */
export const brandSubLabel = (current: SessionWorkspace | null): string =>
  current && !current.own ? current.name : "Trainer workspace";
