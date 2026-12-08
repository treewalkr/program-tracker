import { MEMBER_NOT_FOUND } from "../lib/messages";
import { Elysia, t } from "elysia";
import { and, asc, count, desc, eq, inArray, isNull, max, min } from "drizzle-orm";
import { clients, db, emailLog, feedbackItems, programs, sessionLogs, teamMembers, trainers, type ProgramRow } from "@pt/db";
import { FEATURE_VALUES, TRAINER_FEATURES, ageOn, blockLength, isFeatureValue, localDateOf, weekOf, type ProgramWeek } from "@pt/shared";
import { toSignalProgram } from "../lib/signals-service";
import { SESSION_COOKIE, authDisabled, deleteTrainerSessions, isAdminEmail, resolveSession } from "../lib/auth";
import { FLAGS, FLAG_VALUES, flagEnabled, isFlagValue, listFlags, setFlag } from "../lib/flags";
import { featureStates, overridesFor, setFeatureOverride } from "../lib/features";
import { accessLog, startView } from "../lib/impersonation";
import { teamsOf } from "../lib/workspace";
import { recordTeamEvents, teamHistory } from "../lib/team-events";
import { asInvited, teamLimitProblem } from "../lib/team";
import { withExerciseNames } from "../lib/exercise-names";
import { trainerContext } from "../lib/trainer-context";
import { datasetStats } from "../lib/llm-dataset";
import { appUrl } from "../lib/email-links";
import { emailPreviews } from "../lib/email-previews";
import { setLoginTheme } from "../lib/login-theme";
import { LoginThemeBody } from "./public";
import { AdminModel } from "../models/admin";
import { ImpersonationModel } from "../models/impersonation";
import { ErrorBody } from "../models/shared";
import { FORBIDDEN, assertDeclared, roleOf } from "../lib/permissions";

type TrainerRow = typeof trainers.$inferSelect;

/** invited = added but never signed in; active = signed in at least once. */
const accessOf = (row: TrainerRow) => (row.disabledAt ? "disabled" : row.googleSub ? "active" : "invited");

/**
 * A trainer's memberships as the admin sees them: every row, live or not (the role as stored).
 * `invited`: an owner's invite they haven't accepted yet (4c) — no membership until they do.
 */
type TeamRef = { workspaceId: string; role: string; invited: boolean };

const toDto = (row: TrainerRow, clientCount: number, teams: TeamRef[] = []) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  avatarUrl: row.avatarUrl,
  access: accessOf(row) as "invited" | "active" | "disabled",
  /** The env admin (ADMIN_EMAIL): can't be disabled, removed, viewed as or have their role changed. */
  isAdmin: isAdminEmail(row.email),
  /** admin / support; the env admin is always admin. null = an ordinary trainer. */
  platformRole: roleOf(isAdminEmail(row.email), row.platformRole),
  clientCount,
  createdAt: row.createdAt.toISOString(),
  lastSignInAt: row.lastSignInAt?.toISOString() ?? null,
  /** When the admin turned access off; null while access is on. */
  disabledAt: row.disabledAt?.toISOString() ?? null,
  /** Non-null = this account is a team, by this name. */
  teamName: row.teamName,
  /** Works only inside a team; has no account of their own. */
  memberOnly: row.memberOnly,
  /** The teams this person is a member of (the account and the stored role). */
  teams,
});

/** Each listed person's memberships, `memberId → refs`, in one query (all of them when no ids are given). */
async function teamsByMember(ids?: string[]): Promise<Map<string, TeamRef[]>> {
  const out = new Map<string, TeamRef[]>();
  if (ids && ids.length === 0) return out;
  const rows = await db
    .select({
      memberId: teamMembers.memberTrainerId,
      workspaceId: teamMembers.workspaceTrainerId,
      role: teamMembers.role,
      invitedAt: teamMembers.invitedAt,
    })
    .from(teamMembers)
    .where(ids ? inArray(teamMembers.memberTrainerId, ids) : undefined)
    .orderBy(asc(teamMembers.createdAt));
  for (const r of rows) {
    out.set(r.memberId, [...(out.get(r.memberId) ?? []), { workspaceId: r.workspaceId, role: r.role, invited: r.invitedAt !== null }]);
  }
  return out;
}

/** One trainer's dto with their client count and memberships. */
async function trainerDto(row: TrainerRow) {
  const [counts, teams] = await Promise.all([clientCounts(), teamsByMember([row.id])]);
  return toDto(row, counts.get(row.id) ?? 0, teams.get(row.id) ?? []);
}

/** The whole list, as GET /trainers answers it: what every team route answers, so the page swaps it in. */
async function trainerList() {
  const rows = await db.select().from(trainers).orderBy(trainers.createdAt);
  // the overrides and memberships for the whole list in one query each
  const [counts, overrides, teams] = await Promise.all([clientCounts(), overridesFor(rows.map((r) => r.id)), teamsByMember()]);
  return {
    trainers: rows.map((r) => ({
      ...toDto(r, counts.get(r.id) ?? 0, teams.get(r.id) ?? []),
      /** This trainer's feature overrides, `feature → value`; empty = every feature inherits. */
      featureOverrides: overrides.get(r.id) ?? {},
    })),
  };
}

const TEAMS_OFF = { error: "not found" } as const;
/** Platform accounts own teams but never join one: inside someone else's account they'd work with no View as record. */
const PLATFORM_MEMBER = "a platform admin or support account can't join a team — use View as to look inside an account";

/**
 * Why `person` can't be member-only (work only inside a team), or null. Never the env admin or a
 * platform role (they'd lose the console), never a team owner, never someone whose own account
 * holds clients (that data would become unreachable). `inTeam` = they are (or are about to be) in one.
 */
async function memberOnlyProblem(person: TrainerRow, inTeam: boolean): Promise<string | null> {
  if (isAdminEmail(person.email) || roleOf(false, person.platformRole)) return "a platform admin or support account can't be team-only";
  if (person.teamName) return "a team owner can't be team-only";
  if (!inTeam) return "add them to a team first";
  if ((await clientCounts()).get(person.id)) return "they have clients of their own — their data would become unreachable";
  return null;
}

/** `kai.tan@gmail.com` → `k•••@gmail.com`: enough to tell accounts apart, not to copy. */
export const maskEmail = (email: string) => {
  const at = email.lastIndexOf("@");
  return at < 1 ? "•••" : `${email[0]}•••${email.slice(at)}`;
};

async function clientCounts(): Promise<Map<string, number>> {
  const rows = await db.select({ trainerId: clients.trainerId, n: count() }).from(clients).groupBy(clients.trainerId);
  return new Map(rows.map((r) => [r.trainerId, Number(r.n)]));
}

/** A program's place in its block: `week` clamped to the plan, `rawWeek` as counted. */
export interface ActiveProgramme {
  row: ProgramRow;
  week: number;
  rawWeek: number;
  of: number;
}

/**
 * Each client's active program with its block week, keyed by clientId.
 * Two queries total: the programs, then each program's first log — the only
 * log that moves the block anchor (blockAnchorDate).
 */
async function activeProgrammes(clientIds?: string[]): Promise<Map<string, ActiveProgramme>> {
  if (clientIds && clientIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(programs)
    .where(
      clientIds
        ? and(eq(programs.status, "active"), inArray(programs.clientId, clientIds))
        : eq(programs.status, "active"),
    );
  if (rows.length === 0) return new Map();
  const firsts = await db
    .select({ programId: sessionLogs.programId, first: min(sessionLogs.date) })
    .from(sessionLogs)
    .where(inArray(sessionLogs.programId, rows.map((p) => p.id)))
    .groupBy(sessionLogs.programId);
  const firstOf = new Map(firsts.map((f) => [f.programId, f.first]));
  const out = new Map<string, ActiveProgramme>();
  for (const p of rows) {
    if (!p.clientId) continue;
    const first = firstOf.get(p.id);
    const rawWeek = weekOf(toSignalProgram(p), first ? [{ programId: p.id, date: first, sets: [] }] : []);
    const of = Math.max(1, blockLength({ weeks: p.sessions, phasing: p.phasing }));
    out.set(p.clientId, { row: p, week: Math.min(rawWeek, of), rawWeek, of });
  }
  return out;
}

const programmeRef = (a: ActiveProgramme | undefined) =>
  a ? { id: a.row.id, name: a.row.name, week: a.week, of: a.of, over: a.rawWeek > a.of } : null;

/**
 * Platform admin console. Each route declares the capability it needs
 * (`requires`, lib/permissions) — `assertDeclared` refuses to boot otherwise —
 * and an account with no platform role never gets past the 403 at all. Adding a trainer is the invite: their Google sign-in
 * with that email links the account. Disabling signs them out everywhere.
 */
export const adminRoutes = assertDeclared(new Elysia({ prefix: "/v1/admin", tags: ["admin"] })
  .use(trainerContext)
  // the floor under the per-route capability: no platform role, no admin route
  .onBeforeHandle(({ capabilities, status }) => {
    if (!capabilities.length) return status(403, FORBIDDEN);
  })
  .get(
    "/trainers",
    () => trainerList(),
    { requires: "trainers.read", detail: { summary: "List trainer accounts" } },
  )
  .post(
    "/trainers",
    async ({ body, status }) => {
      const email = body.email.trim().toLowerCase();
      const [taken] = await db.select({ id: trainers.id }).from(trainers).where(eq(trainers.email, email)).limit(1);
      if (taken) return status(409, { error: `${email} already has an account` });
      const [created] = await db.insert(trainers).values({ name: body.name.trim(), email }).returning();
      return status(201, toDto(created, 0));
    },
    {
      requires: "trainers.manage",
      body: AdminModel.invite,
      detail: { summary: "Add a trainer (they can then sign in with Google)" },
    },
  )
  .patch(
    "/trainers/:id",
    async ({ params, body, status, personId, actorId }) => {
      const [row] = await db.select().from(trainers).where(eq(trainers.id, params.id));
      if (!row) return status(404, { error: "trainer not found" });
      if (body.disabled && isAdminEmail(row.email)) return status(409, { error: "the admin account can't be disabled" });
      if (body.disabled && row.id === personId) return status(409, { error: "you can't turn off your own access" });
      // setting member-only needs teams on; clearing it always works (the way out of a lockout)
      if (body.memberOnly === true && !row.memberOnly) {
        if (!(await flagEnabled("teams"))) return status(409, { error: "teams are off" });
        // a live team (the same check as the DELETE route's lockedOut): a row in a dead team would lock them out at once
        const live = await teamsOf({ id: row.id, platform: !!roleOf(isAdminEmail(row.email), row.platformRole) });
        const problem = await memberOnlyProblem(row, live.length > 0);
        if (problem) return status(409, { error: problem });
      }

      const patch: Partial<typeof trainers.$inferInsert> = {};
      if (body.name !== undefined) patch.name = body.name.trim();
      if (body.disabled !== undefined) patch.disabledAt = body.disabled ? (row.disabledAt ?? new Date()) : null;
      if (body.memberOnly !== undefined) patch.memberOnly = body.memberOnly;
      const onlyChanged = body.memberOnly !== undefined && body.memberOnly !== row.memberOnly;
      // a team owner's access is the team's: turning it off pauses the team for every member
      const accessChanged = body.disabled !== undefined && body.disabled !== (row.disabledAt != null);
      const [updated] = Object.keys(patch).length
        ? await db.transaction(async (tx) => {
            const out = await tx.update(trainers).set(patch).where(eq(trainers.id, row.id)).returning();
            if (accessChanged && row.teamName) {
              await recordTeamEvents(tx, [{ workspaceId: row.id, action: body.disabled ? "team_paused" : "team_resumed", actorId, to: row.teamName }]);
            }
            // team-only is the person's: each team they are in records it in its history — not a
            // team that only invited them (its owner knows the email they typed, never this name)
            if (onlyChanged) {
              const teams = await tx
                .select({ workspaceId: teamMembers.workspaceTrainerId })
                .from(teamMembers)
                .where(and(eq(teamMembers.memberTrainerId, row.id), isNull(teamMembers.invitedAt)));
              await recordTeamEvents(
                tx,
                teams.map((t) => ({ workspaceId: t.workspaceId, action: body.memberOnly ? "member_only_set" : "member_only_cleared", actorId, member: row })),
              );
            }
            return out;
          })
        : [row];
      if (body.disabled) await deleteTrainerSessions(row.id);
      return trainerDto(updated);
    },
    {
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      requires: "trainers.manage",
      body: AdminModel.editTrainer,
      detail: { summary: "Rename, disable or re-enable a trainer; set or clear team-only (memberOnly)" },
    },
  )
  /**
   * Grant or clear a trainer's platform role (admin / support). Never the env
   * admin's (always admin) and never your own. Applies from their next request:
   * every request reads the role afresh, and a view they lose the right to ends.
   */
  .put(
    "/trainers/:id/role",
    async ({ params, body, status, personId }) => {
      const [row] = await db.select().from(trainers).where(eq(trainers.id, params.id));
      if (!row) return status(404, { error: "trainer not found" });
      if (isAdminEmail(row.email)) return status(409, { error: "the admin account's role can't be changed" });
      if (row.id === personId) return status(409, { error: "you can't change your own role" });
      if (body.role && row.memberOnly) return status(409, { error: "a team-only person can't hold a platform role" });
      // platform accounts never work inside a team (they look in through View as, which leaves a record);
      // an owner's invite still waiting doesn't count: a platform account can never accept it
      if (body.role) {
        const [member] = await db
          .select({ id: teamMembers.memberTrainerId })
          .from(teamMembers)
          .where(and(eq(teamMembers.memberTrainerId, row.id), isNull(teamMembers.invitedAt)))
          .limit(1);
        if (member) return status(409, { error: "they're in a team — remove them from the team first" });
      }
      const [updated] = await db.update(trainers).set({ platformRole: body.role }).where(eq(trainers.id, row.id)).returning();
      return trainerDto(updated);
    },
    {
      requires: "roles.manage",
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      body: AdminModel.setRole,
      detail: { summary: "Set or clear a trainer's platform role (admin, support)" },
    },
  )
  /**
   * Teams (docs/teams-plan.md §6). Make an account a team, rename it, or dissolve it (null; refused
   * while it has members). Every team route answers 404 while the `teams` flag is off, and answers
   * the whole trainer list so the page can swap it in.
   */
  .put(
    "/trainers/:id/team",
    async ({ params, body, status, actorId }) => {
      if (!(await flagEnabled("teams"))) return status(404, TEAMS_OFF);
      const [row] = await db.select().from(trainers).where(eq(trainers.id, params.id));
      if (!row) return status(404, { error: "trainer not found" });
      if (row.memberOnly) return status(409, { error: "a team-only person can't own a team" });
      const name = body.name?.trim() || null;
      if (!name) {
        const [member] = await db
          .select({ id: teamMembers.memberTrainerId })
          .from(teamMembers)
          .where(eq(teamMembers.workspaceTrainerId, row.id))
          .limit(1);
        if (member) return status(409, { error: "remove the team's members or invites first" });
      }
      const action = !row.teamName ? (name ? "team_created" : null) : !name ? "team_closed" : name !== row.teamName ? "team_renamed" : null;
      await db.transaction(async (tx) => {
        await tx.update(trainers).set({ teamName: name }).where(eq(trainers.id, row.id));
        if (action) await recordTeamEvents(tx, [{ workspaceId: row.id, action, actorId, from: row.teamName, to: name }]);
      });
      return trainerList();
    },
    {
      requires: "trainers.manage",
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      body: AdminModel.setTeam,
      detail: { summary: "Make an account a team, rename it, or dissolve it (null)" },
    },
  )
  /**
   * Add a member to a team: an existing trainer (`trainerId`), or a new email and name (creates the
   * trainer and the membership in one transaction, like an invite). `memberOnly` = they work only
   * in teams. `role`: coach or assistant.
   */
  .post(
    "/trainers/:id/team/members",
    async ({ params, body, status, personId, actorId }) => {
      if (!(await flagEnabled("teams"))) return status(404, TEAMS_OFF);
      const [team] = await db.select().from(trainers).where(eq(trainers.id, params.id));
      if (!team) return status(404, { error: "trainer not found" });
      if (!team.teamName) return status(409, { error: "make this account a team first" });

      const email = body.email?.trim().toLowerCase();
      const name = body.name?.trim();
      if (!body.trainerId && !(email && name)) return status(422, { error: "send trainerId, or email and name" });
      let person: TrainerRow | undefined;
      if (body.trainerId) {
        [person] = await db.select().from(trainers).where(eq(trainers.id, body.trainerId));
        if (!person) return status(404, { error: "trainer not found" });
        if (person.id === team.id) return status(409, { error: "the owner is already in their own team" });
        if (person.id === personId) return status(409, { error: "you can't add yourself to a team" });
        if (isAdminEmail(person.email) || roleOf(false, person.platformRole)) return status(409, { error: PLATFORM_MEMBER });
        const [already] = await db
          .select({ invitedAt: teamMembers.invitedAt })
          .from(teamMembers)
          .where(and(eq(teamMembers.workspaceTrainerId, team.id), eq(teamMembers.memberTrainerId, person.id)));
        if (already) {
          return status(409, {
            error: already.invitedAt ? `${person.name} is already invited — cancel the invite first` : `${person.name} is already in this team`,
          });
        }
        if (body.memberOnly && !person.memberOnly) {
          const problem = await memberOnlyProblem(person, true);
          if (problem) return status(409, { error: problem });
        }
      } else {
        const [taken] = await db.select({ id: trainers.id }).from(trainers).where(eq(trainers.email, email!)).limit(1);
        if (taken) return status(409, { error: `${email} already has an account — add them from the list` });
        if (isAdminEmail(email!)) return status(409, { error: PLATFORM_MEMBER });
      }
      const full = await db.transaction(async (tx) => {
        // the owner's limit holds for the admin too
        const problem = await teamLimitProblem(tx, team.id, false);
        if (problem) return problem;
        let member = person;
        if (!member) {
          [member] = await tx
            .insert(trainers)
            .values({ name: name!, email: email!, memberOnly: body.memberOnly ?? false })
            .returning();
        } else if (body.memberOnly && !member.memberOnly) {
          await tx.update(trainers).set({ memberOnly: true }).where(eq(trainers.id, member.id));
        }
        await tx.insert(teamMembers).values({ workspaceTrainerId: team.id, memberTrainerId: member.id, role: body.role, addedBy: personId });
        const madeTeamOnly = !!body.memberOnly && !person?.memberOnly;
        await recordTeamEvents(tx, [
          { workspaceId: team.id, action: "member_added", actorId, member, to: body.role },
          ...(madeTeamOnly ? [{ workspaceId: team.id, action: "member_only_set" as const, actorId, member }] : []),
        ]);
        return null;
      });
      if (full) return status(409, { error: full });
      return status(201, await trainerList());
    },
    {
      requires: "trainers.manage",
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      body: AdminModel.addMember,
      detail: { summary: "Add a member to a team: an existing trainer, or a new email (team-only if asked)" },
    },
  )
  .patch(
    "/trainers/:id/team/members/:memberId",
    async ({ params, body, status, actorId }) => {
      if (!(await flagEnabled("teams"))) return status(404, TEAMS_OFF);
      const where = and(eq(teamMembers.workspaceTrainerId, params.id), eq(teamMembers.memberTrainerId, params.memberId));
      const found = await db.transaction(async (tx) => {
        const [current] = await tx
          .select({ role: teamMembers.role, invitedAt: teamMembers.invitedAt, id: trainers.id, email: trainers.email, name: trainers.name })
          .from(teamMembers)
          .innerJoin(trainers, eq(trainers.id, teamMembers.memberTrainerId))
          .where(where)
          .for("update", { of: teamMembers });
        if (!current) return false;
        if (current.role !== body.role) {
          await tx.update(teamMembers).set({ role: body.role }).where(where);
          // a waiting invite's line names only the email the owner typed
          const member = current.invitedAt ? asInvited(current) : current;
          await recordTeamEvents(tx, [{ workspaceId: params.id, action: "role_changed", actorId, member, from: current.role, to: body.role }]);
        }
        return true;
      });
      if (!found) return status(404, { error: "member not found" });
      return trainerList();
    },
    {
      requires: "trainers.manage",
      params: t.Object({ id: t.String({ format: "uuid" }), memberId: t.String({ format: "uuid" }) }),
      body: AdminModel.setMemberRole,
      detail: { summary: "Change a team member's role" },
    },
  )
  /** Remove a member. `lockedOut`: a team-only person who now has no live team (they can't work anywhere). */
  .delete(
    "/trainers/:id/team/members/:memberId",
    async ({ params, status, actorId }) => {
      if (!(await flagEnabled("teams"))) return status(404, TEAMS_OFF);
      const row = await db.transaction(async (tx) => {
        const [gone] = await tx
          .delete(teamMembers)
          .where(and(eq(teamMembers.workspaceTrainerId, params.id), eq(teamMembers.memberTrainerId, params.memberId)))
          .returning({ id: teamMembers.memberTrainerId, role: teamMembers.role, invitedAt: teamMembers.invitedAt });
        if (!gone) return null;
        const [person] = await tx.select({ id: trainers.id, email: trainers.email, name: trainers.name }).from(trainers).where(eq(trainers.id, gone.id));
        // an owner's invite nobody accepted yet is taken back, not a member removed — named by the email alone
        const action = gone.invitedAt ? "invite_cancelled" : "member_removed";
        const member = gone.invitedAt ? asInvited(person) : person;
        await recordTeamEvents(tx, [{ workspaceId: params.id, action, actorId, member, from: gone.role }]);
        return gone;
      });
      if (!row) return status(404, { error: "member not found" });
      const [person] = await db
        .select({ memberOnly: trainers.memberOnly, email: trainers.email, platformRole: trainers.platformRole })
        .from(trainers)
        .where(eq(trainers.id, row.id));
      const lockedOut =
        !!person?.memberOnly &&
        (await teamsOf({ id: row.id, platform: !!roleOf(isAdminEmail(person.email), person.platformRole) })).length === 0;
      return { ...(await trainerList()), lockedOut };
    },
    {
      requires: "trainers.manage",
      params: t.Object({ id: t.String({ format: "uuid" }), memberId: t.String({ format: "uuid" }) }),
      detail: { summary: "Remove a member from a team (says when a team-only person is now locked out)" },
    },
  )
  /** A team's history: every change made to it, newest first, with who made it. */
  .get(
    "/trainers/:id/team/history",
    async ({ params, status }) => {
      if (!(await flagEnabled("teams"))) return status(404, TEAMS_OFF);
      const [row] = await db.select({ id: trainers.id }).from(trainers).where(eq(trainers.id, params.id));
      if (!row) return status(404, { error: "trainer not found" });
      return { events: await teamHistory(row.id) };
    },
    {
      requires: "trainers.manage",
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      detail: { summary: "A team's history of member changes, newest first" },
    },
  )
  /** The login page's layout and accent — read back by the public GET /v1/public/login-theme. */
  .put("/login-theme", ({ body, personId }) => setLoginTheme(body, personId), {
    requires: "platform.settings",
    body: LoginThemeBody,
    response: LoginThemeBody,
    detail: { summary: "Set the login page's layout and accent" },
  })
  /** Only invites nobody has used yet — real accounts get disabled, never deleted (that would cascade their data). */
  .delete(
    "/trainers/:id",
    async ({ params, status, actorId }) => {
      const [row] = await db.select().from(trainers).where(eq(trainers.id, params.id));
      if (!row) return status(404, { error: "trainer not found" });
      if (row.googleSub || isAdminEmail(row.email)) {
        return status(409, { error: "this trainer has signed in — disable them instead" });
      }
      if ((await clientCounts()).get(row.id)) return status(409, { error: "this trainer has clients — disable them instead" });
      // an invite that owns a team: its members and history would go with it, unrecorded
      if (row.teamName) {
        const [member] = await db.select({ id: teamMembers.memberTrainerId }).from(teamMembers).where(eq(teamMembers.workspaceTrainerId, row.id)).limit(1);
        return status(409, { error: member ? "remove the team's members or invites first" : "dissolve the team first" });
      }
      await db.transaction(async (tx) => {
        // an invite added to a team leaves it with them: each team's history says so (the row keeps their name)
        // (an owner's invite still waiting is taken back, named by the email alone — not the name typed here)
        const teams = await tx
          .select({ workspaceId: teamMembers.workspaceTrainerId, role: teamMembers.role, invitedAt: teamMembers.invitedAt })
          .from(teamMembers)
          .where(eq(teamMembers.memberTrainerId, row.id));
        await recordTeamEvents(
          tx,
          teams.map((t) =>
            t.invitedAt
              ? { workspaceId: t.workspaceId, action: "invite_cancelled" as const, actorId, member: asInvited(row), from: t.role }
              : { workspaceId: t.workspaceId, action: "member_removed" as const, actorId, member: row, from: t.role },
          ),
        );
        await tx.delete(trainers).where(and(eq(trainers.id, row.id), isNull(trainers.googleSub)));
      });
      return status(204);
    },
    { requires: "trainers.manage", params: t.Object({ id: t.String({ format: "uuid" }) }), detail: { summary: "Remove an unused invite" } },
  )
  /**
   * Every trainer's clients, read-only: the platform's shape, not anyone's
   * client notes — no client contact details, goals, limitations or 1RMs.
   */
  .get(
    "/clients",
    async () => {
      const last = db
        .select({ clientId: sessionLogs.clientId, at: max(sessionLogs.date).as("last_at") })
        .from(sessionLogs)
        .groupBy(sessionLogs.clientId)
        .as("last");
      const [rows, active] = await Promise.all([
        db
          .select({ client: clients, trainer: trainers, lastSessionAt: last.at })
          .from(clients)
          .innerJoin(trainers, eq(trainers.id, clients.trainerId))
          .leftJoin(last, eq(last.clientId, clients.id))
          .orderBy(asc(trainers.name), asc(clients.name)),
        activeProgrammes(),
      ]);
      return {
        clients: rows.map(({ client: c, trainer: t, lastSessionAt }) => ({
          id: c.id,
          name: c.name,
          status: c.status,
          experience: c.experience ?? null,
          clientSince: c.startedOn ?? c.createdAt.toISOString().slice(0, 10),
          lastSessionAt: lastSessionAt ?? null,
          trainer: { id: t.id, name: t.name, access: accessOf(t) as "invited" | "active" | "disabled" },
          programme: programmeRef(active.get(c.id)),
        })),
      };
    },
    { requires: "platform.settings", detail: { summary: "List every trainer's clients (read-only directory)" } },
  )
  /**
   * One client, read-only: basics and this week of their active programme.
   * Never contact details, goals, limitations, 1RMs or the birth date (age only).
   */
  .get(
    "/clients/:id",
    async ({ params, status }) => {
      const [row] = await db
        .select({ client: clients, trainer: trainers })
        .from(clients)
        .innerJoin(trainers, eq(trainers.id, clients.trainerId))
        .where(eq(clients.id, params.id));
      if (!row) return status(404, { error: MEMBER_NOT_FOUND });
      const { client: c, trainer: t } = row;
      const [[last], active] = await Promise.all([
        db.select({ at: max(sessionLogs.date) }).from(sessionLogs).where(eq(sessionLogs.clientId, c.id)),
        activeProgrammes([c.id]),
      ]);
      const a = active.get(c.id);
      const p = a?.row;
      const thisWeek = p ? (p.sessions.find((w) => w.week === a.week) ?? p.sessions[0]) : null;
      return {
        client: {
          id: c.id,
          name: c.name,
          status: c.status,
          experience: c.experience ?? null,
          age: c.birthDate ? ageOn(c.birthDate, localDateOf(Date.now())) : null,
          sex: c.sex ?? null,
          bodyweightKg: c.bodyweightKg ?? null,
          heightCm: c.heightCm ?? null,
          sessionsPerWeek: c.sessionsPerWeek ?? null,
          trainingDays: c.trainingDays ?? null,
          clientSince: c.startedOn ?? c.createdAt.toISOString().slice(0, 10),
          lastSessionAt: last?.at ?? null,
          trainer: { id: t.id, name: t.name, access: accessOf(t) as "invited" | "active" | "disabled" },
        },
        programme:
          a && p && thisWeek
            ? {
                id: p.id,
                name: p.name,
                version: p.version,
                aiAssisted: p.aiAssisted,
                activatedAt: p.activatedAt?.toISOString() ?? null,
                week: a.week,
                of: a.of,
                over: a.rawWeek > a.of,
                thisWeek: await withExerciseNames(thisWeek),
              }
            : null,
      };
    },
    {
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      requires: "platform.settings",
      detail: { summary: "One client's basics and active programme (read-only)" },
    },
  )
  .get("/llm-stats", () => datasetStats(), {
    requires: "platform.settings",
    detail: { summary: "LLM dataset counts: final calls by purpose and label, attempts by status, feedback, pairs" },
  })
  /** Recent sends, newest first. No bodies are stored; addresses come back masked. */
  .get(
    "/email-log",
    async ({ query }) => {
      const rows = await db
        .select({
          id: emailLog.id,
          kind: emailLog.kind,
          label: emailLog.label,
          error: emailLog.error,
          createdAt: emailLog.createdAt,
          name: trainers.name,
          email: trainers.email,
          feedbackNumber: feedbackItems.number,
        })
        .from(emailLog)
        .leftJoin(trainers, eq(trainers.id, emailLog.trainerId))
        .leftJoin(feedbackItems, eq(feedbackItems.id, emailLog.feedbackItemId))
        .orderBy(desc(emailLog.createdAt))
        .limit(query.limit ?? 200);
      return {
        sends: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          label: r.label,
          error: r.error,
          sentAt: r.createdAt.toISOString(),
          recipient: r.email ? { name: r.name ?? "", email: maskEmail(r.email) } : null,
          feedbackNumber: r.feedbackNumber,
        })),
      };
    },
    {
      requires: "platform.settings",
      query: t.Object({ limit: t.Optional(t.Integer({ minimum: 1, maximum: 500 })) }),
      detail: { summary: "Recent notification emails sent (recipient masked, no content)" },
    },
  )
  /**
   * View as trainer: this session sees the trainer's account, read-only, for 30
   * minutes. From a ticket, it opens on the page the ticket was filed from and
   * leaves one silent line in its thread. Stop is POST /v1/auth/impersonate/stop.
   */
  .post(
    "/impersonate",
    async ({ body, cookie, status }) => {
      if (!(await flagEnabled("impersonation"))) return status(404, { error: "not found" });
      if (authDisabled()) return status(409, { error: "no sessions while AUTH_DISABLED is on" });
      const session = await resolveSession(cookie[SESSION_COOKIE].value as string | undefined);
      if (!session) return status(401, { error: "signed out" });
      const out = await startView(session, body);
      if ("error" in out) return status(out.status, { error: out.error, ...(out.ownerId ? { ownerId: out.ownerId } : {}) });
      return { returnTo: out.returnTo, until: out.until.toISOString() };
    },
    {
      requires: "impersonate.view",
      body: ImpersonationModel.start,
      response: { 200: ImpersonationModel.started, 401: ErrorBody, 404: ErrorBody, 409: ImpersonationModel.refused, 422: ErrorBody },
      detail: { summary: "View the app as a trainer (read-only, 30 minutes, audited)" },
    },
  )
  /** Who viewed this trainer's account, when, from which ticket, and every write made with edits allowed. */
  .get(
    "/trainers/:id/access-log",
    async ({ params, status }) => {
      const [row] = await db
        .select({ id: trainers.id, name: trainers.name })
        .from(trainers)
        .where(eq(trainers.id, params.id));
      if (!row) return status(404, { error: "trainer not found" });
      return { trainer: row, views: await accessLog(row.id) };
    },
    {
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      requires: "trainers.manage",
      detail: { summary: "A trainer's access log: every admin view of their account" },
    },
  )
  /** One trainer's features: what they get, their override (or inherit), the global value and the env kill. */
  .get(
    "/trainers/:id/features",
    async ({ params, status }) => {
      const [row] = await db.select({ id: trainers.id, name: trainers.name }).from(trainers).where(eq(trainers.id, params.id));
      if (!row) return status(404, { error: "trainer not found" });
      return { trainer: row, features: await featureStates(row.id) };
    },
    {
      params: t.Object({ id: t.String({ format: "uuid" }) }),
      requires: "flags.manage",
      detail: { summary: "A trainer's features (plan chat, AI writing, paste import, client portal)" },
    },
  )
  /** Set one trainer's override of a feature, or clear it (`value: null` = inherit the global value). */
  .put(
    "/trainers/:id/features/:feature",
    async ({ params, body, status, personId }) => {
      const [row] = await db.select({ id: trainers.id, name: trainers.name }).from(trainers).where(eq(trainers.id, params.id));
      if (!row) return status(404, { error: "trainer not found" });
      if (body.value !== null && !isFeatureValue(params.feature, body.value))
        return status(422, { error: `${params.feature} takes ${FEATURE_VALUES[params.feature].join(", ")} (or null to inherit)` });
      await setFeatureOverride(row.id, params.feature, body.value, personId);
      return { trainer: row, features: await featureStates(row.id) };
    },
    {
      params: t.Object({ id: t.String({ format: "uuid" }), feature: t.UnionEnum(TRAINER_FEATURES) }),
      requires: "flags.manage",
      body: AdminModel.setFeature,
      detail: {
        summary: "Set or clear a trainer's feature override (an env kill switch still wins)",
        description: "`value` is one of the feature's values (plan_chat: off, both, only; the others: off, on); null clears the override so the trainer inherits the global value.",
      },
    },
  )
  /** Feature flags: each one's state, the env kill switch included. */
  .get("/flags", async () => ({ flags: await listFlags() }), {
    requires: "flags.manage",
    detail: { summary: "List feature flags" },
  })
  .put(
    "/flags/:name",
    ({ params, body, personId, status }) => {
      // `value` sets any flag's value (plan_chat: off, both, only); a plain `on` is its on/off, as before the mode.
      const value = body.value ?? body.on;
      if (value === undefined) return status(422, { error: "send value (or on)" });
      if (typeof value === "string" && !isFlagValue(params.name, value))
        return status(422, { error: `${params.name} takes ${FLAG_VALUES[params.name].join(", ")}` });
      return setFlag(params.name, value, personId);
    },
    {
      params: t.Object({ name: t.UnionEnum(FLAGS) }),
      requires: "flags.manage",
      body: AdminModel.setFlag,
      detail: {
        summary: "Set a feature flag (an env kill switch still wins)",
        description: "`value` is one of the flag's values (impersonation: off, on; plan_chat: off, both, only). `on` is the older on/off form: true = on, or both for plan_chat.",
      },
    },
  )
  /** Every email the app sends, rendered by the live templates from sample data. */
  .get("/emails", () => ({ emails: emailPreviews(appUrl(), process.env.EMAIL_FROM?.trim() || undefined) }), {
    requires: "platform.settings",
    detail: { summary: "Preview each notification email" },
  }));
