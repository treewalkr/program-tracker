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

const ENDED_WHY = {
  removed: "you were removed from the team",
  disabled: "the team was closed",
  flag_off: "teams were turned off",
} as const;

/**
 * A stored team stopped applying (`/auth/me` › `workspaceEnded`): the line the app shows once, and
 * where to switch so the dead id is cleared — a re-add or a flag flip must never drop this session
 * back into the team mid-work. `to` is the switch route's argument: null = your own account, or the
 * team a team-only person landed in. Nothing for the no-team dead end (it has its own page).
 */
export function workspaceEndedNote(session: Session | undefined): { text: string; to: string | null } | null {
  if (!session || session.kind === "signedOut") return null;
  const ended = session.workspaceEnded;
  const current = session.workspace;
  if (!ended || !current) return null;
  const where = current.own ? "your own account" : current.name;
  return { text: `You're in ${where} now: ${ENDED_WHY[ended]}.`, to: current.own ? null : current.id };
}
