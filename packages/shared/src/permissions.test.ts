import { describe, expect, test } from "bun:test";
import {
  PLATFORM_CAPABILITIES,
  ROLE_CAPABILITIES,
  TEAM_CAPABILITIES,
  TEAM_ROLE_CAPABILITIES,
  can,
  capabilitiesOf,
  isMemberRole,
  isPlatformRole,
  isTeamCapability,
  isTeamRole,
  teamCapabilitiesOf,
} from "./permissions";

describe("platform permissions", () => {
  test("admin has every capability", () => {
    expect(capabilitiesOf("admin")).toEqual([...PLATFORM_CAPABILITIES]);
  });

  test("support answers feedback, reads trainers and views read-only — nothing else", () => {
    expect(capabilitiesOf("support").sort()).toEqual(["feedback.answer", "impersonate.view", "trainers.read"]);
    for (const cap of ["trainers.manage", "impersonate.edit", "feedback.manage", "flags.manage", "platform.settings", "roles.manage"] as const) {
      expect(can(capabilitiesOf("support"), cap)).toBe(false);
    }
  });

  test("no role, or an unknown one, has none", () => {
    expect(capabilitiesOf(null)).toEqual([]);
    expect(capabilitiesOf(undefined)).toEqual([]);
    expect(capabilitiesOf("owner")).toEqual([]);
    expect(can(null, "trainers.read")).toBe(false);
    expect(isPlatformRole("owner")).toBe(false);
    expect(isPlatformRole("support")).toBe(true);
  });

  test("every role's capabilities are known ones", () => {
    for (const caps of Object.values(ROLE_CAPABILITIES)) {
      for (const c of caps) expect(PLATFORM_CAPABILITIES).toContain(c);
    }
  });

  test("capabilitiesOf returns a copy", () => {
    const caps = capabilitiesOf("support");
    caps.push("roles.manage");
    expect(can(capabilitiesOf("support"), "roles.manage")).toBe(false);
  });
});

describe("team permissions", () => {
  test("the owner holds every team capability", () => {
    expect(teamCapabilitiesOf("owner")).toEqual([...TEAM_CAPABILITIES]);
  });

  test("the role map is exactly owner ⊇ coach ⊇ assistant", () => {
    const owner = new Set(teamCapabilitiesOf("owner"));
    const coach = teamCapabilitiesOf("coach");
    const assistant = teamCapabilitiesOf("assistant");
    for (const c of coach) expect(owner.has(c)).toBe(true);
    for (const c of assistant) expect(coach).toContain(c);
    expect(owner.size).toBeGreaterThan(coach.length);
    expect(coach.length).toBeGreaterThan(assistant.length);
  });

  test("a coach does everything but manage the account; an assistant logs and assesses", () => {
    expect(can(teamCapabilitiesOf("coach"), "workspace.manage")).toBe(false);
    expect(can(teamCapabilitiesOf("coach"), "ai.use")).toBe(true);
    expect(teamCapabilitiesOf("assistant").sort()).toEqual(["assessments.write", "logs.write"]);
  });

  test("an unknown role has none and is not a role", () => {
    expect(teamCapabilitiesOf("admin")).toEqual([]);
    expect(teamCapabilitiesOf(null)).toEqual([]);
    expect(isTeamRole("admin")).toBe(false);
    expect(isMemberRole("owner")).toBe(false);
    expect(isMemberRole("coach")).toBe(true);
  });

  test("the two families never share a name", () => {
    for (const c of TEAM_CAPABILITIES) expect(PLATFORM_CAPABILITIES as readonly string[]).not.toContain(c);
    expect(isTeamCapability("trainers.read")).toBe(false);
    expect(isTeamCapability("ai.use")).toBe(true);
  });

  test("every role's capabilities are known ones", () => {
    for (const caps of Object.values(TEAM_ROLE_CAPABILITIES)) for (const c of caps) expect(TEAM_CAPABILITIES).toContain(c);
  });
});
