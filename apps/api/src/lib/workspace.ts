import { and, asc, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { db, teamMembers, trainers } from "@pt/db";
import { MEMBER_ROLES, type MemberRole, type TeamRole } from "@pt/shared";

/**
 * Teams (docs/teams-plan.md): where a session works. The owner's account is the
 * workspace — `trainerId` in every query — and a member works inside it through a
 * `team_members` row. A membership is **live** only while the `teams` flag is on
 * (the caller checks), the owner's account isn't disabled, it is still a team
 * (`team_name` set), it is someone else's team, and the row's role is a known
 * member role (coach or assistant; anything else fails closed), and the row is no longer an
 * owner's invite waiting for the person (`invited_at`, 4c). A platform account (a
 * platform role, or the env admin) is never a live member of anyone's team: it
 * looks inside other accounts through View as, which leaves a record. Anything
 * else is no membership at all: the session falls back to the person's own
 * account (or, for a member-only person, to no account).
 *
 * Nothing here writes; the resolver and `/auth/me` call it on every request.
 */

/** Where a session works: its account, what to call it, whether it is the person's own, and their role there. */
export interface Workspace {
  id: string;
  name: string;
  own: boolean;
  role: TeamRole;
}

/** Why a stored workspace stopped applying. */
export type WorkspaceEnded = "removed" | "flag_off" | "disabled";

/**
 * The member roles a stored row may act with: every member role, each with its own capabilities
 * (TEAM_ROLE_CAPABILITIES). An unknown stored value is no membership at all.
 */
export const LIVE_MEMBER_ROLES: readonly MemberRole[] = MEMBER_ROLES;
const isLiveRole = (role: string | null | undefined): role is MemberRole => (LIVE_MEMBER_ROLES as readonly string[]).includes(role ?? "");

/** The person looking for their teams: `platform` = a platform role or the env admin. */
export interface TeamPerson {
  id: string;
  platform: boolean;
}

/** The parts of a membership the liveness rule reads (the flag is the caller's). */
export interface MembershipFacts {
  role: string | null | undefined;
  teamName: string | null | undefined;
  ownerDisabledAt: Date | null | undefined;
  /** The member is a platform account: never live, whatever the row says (a row from a direct edit, or from before the rule). */
  memberIsPlatform: boolean;
  /** An owner's invite the person hasn't accepted yet: not a membership. */
  invitedAt?: Date | null;
}

/** Why a membership isn't live (flag aside), or null when it is. */
export function membershipProblem(m: MembershipFacts): WorkspaceEnded | null {
  if (m.ownerDisabledAt) return "disabled";
  if (m.memberIsPlatform || m.invitedAt || !m.teamName?.trim() || !isLiveRole(m.role)) return "removed";
  return null;
}

/** The account's name in the switcher: its team name, else the owner's name. */
export const workspaceName = (row: { name: string; teamName: string | null }) => row.teamName?.trim() || row.name;

/** The person's own account, as a workspace. */
export const ownWorkspace = (person: { id: string; name: string; teamName: string | null }): Workspace => ({
  id: person.id,
  name: workspaceName(person),
  own: true,
  role: "owner",
});

/** The person's live membership rows, oldest first; none at all for a platform account. */
async function liveRows(person: TeamPerson, opts: { workspaceId?: string; limit?: number } = {}) {
  if (person.platform) return [];
  const q = db
    .select({ id: trainers.id, teamName: trainers.teamName, role: teamMembers.role })
    .from(teamMembers)
    .innerJoin(trainers, eq(trainers.id, teamMembers.workspaceTrainerId))
    .where(
      and(
        eq(teamMembers.memberTrainerId, person.id),
        // never the person's own account (a self-row from a direct edit)
        ne(teamMembers.workspaceTrainerId, person.id),
        opts.workspaceId ? eq(teamMembers.workspaceTrainerId, opts.workspaceId) : undefined,
        isNull(trainers.disabledAt),
        isNotNull(trainers.teamName),
        inArray(teamMembers.role, [...LIVE_MEMBER_ROLES]),
        // an invite still waiting for the person is no membership yet
        isNull(teamMembers.invitedAt),
      ),
    )
    .orderBy(asc(teamMembers.createdAt), asc(teamMembers.workspaceTrainerId));
  return opts.limit ? q.limit(opts.limit) : q;
}

const toWorkspace = (r: { id: string; teamName: string | null; role: string }): Workspace | null =>
  r.teamName?.trim() && isLiveRole(r.role) ? { id: r.id, name: r.teamName.trim(), own: false, role: r.role } : null;

/** Every team the person is a live member of, oldest membership first. The caller has checked the flag. */
export async function teamsOf(person: TeamPerson): Promise<Workspace[]> {
  return (await liveRows(person)).map(toWorkspace).filter((w): w is Workspace => w !== null);
}

/** A member-only person's landing team: their oldest live membership, or null. The caller has checked the flag. */
export async function landingWorkspace(person: TeamPerson): Promise<Workspace | null> {
  const [row] = await liveRows(person, { limit: 1 });
  return row ? toWorkspace(row) : null;
}

/** The person's live membership of one account, or null (the switch route; the caller has checked the flag). */
export async function liveMembership(person: TeamPerson, workspaceId: string): Promise<Workspace | null> {
  if (workspaceId === person.id) return null;
  const [row] = await liveRows(person, { workspaceId, limit: 1 });
  return row ? toWorkspace(row) : null;
}
