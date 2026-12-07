import { describe, expect, test } from "bun:test";
import { PLATFORM_CAPABILITIES, capabilitiesOf } from "@pt/shared";
import type { Session } from "./api/auth";
import { platformNav, sessionCan, sessionCapabilities } from "./access";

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
