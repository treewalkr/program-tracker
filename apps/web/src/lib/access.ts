import { PLATFORM_CAPABILITIES, can, type PlatformCapability } from "@pt/shared";
import type { Session } from "./api/auth";

/**
 * What this session may do on the platform — the same capability map as the
 * API (@pt/shared permissions). The API enforces every one; the web only
 * shows or hides by them.
 *
 * - signed in: `/auth/me`'s `capabilities` (none during a live view); an
 *   older API without them → everything for an admin, nothing otherwise
 * - open (AUTH_DISABLED, or the demo): everything, unless the demo picked a
 *   role (`?role=support`, lib/api/mock/scenario)
 * - signed out: nothing
 */
export function sessionCapabilities(session: Session | undefined): readonly PlatformCapability[] {
  if (!session || session.kind === "signedOut") return [];
  if (session.capabilities) return session.capabilities;
  if (session.kind === "open") return PLATFORM_CAPABILITIES;
  return session.trainer.isAdmin ? PLATFORM_CAPABILITIES : [];
}

export const sessionCan = (session: Session | undefined, cap: PlatformCapability): boolean =>
  can(sessionCapabilities(session), cap);

/** One sidebar entry under Platform, and the capability that shows it. */
export type PlatformNavItem = { href: string; label: string; short?: string; icon: "lock" | "users" | "send"; cap: PlatformCapability };

const PLATFORM_NAV: PlatformNavItem[] = [
  { href: "/admin", label: "Trainers", icon: "lock", cap: "trainers.read" },
  { href: "/admin/clients", label: "All members", short: "Members", icon: "users", cap: "platform.settings" },
  { href: "/admin/emails/outbox", label: "Outbox", icon: "send", cap: "platform.settings" },
];

/** The sidebar's Platform entries this session may open; empty = no Platform group. */
export const platformNav = (caps: readonly PlatformCapability[]): PlatformNavItem[] =>
  PLATFORM_NAV.filter((i) => can(caps, i.cap));
