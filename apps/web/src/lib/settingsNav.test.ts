import { describe, expect, test } from "bun:test";
import type { Session } from "$lib/api/auth";
import { capabilitiesOf } from "@pt/shared";
import { activeSection, canOpenWorkspaceSettings, isAdminSession, settingsGroups, settingsGroupsFor, teamPageOn } from "./settingsNav";

const trainer = (isAdmin: boolean): Session =>
  ({ kind: "signedIn", trainer: { id: "t1", name: "Kai", email: "kai@x.test", avatarUrl: null, isAdmin } }) as Session;

describe("settings nav", () => {
  test("admins and open (auth disabled) sessions count as admin", () => {
    expect(isAdminSession(trainer(true))).toBe(true);
    expect(isAdminSession({ kind: "open" })).toBe(true);
    expect(isAdminSession(trainer(false))).toBe(false);
    expect(isAdminSession({ kind: "signedOut" })).toBe(false);
  });

  test("the workspace group is admin-only", () => {
    const hrefs = (admin: boolean) => settingsGroups(admin).flatMap((g) => g.items.map((s) => s.href));
    const workspace = ["/settings/ai", "/settings/email-templates"];
    expect(settingsGroups(false).map((g) => g.label)).toEqual(["You", null]);
    for (const href of workspace) expect(hrefs(false)).not.toContain(href);
    expect(settingsGroups(true).map((g) => g.label)).toEqual(["You", "Workspace", null]);
    for (const href of workspace) expect(hrefs(true)).toContain(href);
  });

  test("the active section follows the path, trailing slash or not", () => {
    const groups = settingsGroups(true);
    expect(activeSection(groups, "/settings").label).toBe("Appearance");
    expect(activeSection(groups, "/settings/notifications/").label).toBe("Notifications");
    expect(activeSection(groups, "/settings/email-templates").label).toBe("Email templates");
    expect(activeSection(groups, "/settings/nope").label).toBe("Appearance");
  });
});

describe("settings nav by capability", () => {
  const hrefs = (s: Session) => settingsGroupsFor(s).flatMap((g) => g.items.map((i) => i.href));
  const workspace = ["/settings/ai", "/settings/features", "/settings/email-templates"];

  test("support has no Workspace group and can't open its pages", () => {
    const support: Session = { kind: "open", platformRole: "support", capabilities: capabilitiesOf("support") };
    expect(settingsGroupsFor(support).map((g) => g.label)).toEqual(["You", null]);
    for (const href of workspace) expect(hrefs(support)).not.toContain(href);
    expect(canOpenWorkspaceSettings(support)).toBe(false);
    expect(isAdminSession(support)).toBe(false);
  });

  test("a DB admin (capabilities from /auth/me) sees the whole Workspace group", () => {
    const admin: Session = {
      kind: "signedIn",
      trainer: { id: "t2", name: "Dee", email: "dee@x.test", avatarUrl: null, isAdmin: true },
      platformRole: "admin",
      capabilities: capabilitiesOf("admin"),
    };
    for (const href of workspace) expect(hrefs(admin)).toContain(href);
    expect(canOpenWorkspaceSettings(admin)).toBe(true);
  });

  test("each Workspace page shows only with its own capability", () => {
    const only = (cap: Parameters<typeof settingsGroups>[0]) => settingsGroups(cap).flatMap((g) => g.items.map((i) => i.href));
    expect(only(["flags.manage"])).toContain("/settings/features");
    expect(only(["flags.manage"])).not.toContain("/settings/ai");
    expect(only(["feedback.manage"])).toContain("/settings/ai");
    expect(only(["platform.settings"])).toContain("/settings/email-templates");
  });
});

describe("Settings → Team (teams 4c)", () => {
  const hrefs = (s: Session) => settingsGroupsFor(s).flatMap((g) => g.items.map((i) => i.href));
  const signedIn = (extra: Partial<Extract<Session, { kind: "signedIn" }>>): Session => ({ ...trainer(false), ...extra }) as Session;

  test("shows only with teams on and the session in a team", () => {
    expect(hrefs(signedIn({ flags: { teams: true }, inTeam: true }))).toContain("/settings/team");
    expect(teamPageOn(signedIn({ flags: { teams: true }, inTeam: true }))).toBe(true);
  });

  test("a solo trainer, or teams off, keeps the rail as it was", () => {
    for (const s of [
      trainer(false),
      signedIn({ flags: { teams: true }, inTeam: false }),
      signedIn({ flags: { teams: false }, inTeam: true }),
      { kind: "signedOut" } as Session,
    ]) {
      expect(hrefs(s)).not.toContain("/settings/team");
      expect(teamPageOn(s)).toBe(false);
    }
  });
});
