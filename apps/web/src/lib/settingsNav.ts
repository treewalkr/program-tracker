import type { IconName } from "./ui/Icon.svelte";
import type { Session } from "./api/auth";
import { PLATFORM_CAPABILITIES, TEAM_CAPABILITIES, can, type PlatformCapability, type TeamCapability } from "@pt/shared";
import { sessionCan, sessionCapabilities, sessionTeamCapabilities } from "./access";

/**
 * One settings page: its rail entry and the line under the Settings title; `cap` = the platform
 * capability that shows it, `team` = the team one (account settings, which a team's coach can't change).
 */
export type SettingsSection = {
  href: string;
  label: string;
  icon: IconName;
  sub: string;
  cap?: PlatformCapability;
  team?: TeamCapability;
  /** Shown only while the session works in a team (teams on): Settings → Team. */
  inTeam?: true;
};
/** A rail group; `label: null` is the unlabelled foot (About). */
export type SettingsGroup = { label: string | null; note?: string; items: SettingsSection[] };

const YOU: SettingsGroup = {
  label: "You",
  items: [
    { href: "/settings", label: "Appearance", icon: "sun", sub: "Light or dark, and the palette for each" },
    {
      href: "/settings/notifications",
      label: "Notifications",
      icon: "bell",
      sub: "Which feedback emails you get, and tickets you've muted",
    },
    // the account's rule, not the person's: only whoever manages the account (the owner) sees it
    {
      href: "/settings/coaching",
      label: "Coaching",
      icon: "trending",
      sub: "What a deload week does for every member",
      team: "workspace.manage",
    },
    { href: "/settings/units", label: "Units", icon: "swap", sub: "kg or lb, km or mi — what you see and type" },
    // teams on and working in one: the owner manages it, a member can leave it
    { href: "/settings/team", label: "Team", icon: "users", sub: "Who works in this team and what each of them can do", inTeam: true },
  ],
};

/** Workspace-wide settings; each shows with its capability (admins have them all), and the API enforces it too. */
const WORKSPACE: SettingsGroup = {
  label: "Workspace",
  note: "Admin",
  items: [
    {
      href: "/settings/ai",
      label: "AI answers",
      icon: "sparkle",
      sub: "How the feedback agent replies, and what the AI log has collected",
      cap: "feedback.manage",
    },
    {
      href: "/settings/features",
      label: "Features",
      icon: "flag",
      sub: "Switch whole features on or off for everyone",
      cap: "flags.manage",
    },
    {
      href: "/settings/email-templates",
      label: "Email templates",
      icon: "mail",
      sub: "What each email says and when it sends, rendered by the live templates with sample data",
      cap: "platform.settings",
    },
  ],
};

const ABOUT: SettingsGroup = {
  label: null,
  items: [{ href: "/settings/about", label: "About", icon: "pulse", sub: "This app's version and its API" }],
};

/** A full platform admin: AUTH_DISABLED ("open") runs as admin server-side too, unless the demo picked a role. */
export function isAdminSession(session: Session): boolean {
  return sessionCan(session, "roles.manage");
}

/** Whether any workspace setting is this session's to open (the (admin) settings gate). */
export const canOpenWorkspaceSettings = (session: Session): boolean =>
  WORKSPACE.items.some((s) => !s.cap || sessionCan(session, s.cap));

/**
 * The rail's groups. Trainers see their own settings (account ones only with their team
 * capability: `team`, every one by default); the Workspace group shows the pages the session's
 * platform capabilities open (`true` = all, `false` = none).
 */
export function settingsGroups(
  access: boolean | readonly PlatformCapability[],
  team: readonly TeamCapability[] = TEAM_CAPABILITIES,
  inTeam = false,
): SettingsGroup[] {
  const caps = access === true ? PLATFORM_CAPABILITIES : access === false ? [] : access;
  const items = WORKSPACE.items.filter((s) => !s.cap || can(caps, s.cap));
  const you = { ...YOU, items: YOU.items.filter((s) => (!s.team || can(team, s.team)) && (!s.inTeam || inTeam)) };
  return [you, ...(items.length ? [{ ...WORKSPACE, items }] : []), ABOUT];
}

/** Settings → Team shows: teams are on and this session works in a team (its owner's, or one they're in). */
export const teamPageOn = (session: Session | undefined): boolean =>
  !!session && session.kind !== "signedOut" && session.flags?.teams === true && session.inTeam === true;

/** The rail's groups for a session. */
export const settingsGroupsFor = (session: Session): SettingsGroup[] =>
  settingsGroups(sessionCapabilities(session), sessionTeamCapabilities(session), teamPageOn(session));

/** The section the path is on; unknown paths fall back to the first one. */
export function activeSection(groups: SettingsGroup[], pathname: string): SettingsSection {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const all = groups.flatMap((g) => g.items);
  return all.find((s) => s.href === path) ?? all[0];
}
