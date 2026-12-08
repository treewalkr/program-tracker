import { Elysia, t } from "elysia";
import { and, eq } from "drizzle-orm";
import { authSessions, db, teamMembers, trainers } from "@pt/db";
import { flagEnabled } from "../lib/flags";
import { isAdminEmail } from "../lib/auth";
import { roleOf } from "../lib/permissions";
import { teamsOf } from "../lib/workspace";
import { recordTeamEvents } from "../lib/team-events";
import { asInvited, lockedMember, teamLimitProblem, teamOf, teamView } from "../lib/team";
import { trainerContext } from "../lib/trainer-context";
import { TeamModel } from "../models/team";

const NOT_FOUND = { error: "not found" } as const;
const MEMBER_NOT_FOUND = { error: "member not found" } as const;

/** "Mia.Wong@Gmail.com " → "mia.wong@gmail.com": emails are stored lowercased (the admin's invite does the same). */
const normalEmail = (email: string) => email.trim().toLowerCase();
/** A new invite's name until their first Google sign-in replaces it: the email's local part. */
const nameFromEmail = (email: string) => email.slice(0, Math.max(1, email.indexOf("@"))) || email;

/**
 * The owner's own team (docs/teams-plan.md 4c), Settings → Team. Every route needs `workspace.manage`
 * (the owner; a coach or an assistant gets 403) and takes no account id: it is the account this
 * request works in (`trainerId`), so an owner only ever reaches their own team, and a member id from
 * anywhere else answers 404. Teams off, or the account not a team (making one stays with the
 * admin): 404. Each change answers the whole page (team, members, history) and writes its history
 * row in the same transaction, the actor being whoever is at the keyboard (`actorId`: the owner, or
 * the admin during a view with Allow edits — that write is in the access log too).
 *
 * Invites never leak who has an account: see lib/team.ts.
 */
export const teamRoutes = new Elysia({ prefix: "/v1/team", tags: ["team"] })
  .use(trainerContext)
  /**
   * Leave the team this session works in: a personal write (the person's own membership, any role,
   * no capability). Answers `lockedOut` when a team-only person now has no team at all — the web
   * says so before they confirm. Their sessions that worked in this team go back to their own
   * account (or, team-only, to their next team), so none of them meets "you were removed".
   */
  .delete(
    "/membership",
    async ({ trainerId, personId, actorId, status }) => {
      if (!(await flagEnabled("teams"))) return status(404, NOT_FOUND);
      // the person's own account (and during a view, the viewed trainer's): no membership to leave
      if (trainerId === personId) return status(409, { error: "you're in your own account: there's no team to leave" });
      const left = await db.transaction(async (tx) => {
        const current = await lockedMember(tx, trainerId, personId);
        if (!current || current.invitedAt) return null;
        await tx.delete(teamMembers).where(and(eq(teamMembers.workspaceTrainerId, trainerId), eq(teamMembers.memberTrainerId, personId)));
        await tx
          .update(authSessions)
          .set({ workspaceTrainerId: null })
          .where(and(eq(authSessions.trainerId, personId), eq(authSessions.workspaceTrainerId, trainerId)));
        await recordTeamEvents(tx, [{ workspaceId: trainerId, action: "member_left", actorId, member: current, from: current.role }]);
        return current;
      });
      if (!left) return status(404, { error: "team not found" });
      const [person] = await db
        .select({ memberOnly: trainers.memberOnly, email: trainers.email, platformRole: trainers.platformRole })
        .from(trainers)
        .where(eq(trainers.id, personId));
      const lockedOut =
        !!person?.memberOnly && (await teamsOf({ id: personId, platform: !!roleOf(isAdminEmail(person.email), person.platformRole) })).length === 0;
      return { lockedOut };
    },
    { detail: { summary: "Leave the team you work in (a team-only person with no other team is then locked out)" } },
  )
  // teams off, or this account isn't a team: nothing here
  .resolve(async ({ trainerId, status }) => {
    if (!(await flagEnabled("teams"))) return status(404, NOT_FOUND);
    return { team: await teamOf(trainerId) };
  })
  .get(
    "/",
    async ({ team, status }) => (team ? teamView(team) : status(404, { error: "not a team" })),
    { requires: "workspace.manage", detail: { summary: "Your team: its name, members and invites, and its history" } },
  )
  .put(
    "/",
    async ({ team, body, status, actorId }) => {
      if (!team) return status(404, { error: "not a team" });
      const name = body.name.trim();
      if (!name) return status(422, { error: "name the team" });
      if (name !== team.name) {
        await db.transaction(async (tx) => {
          await tx.update(trainers).set({ teamName: name }).where(eq(trainers.id, team.id));
          await recordTeamEvents(tx, [{ workspaceId: team.id, action: "team_renamed", actorId, from: team.name, to: name }]);
        });
      }
      return teamView({ id: team.id, name });
    },
    { requires: "workspace.manage", body: TeamModel.rename, detail: { summary: "Rename your team" } },
  )
  /**
   * Invite someone by email. A new email gets a team-only account (they can sign in, and only ever
   * work in teams — an owner never mints a private account); an existing trainer keeps their own.
   * Either way it is an invite until they accept it (a new email: until their first sign-in), and
   * the answer is the same: whether the email had an account doesn't show. A platform account's
   * invite is stored like any other and can never be accepted (platform accounts don't join teams).
   */
  .post(
    "/members",
    async ({ team, body, status, actorId }) => {
      if (!team) return status(404, { error: "not a team" });
      const email = normalEmail(body.email);
      // the owner knows their own email and who is on their list: saying so leaks nothing
      if (email === normalEmail(team.email)) return status(409, { error: "that's your own email: you own this team" });
      const [already] = await db
        .select({ invitedAt: teamMembers.invitedAt })
        .from(teamMembers)
        .innerJoin(trainers, eq(trainers.id, teamMembers.memberTrainerId))
        .where(and(eq(teamMembers.workspaceTrainerId, team.id), eq(trainers.email, email)));
      if (already) return status(409, { error: already.invitedAt ? `${email} is already invited` : `${email} is already in your team` });

      const full = await db.transaction(async (tx) => {
        // the team's limits first: the same refusal whatever the email
        const problem = await teamLimitProblem(tx, team.id, true);
        if (problem) return problem;
        let [person] = await tx.select({ id: trainers.id, email: trainers.email }).from(trainers).where(eq(trainers.email, email));
        if (!person) {
          // the env admin's email gets the row their own first sign-in would make (a regular one,
          // never team-only): they claim it then (lib/auth claimTrainer), and its invite, like any
          // platform account's, is stored and never answerable
          [person] = await tx
            .insert(trainers)
            .values({ name: nameFromEmail(email), email, memberOnly: !isAdminEmail(email) })
            .onConflictDoNothing({ target: trainers.email })
            .returning({ id: trainers.id, email: trainers.email });
          // made by a parallel request a moment ago: invite that one
          if (!person) [person] = await tx.select({ id: trainers.id, email: trainers.email }).from(trainers).where(eq(trainers.email, email));
        }
        const [made] = await tx
          .insert(teamMembers)
          .values({ workspaceTrainerId: team.id, memberTrainerId: person.id, role: body.role, addedBy: actorId, invitedAt: new Date() })
          .onConflictDoNothing()
          .returning({ id: teamMembers.memberTrainerId });
        // a parallel invite of the same email got there first: one row, one line
        if (made) await recordTeamEvents(tx, [{ workspaceId: team.id, action: "member_invited", actorId, member: asInvited(person), to: body.role }]);
        return null;
      });
      if (full) return status(409, { error: full });
      return status(201, await teamView(team));
    },
    { requires: "workspace.manage", body: TeamModel.invite, detail: { summary: "Invite someone to your team by email" } },
  )
  .patch(
    "/members/:memberId",
    async ({ team, params, body, status, actorId }) => {
      if (!team) return status(404, { error: "not a team" });
      const found = await db.transaction(async (tx) => {
        const current = await lockedMember(tx, team.id, params.memberId);
        if (!current) return false;
        if (current.role !== body.role) {
          await tx
            .update(teamMembers)
            .set({ role: body.role })
            .where(and(eq(teamMembers.workspaceTrainerId, team.id), eq(teamMembers.memberTrainerId, current.id)));
          // a waiting invite's line names only the email the owner typed
          const member = current.invitedAt ? asInvited(current) : current;
          await recordTeamEvents(tx, [{ workspaceId: team.id, action: "role_changed", actorId, member, from: current.role, to: body.role }]);
        }
        return true;
      });
      if (!found) return status(404, MEMBER_NOT_FOUND);
      return teamView(team);
    },
    {
      requires: "workspace.manage",
      params: t.Object({ memberId: t.String({ format: "uuid" }) }),
      body: TeamModel.setRole,
      detail: { summary: "Change a member's role (or a waiting invite's)" },
    },
  )
  /** Remove a member, or take back an invite. The person keeps their account; a team-only one may now have no team. */
  .delete(
    "/members/:memberId",
    async ({ team, params, status, actorId }) => {
      if (!team) return status(404, { error: "not a team" });
      const found = await db.transaction(async (tx) => {
        const current = await lockedMember(tx, team.id, params.memberId);
        if (!current) return false;
        await tx.delete(teamMembers).where(and(eq(teamMembers.workspaceTrainerId, team.id), eq(teamMembers.memberTrainerId, current.id)));
        await recordTeamEvents(tx, [
          current.invitedAt
            ? { workspaceId: team.id, action: "invite_cancelled", actorId, member: asInvited(current), from: current.role }
            : { workspaceId: team.id, action: "member_removed", actorId, member: current, from: current.role },
        ]);
        return true;
      });
      if (!found) return status(404, MEMBER_NOT_FOUND);
      return teamView(team);
    },
    {
      requires: "workspace.manage",
      params: t.Object({ memberId: t.String({ format: "uuid" }) }),
      detail: { summary: "Remove a member from your team, or take back an invite" },
    },
  );
