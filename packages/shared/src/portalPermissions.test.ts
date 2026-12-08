import { describe, expect, test } from "bun:test";
import { DEFAULT_PORTAL_PERMISSIONS, PORTAL_PERMISSIONS, PortalPermissions, isPortalPermission, portalPermissionsOf } from "./portalPermissions";

describe("portal permissions", () => {
  test("three permissions, all on by default", () => {
    expect([...PORTAL_PERMISSIONS]).toEqual(["log", "nextWeek", "history"]);
    expect(DEFAULT_PORTAL_PERMISSIONS).toEqual({ log: true, nextWeek: true, history: true });
  });

  test("null (every client until a trainer changes something) is everything on", () => {
    expect(portalPermissionsOf(null)).toEqual({ log: true, nextWeek: true, history: true });
    expect(portalPermissionsOf(undefined)).toEqual({ log: true, nextWeek: true, history: true });
  });

  test("a stored partial object leaves the others on", () => {
    expect(portalPermissionsOf({ log: false })).toEqual({ log: false, nextWeek: true, history: true });
    expect(portalPermissionsOf({ history: false, nextWeek: false })).toEqual({ log: true, nextWeek: false, history: false });
  });

  test("odd stored values fall back to the default, never throw", () => {
    expect(portalPermissionsOf({ log: "no", extra: false })).toEqual({ log: true, nextWeek: true, history: true });
    expect(portalPermissionsOf([false])).toEqual({ log: true, nextWeek: true, history: true });
    expect(portalPermissionsOf("log")).toEqual({ log: true, nextWeek: true, history: true });
  });

  test("the merge never hands back the shared defaults object", () => {
    const a = portalPermissionsOf(null);
    a.log = false;
    expect(portalPermissionsOf(null).log).toBe(true);
  });

  test("a change is any subset of booleans, nothing else", () => {
    expect(PortalPermissions.safeParse({ log: false }).success).toBe(true);
    expect(PortalPermissions.safeParse({}).success).toBe(true);
    expect(PortalPermissions.safeParse({ log: "off" }).success).toBe(false);
    expect(PortalPermissions.safeParse({ message: true }).success).toBe(false);
    expect(PortalPermissions.safeParse(null).success).toBe(false);
  });

  test("isPortalPermission", () => {
    expect(isPortalPermission("history")).toBe(true);
    expect(isPortalPermission("message")).toBe(false);
  });
});
