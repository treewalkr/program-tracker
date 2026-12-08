import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db, teamMembers, trainers } from "@pt/db";
import { MEMBER_ROLES, isMemberRole, type MemberRole, type TeamRole } from "@pt/shared";

/**
 * Teams (docs/teams-plan.md): where a session works. The owner's account is the
 * workspace — `trainerId` in every query — and a member works inside it through a
 * `team_members` row. A membership is **live** only while the `teams` flag is on
 * (the caller checks), the owner's account isn't disabled, it is still a team
 * (`team_name` set) and the row's role is a known one. Anything else is no
 * membership at all: the session falls back to the person's own account (or, for
 * a member-only person, to no account).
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

/** The parts of a membership the liveness rule reads (the flag is the caller's). */
export interface MembershipFacts {
  role: string | null | undefined;
  teamName: string | null | undefined;
  ownerDisabledAt: Date | null | undefined;
}

/** Why a membership isn't live (flag aside), or null when it is. */
export function membershipProblem(m: MembershipFacts): WorkspaceEnded | null {
  if (m.ownerDisabledAt) return "disabled";
  if (!m.teamName?.trim() || !isMemberRole(m.role)) return "removed";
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

const liveRows = (personId: string, workspaceId?: string) =>
  db
    .select({ id: trainers.id, teamName: trainers.teamName, role: teamMembers.role })
    .from(teamMembers)
    .innerJoin(trainers, eq(trainers.id, teamMembers.workspaceTrainerId))
    .where(
      and(
        eq(teamMembers.memberTrainerId, personId),
        workspaceId ? eq(teamMembers.workspaceTrainerId, workspaceId) : undefined,
        isNull(trainers.disabledAt),
        isNotNull(trainers.teamName),
        inArray(teamMembers.role, [...MEMBER_ROLES]),
      ),
    )
    .orderBy(asc(teamMembers.createdAt), asc(teamMembers.workspaceTrainerId));

const toWorkspace = (r: { id: string; teamName: string | null; role: string }): Workspace | null =>
  r.teamName?.trim() && isMemberRole(r.role) ? { id: r.id, name: r.teamName.trim(), own: false, role: r.role as MemberRole } : null;

/** Every team the person is a live member of, oldest membership first. The caller has checked the flag. */
export async function teamsOf(personId: string): Promise<Workspace[]> {
  return (await liveRows(personId)).map(toWorkspace).filter((w): w is Workspace => w !== null);
}

/** A member-only person's landing team: their oldest live membership, or null. The caller has checked the flag. */
export async function landingWorkspace(personId: string): Promise<Workspace | null> {
  const [row] = await liveRows(personId).limit(1);
  return row ? toWorkspace(row) : null;
}

/** The person's live membership of one account, or null (the switch route; the caller has checked the flag). */
export async function liveMembership(personId: string, workspaceId: string): Promise<Workspace | null> {
  if (workspaceId === personId) return null;
  const [row] = await liveRows(personId, workspaceId).limit(1);
  return row ? toWorkspace(row) : null;
}
