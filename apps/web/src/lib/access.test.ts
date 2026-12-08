import { describe, expect, test } from "bun:test";
import { PLATFORM_CAPABILITIES, TEAM_CAPABILITIES, capabilitiesOf, teamCapabilitiesOf } from "@pt/shared";
import type { Session } from "./api/auth";
import { platformNav, sessionCan, sessionCapabilities, sessionTeamCapabilities } from "./access";

const signedIn = (over: Partial<Extract<Session, { kind: "signedIn" }>> = {}, isAdmin = false): Session => ({
  kind: "signedIn",
  trainer: { id: "t1", name: "Kai", email: "kai@x.test", avatarUrl: null, isAdmin },
  ...over,
});

describe("session capabilities", () => {
  test("come from /auth/me when it sends them", () => {
    const support = signedIn({ platformRole: "support", capabilities: capabilitiesOf("support") });
    expect(sessionCapabilities(support)).toEqual(capabilitiesOf("support"));
    expect(sessionCan(support, "feedback.answer")).toBe(true);
    expect(sessionCan(support, "trainers.manage")).toBe(false);
    // a live view: the API sends none
    expect(sessionCapabilities(signedIn({ platformRole: "admin", capabilities: [] }, true))).toEqual([]);
  });

  test("an older API without them: the admin has all, a trainer none", () => {
    expect(sessionCapabilities(signedIn({}, true))).toEqual(PLATFORM_CAPABILITIES);
    expect(sessionCapabilities(signedIn())).toEqual([]);
  });

  test("open sessions are the admin unless the demo picked a role; signed out has none", () => {
    expect(sessionCapabilities({ kind: "open" })).toEqual(PLATFORM_CAPABILITIES);
    expect(sessionCapabilities({ kind: "open", capabilities: capabilitiesOf("support") })).toEqual(capabilitiesOf("support"));
    expect(sessionCapabilities({ kind: "signedOut" })).toEqual([]);
    expect(sessionCapabilities(undefined)).toEqual([]);
  });
});

describe("platform nav", () => {
  const hrefs = (caps: readonly (typeof PLATFORM_CAPABILITIES)[number][]) => platformNav(caps).map((i) => i.href);

  test("the admin sees every Platform page", () => {
    expect(hrefs(PLATFORM_CAPABILITIES)).toEqual(["/admin", "/admin/clients", "/admin/emails/outbox"]);
  });

  test("support sees Trainers only", () => {
    expect(hrefs(capabilitiesOf("support"))).toEqual(["/admin"]);
  });

  test("a trainer sees no Platform group", () => {
    expect(hrefs([])).toEqual([]);
  });
});

describe("team capabilities", () => {
  const coachIn = { id: "w1", name: "Kai's Studio", own: false, role: "coach" as const, capabilities: teamCapabilitiesOf("coach") };

  test("come from the session's workspace, apart from the platform ones", () => {
    const coach = signedIn({ workspace: coachIn });
    expect(sessionTeamCapabilities(coach)).toEqual(teamCapabilitiesOf("coach"));
    expect(sessionCan(coach, "ai.use")).toBe(true);
    expect(sessionCan(coach, "workspace.manage")).toBe(false);
    // the platform list stays as it was: a coach has no platform role
    expect(sessionCapabilities(coach)).toEqual([]);
    expect(sessionCan(coach, "trainers.read")).toBe(false);
  });

  test("an assistant: session logs and assessments, nothing else", () => {
    const assistant = signedIn({ workspace: { ...coachIn, role: "assistant", capabilities: teamCapabilitiesOf("assistant") } });
    expect(sessionTeamCapabilities(assistant)).toEqual(["logs.write", "assessments.write"]);
    for (const cap of ["ai.use", "clients.write", "programs.write", "library.write", "workspace.manage"] as const) expect(sessionCan(assistant, cap)).toBe(false);
  });

  test("an older API (no workspace field) means everything: the person's own account", () => {
    expect(sessionTeamCapabilities(signedIn())).toEqual(TEAM_CAPABILITIES);
    expect(sessionCan(signedIn(), "workspace.manage")).toBe(true);
  });

  test("a team-only person with no team has none; signed out none; open all unless the demo picked a role", () => {
    expect(sessionTeamCapabilities(signedIn({ workspace: null }))).toEqual([]);
    expect(sessionTeamCapabilities({ kind: "signedOut" })).toEqual([]);
    expect(sessionTeamCapabilities({ kind: "open" })).toEqual(TEAM_CAPABILITIES);
    expect(sessionTeamCapabilities({ kind: "open", workspace: coachIn })).toEqual(teamCapabilitiesOf("coach"));
  });
});
