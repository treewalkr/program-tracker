import { describe, expect, test } from "bun:test";
import { PLATFORM_CAPABILITIES, ROLE_CAPABILITIES, can, capabilitiesOf, isPlatformRole } from "./permissions";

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
