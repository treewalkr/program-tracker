import { and, desc, eq, exists, gt, isNotNull, isNull, ne, notExists, sql, type SQL } from "drizzle-orm";
import { clientSessions, clients, db, trainerFeatures, trainers } from "@pt/db";
import { FEATURE_DEFAULTS, featureKilled } from "@pt/shared";
import { authConfig, randomToken, secureCookies, sha256, type GoogleProfile } from "./auth";
import { appUrl } from "./email-links";
import { portalPermissionsOf, type PortalPermissionSet } from "@pt/shared";

/**
 * Client portal sign-in. A trainer turns the portal on per client; the client
 * then signs in with Google (their `clients.email` is the invite) or with a
 * reusable access link (`clients.portal_token`). Sessions mirror the trainer's
 * `auth_sessions`: an opaque token in the httpOnly `pt_client` cookie, its
 * sha256 in `client_sessions`. A separate cookie, so a trainer can try their
 * client's view in the same browser.
 */

export const CLIENT_COOKIE = "pt_client";
export const CLIENT_SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** Secure whenever the app is served over https — with or without Google configured. */
export const clientCookieSecure = () => secureCookies(authConfig()) || appUrl().startsWith("https://");

/** The client's personal access link. */
export const portalLink = (token: string) => `${appUrl()}/me/link/${encodeURIComponent(token)}`;

/**
 * The client's trainer has the `client_portal` feature (lib/features, in SQL so the portal's
 * queries stay one each): not killed by `CLIENT_PORTAL=off`, and their override, else the
 * global default. Off closes the portal without touching it: sessions and `portal_enabled_at`
 * stay, so turning the feature back on opens it again as it was. Needs `trainers` in the query.
 * An unknown stored value counts as inherit, as `resolveFeature` reads it (only a direct DB edit
 * can store one: the admin route checks values); features.test pins both paths.
 */
function portalFeatureOn(): SQL {
  if (featureKilled("client_portal", process.env)) return sql`false`;
  const override = (value: "on" | "off") =>
    db
      .select({ one: sql`1` })
      .from(trainerFeatures)
      .where(and(eq(trainerFeatures.trainerId, trainers.id), eq(trainerFeatures.feature, "client_portal"), eq(trainerFeatures.value, value)));
  return FEATURE_DEFAULTS.client_portal === "on" ? notExists(override("off")) : exists(override("on"));
}

/** A client can use the portal while it's on, they aren't archived, their trainer isn't disabled and has the portal feature. */
const portalOpen = () =>
  and(isNotNull(clients.portalEnabledAt), ne(clients.status, "archived"), isNull(trainers.disabledAt), portalFeatureOn());

/** New portal session for a client; returns the raw cookie token. */
export async function createClientSession(clientId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + CLIENT_SESSION_TTL_MS);
  await db.insert(clientSessions).values({ id: await sha256(token), clientId, expiresAt });
  return { token, expiresAt };
}

export interface SessionClient {
  clientId: string;
  trainerId: string;
  /** The trainer's per-client portal permissions, merged over the defaults. */
  permissions: PortalPermissionSet;
}

/** The signed-in client for a cookie token, or null when missing, expired, or the portal is closed to them. */
export async function clientForToken(token: string | undefined): Promise<SessionClient | null> {
  if (!token) return null;
  const [row] = await db
    .select({ clientId: clients.id, trainerId: clients.trainerId, portalPermissions: clients.portalPermissions })
    .from(clientSessions)
    .innerJoin(clients, eq(clients.id, clientSessions.clientId))
    .innerJoin(trainers, eq(trainers.id, clients.trainerId))
    .where(and(eq(clientSessions.id, await sha256(token)), gt(clientSessions.expiresAt, new Date()), portalOpen()))
    .limit(1);
  return row ? { clientId: row.clientId, trainerId: row.trainerId, permissions: portalPermissionsOf(row.portalPermissions) } : null;
}

export async function deleteClientSession(token: string | undefined): Promise<void> {
  if (!token) return;
  await db.delete(clientSessions).where(eq(clientSessions.id, await sha256(token)));
}

/** Sign a client out everywhere (link reset, portal off). */
export async function deleteClientSessions(clientId: string): Promise<void> {
  await db.delete(clientSessions).where(eq(clientSessions.clientId, clientId));
}

/** Who an access link opens the portal for, or null when the token is unknown or the portal is closed. */
export async function clientForLink(
  token: string
): Promise<{ clientId: string; clientFirstName: string; trainerName: string } | null> {
  if (!token) return null;
  const [row] = await db
    .select({ clientId: clients.id, name: clients.name, trainerName: trainers.name })
    .from(clients)
    .innerJoin(trainers, eq(trainers.id, clients.trainerId))
    .where(and(eq(clients.portalToken, token), portalOpen()))
    .limit(1);
  return row ? { clientId: row.clientId, clientFirstName: firstName(row.name), trainerName: row.trainerName } : null;
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** A fresh access-link secret. */
export const newPortalToken = randomToken;

export type ClientSignInRejection = "unverified" | "not_allowed";

/**
 * Resolve the portal client for a Google profile. Order: the client already
 * linked to this Google `sub` → a portal-enabled client whose email matches
 * and isn't linked yet (then link it). Several email matches (two trainers
 * invited the same person): the most recently enabled wins — a known v1
 * limit; the other trainer can send their access link instead.
 */
export async function claimClient(
  profile: GoogleProfile
): Promise<{ clientId: string } | { rejection: ClientSignInRejection }> {
  if (!profile.emailVerified) return { rejection: "unverified" };
  const first = (where: SQL | undefined) =>
    db
      .select({ id: clients.id })
      .from(clients)
      .innerJoin(trainers, eq(trainers.id, clients.trainerId))
      .where(and(where, portalOpen()))
      .orderBy(desc(clients.portalEnabledAt))
      .limit(1);
  const [linked] = await first(eq(clients.portalGoogleSub, profile.sub));
  if (linked) return { clientId: linked.id };
  const [invited] = await first(
    and(sql`lower(${clients.email}) = ${profile.email.toLowerCase()}`, isNull(clients.portalGoogleSub))
  );
  if (!invited) return { rejection: "not_allowed" };
  await db.update(clients).set({ portalGoogleSub: profile.sub }).where(eq(clients.id, invited.id));
  return { clientId: invited.id };
}
