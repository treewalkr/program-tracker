import { and, eq, gt, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { authSessions, db, feedbackItems, impersonations, teamMembers, trainers } from "@pt/db";
import type { PlatformCapability, PlatformRole } from "@pt/shared";
import { flagEnabled } from "./flags";
import { capabilitiesOf, roleOf } from "./permissions";
import { acceptOnFirstSignIn } from "./team";
import { landingWorkspace, membershipProblem, ownWorkspace, type Workspace, type WorkspaceEnded } from "./workspace";

/**
 * Google sign-in for invited trainers.
 *
 * The platform admin (ADMIN_EMAIL) can always sign in; their first sign-in
 * claims the original single-tenant trainer row so existing data stays put.
 * Everyone else needs a trainer row the admin created for their email, and
 * that row must not be disabled. Sessions are opaque random tokens in an
 * httpOnly cookie; the DB keeps only their sha256.
 */

export const SESSION_COOKIE = "pt_session";
export const OAUTH_COOKIE = "pt_oauth";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export interface AuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** The platform admin's Google email (lowercased). */
  adminEmail: string;
}

/** Auth is on unless AUTH_DISABLED=true (tests, local hacking). */
export const authDisabled = () => process.env.AUTH_DISABLED === "true";

/**
 * An in-app path to go back to after sign-in, else "/". Only a plain "/path": never
 * "//host" or "/\host" (browsers read a backslash as "/", so both leave the site), and no
 * control characters (a browser drops a tab, so "/\t/host" would become "//host").
 */
export const safeReturnTo = (v: string | null | undefined): string =>
  v && v.startsWith("/") && !/[\\\u0000-\u001f\u007f]/.test(v) && !v.startsWith("//") ? v : "/";

/**
 * Why AUTH_DISABLED=true must not be honoured here, or null when it's off or this is
 * plainly a local setup. With auth off every request acts as the first trainer, an
 * admin, so a stray env var on a deployed API would open every member's data: the
 * API refuses to start instead (index.ts). Local means a database on localhost or a
 * dotless Docker service name ("postgres"); a hosted database has a dotted host.
 */
export function authBypassProblem(env: Record<string, string | undefined>): string | null {
  if (env.AUTH_DISABLED !== "true") return null;
  if (env.NODE_ENV === "production") return "NODE_ENV is production";
  if (env.GOOGLE_CLIENT_ID?.trim()) return "Google sign-in is configured";
  let host = "";
  try {
    host = new URL(env.DATABASE_URL ?? "").hostname;
  } catch {
    return "DATABASE_URL is missing or unreadable";
  }
  const local = host === "localhost" || host === "::1" || host === "[::1]" || /^127\./.test(host) || (host !== "" && !host.includes("."));
  return local ? null : `DATABASE_URL points at ${host}, not a local database`;
}

/** null when Google sign-in is not configured. */
export function authConfig(): AuthConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  const adminEmail = adminEmailFromEnv();
  if (!clientId || !clientSecret || !redirectUri || !adminEmail) return null;
  return { clientId, clientSecret, redirectUri, adminEmail };
}

/** ADMIN_EMAIL, falling back to the older single-trainer TRAINER_EMAIL. */
export function adminEmailFromEnv(): string | null {
  return (process.env.ADMIN_EMAIL ?? process.env.TRAINER_EMAIL)?.trim().toLowerCase() || null;
}

export const isAdminEmail = (email: string) => email.toLowerCase() === adminEmailFromEnv();

/** Cookies are Secure whenever the app is served over https. */
export const secureCookies = (cfg: AuthConfig | null) => cfg?.redirectUri.startsWith("https://") ?? false;

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

export const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return b64url(new Uint8Array(digest));
}

// ---------------------------------------------------------------------------
// Google
// ---------------------------------------------------------------------------

export function googleAuthUrl(cfg: AuthConfig, state: string, codeChallenge: string): string {
  const url = new URL(GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return url.toString();
}

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

/** Code → access token → OIDC userinfo. Server-to-server over TLS, so no id_token verification needed. */
export async function fetchGoogleProfile(cfg: AuthConfig, code: string, codeVerifier: string): Promise<GoogleProfile> {
  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: "authorization_code",
      code_verifier: codeVerifier,
    }),
  });
  if (!tokenRes.ok) throw new Error(`google token exchange failed: ${tokenRes.status}`);
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  const infoRes = await fetch(GOOGLE_USERINFO_URL, { headers: { authorization: `Bearer ${access_token}` } });
  if (!infoRes.ok) throw new Error(`google userinfo failed: ${infoRes.status}`);
  const info = (await infoRes.json()) as {
    sub: string;
    email: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };
  return {
    sub: info.sub,
    email: info.email.toLowerCase(),
    emailVerified: info.email_verified === true,
    name: info.name ?? null,
    picture: info.picture ?? null,
  };
}

// ---------------------------------------------------------------------------
// Trainer + sessions
// ---------------------------------------------------------------------------

export type SignInRejection = "unverified" | "not_allowed" | "disabled";

/**
 * Resolve the trainer for a Google profile, or why they can't sign in.
 * Order: linked google_sub → invited (unlinked) row with this email → for
 * the admin only, the original trainer row if still unlinked, else a fresh
 * row. Name/photo refresh on every sign-in. A first sign-in accepts the team invites waiting
 * for the person (lib/team).
 */
export async function claimTrainer(
  cfg: AuthConfig,
  profile: GoogleProfile,
): Promise<{ trainerId: string } | { rejection: SignInRejection }> {
  if (!profile.emailVerified) return { rejection: "unverified" };
  const admin = profile.email === cfg.adminEmail;

  const select = () =>
    db
      .select({
        id: trainers.id,
        disabledAt: trainers.disabledAt,
        googleSub: trainers.googleSub,
        platformRole: trainers.platformRole,
        memberOnly: trainers.memberOnly,
      })
      .from(trainers);
  const [linked] = await select().where(eq(trainers.googleSub, profile.sub)).limit(1);
  const [invited] = linked ? [] : await select().where(and(eq(trainers.email, profile.email), isNull(trainers.googleSub))).limit(1);
  const [original] =
    linked || invited || !admin ? [] : await select().orderBy(trainers.createdAt).limit(1);
  const target = linked ?? invited ?? (original && !original.googleSub ? original : undefined);

  const patch = {
    googleSub: profile.sub,
    email: profile.email,
    avatarUrl: profile.picture,
    lastSignInAt: new Date(),
    ...(profile.name ? { name: profile.name } : {}),
  };

  if (target) {
    // the admin can't be locked out of their own console
    if (target.disabledAt && !admin) return { rejection: "disabled" };
    const first = !target.googleSub;
    // an owner's invite of a new email made a team-only row; with every invite since cancelled or
    // declined it lets no one in — the answer an unknown email gets (teams, 4c)
    if (first && target.memberOnly && !admin && !(await hasTeamRow(target.id))) return { rejection: "not_allowed" };
    await db.update(trainers).set(admin ? { ...patch, disabledAt: null } : patch).where(eq(trainers.id, target.id));
    // the invite that made this team-only row: signing in is how its person says yes (lib/team).
    // A regular trainer — one the admin added — answers every invite in the app.
    const platform = !!roleOf(admin, target.platformRole);
    if (first && target.memberOnly && !platform && (await flagEnabled("teams"))) {
      await acceptOnFirstSignIn({ id: target.id, platform });
    }
    return { trainerId: target.id };
  }
  if (!admin) return { rejection: "not_allowed" };
  const [created] = await db
    .insert(trainers)
    .values({ ...patch, name: profile.name ?? profile.email })
    .returning({ id: trainers.id });
  return { trainerId: created.id };
}

/** Any team row at all for the person: a membership or an invite still waiting. */
const hasTeamRow = async (personId: string) =>
  (await db.select({ id: teamMembers.memberTrainerId }).from(teamMembers).where(eq(teamMembers.memberTrainerId, personId)).limit(1)).length > 0;

/**
 * New session for a trainer; returns the raw cookie token. A member-only person lands in
 * their oldest live team, stored on the row (a write path anyway), so their requests skip
 * the landing lookup; with none they still get a session (the web shows the dead end).
 */
export async function createSession(trainerId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const [person] = await db
    .select({ memberOnly: trainers.memberOnly, email: trainers.email, platformRole: trainers.platformRole })
    .from(trainers)
    .where(eq(trainers.id, trainerId));
  const platform = !!person && !!roleOf(isAdminEmail(person.email), person.platformRole);
  const landing =
    person?.memberOnly && !platform && (await flagEnabled("teams")) ? await landingWorkspace({ id: trainerId, platform }) : null;
  await db.insert(authSessions).values({ id: await sha256(token), trainerId, expiresAt, workspaceTrainerId: landing?.id ?? null });
  return { token, expiresAt };
}

export interface SessionTrainer {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  /** A full platform admin (the env admin or `platform_role = admin`). Kept for older web builds. */
  isAdmin: boolean;
  /** Their platform role: admin for the env admin whatever the column says; null = an ordinary trainer. */
  platformRole: PlatformRole | null;
  /** What that role may do on the platform (lib/permissions). */
  capabilities: PlatformCapability[];
}

/** No platform rights: the viewed trainer during a "view as trainer". */
export const NO_PLATFORM = { isAdmin: false, platformRole: null, capabilities: [] as PlatformCapability[] };

/** Why a view that is still on the session no longer applies. */
export type ViewEnded = "expired" | "flag_off" | "disabled";

/** "View as trainer" state stored on a session (live or not). */
export interface ActingView {
  impersonationId: string | null;
  trainer: { id: string; name: string; email: string; avatarUrl: string | null };
  /** The viewed trainer's team name, when their account is a team: their own account goes by it. */
  teamName: string | null;
  ticket: { id: string; number: number; route: string } | null;
  until: Date;
  /** Allow-edits unlock; writes go through while this is in the future. */
  writesUntil: Date | null;
}

export interface ResolvedSession {
  /** sha256 of the cookie token = `auth_sessions.id`. */
  sessionId: string;
  /** Who is really signed in. */
  actor: SessionTrainer;
  /** The view stored on the session, live or ended; null when not viewing as anyone. */
  view: ActingView | null;
  /** null while the view is live (or there is none); else why it stopped applying. */
  ended: ViewEnded | null;
  /**
   * Where this session works when not viewing: the person's own account (role owner), or a team
   * they are a live member of. null = a member-only person with nowhere to work (every route 403s).
   */
  workspace: Workspace | null;
  /** Why the stored workspace stopped applying (or, for a member-only person, why there is none); null when it applies. */
  workspaceEnded: WorkspaceEnded | null;
  /** The person has no usable account of their own: they only ever work inside a team. */
  memberOnly: boolean;
  /** The person's own account as a workspace (named by its team name when it is a team), whether or not they work in it. */
  home: Workspace;
  /** The person's own account is a team (its name is set): they own one. */
  ownsTeam: boolean;
}

const actingTrainers = alias(trainers, "acting_trainer");
const workspaceTrainers = alias(trainers, "workspace_trainer");

/**
 * The session behind a cookie token, with any "view as trainer" on it, or null
 * when missing, expired or the signed-in trainer is disabled. Never writes:
 * a view past its time, with the flag off, on a disabled trainer or by someone
 * who may no longer view as trainers (`impersonate.view`) just reports `ended`
 * and stops applying. The actor's role is read fresh on every request, so a
 * role granted or removed applies from the next one.
 *
 * The session's workspace (teams) is checked the same way, in the same query:
 * a stored `workspace_trainer_id` applies only while the membership is live
 * (lib/workspace) and the `teams` flag is on; otherwise it reports
 * `workspaceEnded` and the session works in the person's own account — or, for a
 * member-only person, in their oldest live team (one more read, never written),
 * else nowhere (`workspace: null`). A solo trainer pays no extra read at all.
 */
export async function resolveSession(token: string | undefined, now = new Date()): Promise<ResolvedSession | null> {
  if (!token) return null;
  const sessionId = await sha256(token);
  const [row] = await db
    .select({
      actor: { id: trainers.id, name: trainers.name, email: trainers.email, avatarUrl: trainers.avatarUrl },
      actorRole: trainers.platformRole,
      actorTeamName: trainers.teamName,
      actorMemberOnly: trainers.memberOnly,
      workspaceId: authSessions.workspaceTrainerId,
      workspace: {
        id: workspaceTrainers.id,
        name: workspaceTrainers.name,
        teamName: workspaceTrainers.teamName,
        disabledAt: workspaceTrainers.disabledAt,
      },
      memberRole: teamMembers.role,
      memberInvitedAt: teamMembers.invitedAt,
      actingUntil: authSessions.actingUntil,
      actingWritesUntil: authSessions.actingWritesUntil,
      impersonationId: authSessions.impersonationId,
      acting: {
        id: actingTrainers.id,
        name: actingTrainers.name,
        email: actingTrainers.email,
        avatarUrl: actingTrainers.avatarUrl,
        disabledAt: actingTrainers.disabledAt,
        platformRole: actingTrainers.platformRole,
        teamName: actingTrainers.teamName,
      },
      ticket: { id: feedbackItems.id, number: feedbackItems.number, route: feedbackItems.route },
    })
    .from(authSessions)
    .innerJoin(trainers, eq(trainers.id, authSessions.trainerId))
    .leftJoin(actingTrainers, eq(actingTrainers.id, authSessions.actingAsTrainerId))
    .leftJoin(impersonations, eq(impersonations.id, authSessions.impersonationId))
    .leftJoin(feedbackItems, eq(feedbackItems.id, impersonations.ticketId))
    .leftJoin(workspaceTrainers, eq(workspaceTrainers.id, authSessions.workspaceTrainerId))
    .leftJoin(
      teamMembers,
      and(eq(teamMembers.workspaceTrainerId, authSessions.workspaceTrainerId), eq(teamMembers.memberTrainerId, authSessions.trainerId)),
    )
    .where(and(eq(authSessions.id, sessionId), gt(authSessions.expiresAt, now), isNull(trainers.disabledAt)))
    .limit(1);
  if (!row) return null;
  const envAdmin = isAdminEmail(row.actor.email);
  const platformRole = roleOf(envAdmin, row.actorRole);
  const actor: SessionTrainer = {
    ...row.actor,
    isAdmin: platformRole === "admin",
    platformRole,
    capabilities: capabilitiesOf(platformRole),
  };
  const place = await resolveWorkspace(
    {
      id: row.actor.id,
      name: row.actor.name,
      teamName: row.actorTeamName,
      memberOnly: row.actorMemberOnly && !envAdmin,
      platform: platformRole !== null,
    },
    row.workspaceId && row.workspace?.id
      ? {
          id: row.workspace.id,
          teamName: row.workspace.teamName,
          ownerDisabledAt: row.workspace.disabledAt,
          role: row.memberRole,
          invitedAt: row.memberInvitedAt,
        }
      : null,
  );
  const ownsTeam = !!row.actorTeamName?.trim();
  if (!row.acting?.id || !row.actingUntil) return { sessionId, actor, view: null, ended: null, ...place, ownsTeam };
  const { disabledAt, platformRole: actingRole, teamName: actingTeamName, ...acting } = row.acting;
  const view: ActingView = {
    impersonationId: row.impersonationId,
    trainer: acting,
    teamName: actingTeamName,
    ticket: row.ticket?.id ? row.ticket : null,
    until: row.actingUntil,
    // Allow edits holds only while the viewer may still edit: a demotion locks it from the next request
    writesUntil: actor.capabilities.includes("impersonate.edit") ? row.actingWritesUntil : null,
  };
  const ended: ViewEnded | null = !(await flagEnabled("impersonation"))
    ? "flag_off"
    : disabledAt
      ? "disabled"
      : !actor.capabilities.includes("impersonate.view") || roleOf(isAdminEmail(acting.email), actingRole) || row.actingUntil <= now
        ? "expired"
        : null;
  return { sessionId, actor, view, ended, ...place, ownsTeam };
}

/**
 * Where a session works, from what its one query read. Every invalid case falls back to the
 * person's own account or to nowhere (member-only), never to the stored id.
 */
async function resolveWorkspace(
  person: { id: string; name: string; teamName: string | null; memberOnly: boolean; platform: boolean },
  stored: { id: string; teamName: string | null; ownerDisabledAt: Date | null; role: string | null; invitedAt: Date | null } | null,
): Promise<Pick<ResolvedSession, "workspace" | "workspaceEnded" | "memberOnly" | "home">> {
  const { memberOnly } = person;
  const home = ownWorkspace(person);
  // a solo trainer: no stored workspace (or their own), not member-only — not even the flag is read
  const team = stored && stored.id !== person.id ? stored : null;
  if (!team && !memberOnly) return { workspace: home, workspaceEnded: null, memberOnly, home };
  const flagOn = await flagEnabled("teams");
  let ended: WorkspaceEnded | null = null;
  if (team) {
    ended = !flagOn ? "flag_off" : membershipProblem({ ...team, memberIsPlatform: person.platform });
    if (!ended) {
      return {
        workspace: { id: team.id, name: team.teamName!.trim(), own: false, role: team.role as Workspace["role"] },
        workspaceEnded: null,
        memberOnly,
        home,
      };
    }
  }
  if (!memberOnly) return { workspace: home, workspaceEnded: ended, memberOnly, home };
  // member-only: their oldest live team, computed (never written), else nowhere
  if (!flagOn) return { workspace: null, workspaceEnded: "flag_off", memberOnly, home };
  const landing = await landingWorkspace(person);
  return { workspace: landing, workspaceEnded: landing ? ended : (ended ?? "removed"), memberOnly, home };
}

/** Writes go through during a live view only while Allow edits is on. */
export const viewWritable = (view: ActingView, now = new Date()) =>
  view.writesUntil !== null && view.writesUntil > now && view.until > now;

/** The person whose app this is: the viewed trainer during a live view, else the signed-in one (not the team account). */
export async function trainerForToken(token: string | undefined): Promise<SessionTrainer | null> {
  const session = await resolveSession(token);
  if (!session) return null;
  return session.view && !session.ended ? { ...session.view.trainer, ...NO_PLATFORM } : session.actor;
}

export async function deleteSession(token: string | undefined): Promise<void> {
  if (!token) return;
  await db.delete(authSessions).where(eq(authSessions.id, await sha256(token)));
}

/** Sign a trainer out everywhere (used when the admin disables them). */
export async function deleteTrainerSessions(trainerId: string): Promise<void> {
  await db.delete(authSessions).where(eq(authSessions.trainerId, trainerId));
}
