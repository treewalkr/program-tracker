import { describe, expect, mock, test } from "bun:test";

// the Eden client reads SvelteKit env modules; these helpers never call it
mock.module("./treaty", () => ({ client: {} }));
const { planChatModeOf, planChatOn, planChatOnly, safeReturnTo, toLogin } = await import("./auth");
import type { Session, SessionFeatures } from "./auth";
import { featureOn } from "../access";

const u = (s: string) => new URL(s, "https://pt.test");

describe("toLogin", () => {
  test("sign-in in the page's language, returnTo without the prefix", () => {
    expect(toLogin(u("/th/clients/5?tab=log"))).toBe("/th/login?returnTo=%2Fclients%2F5%3Ftab%3Dlog");
    expect(toLogin(u("/en/me/log/5"))).toBe("/en/login?returnTo=%2Fme%2Flog%2F5");
  });

  test("home and the sign-in page itself need no returnTo", () => {
    expect(toLogin(u("/th"))).toBe("/th/login");
    expect(toLogin(u("/en/login?returnTo=%2Fx"))).toBe("/en/login");
  });

  test("an anchor rides along, so an emailed ticket link survives sign-in", () => {
    expect(toLogin(u("/en/feedback#FB-042"))).toBe("/en/login?returnTo=%2Ffeedback%23FB-042");
    // anything but a plain anchor is dropped
    expect(toLogin(u("/en/feedback#x/../y?z"))).toBe("/en/login?returnTo=%2Ffeedback");
  });

  test("load's URL hides its hash: take it from the address bar for the same page", () => {
    const hidden = (s: string) =>
      new Proxy(u(s), {
        get(target, key) {
          if (key === "hash") throw new Error("Cannot access event.url.hash");
          const v = Reflect.get(target, key);
          return typeof v === "function" ? v.bind(target) : v;
        },
      });
    const g = globalThis as { window?: unknown };
    const before = g.window;
    g.window = { location: u("/feedback#FB-042") };
    try {
      expect(toLogin(hidden("/en/feedback"))).toBe("/en/login?returnTo=%2Ffeedback%23FB-042");
      expect(toLogin(hidden("/en/clients"))).toBe("/en/login?returnTo=%2Fclients");
    } finally {
      g.window = before;
    }
  });

  test("an unprefixed page keeps an unprefixed sign-in (the redirect adds one)", () => {
    expect(toLogin(u("/clients"))).toBe("/login?returnTo=%2Fclients");
  });
});

describe("safeReturnTo", () => {
  test("same-app paths only", () => {
    expect(safeReturnTo("/clients")).toBe("/clients");
    expect(safeReturnTo("//evil.test")).toBe("/");
    expect(safeReturnTo("https://evil.test")).toBe("/");
    expect(safeReturnTo(null)).toBe("/");
  });
});

describe("planChatOn", () => {
  const flags = (planChat: boolean) => ({ impersonation: false, planChat });
  const trainer = { id: "t", name: "T", email: "t@x.test", avatarUrl: null, isAdmin: false };
  test("only while the session says the flag is on", () => {
    expect(planChatOn({ kind: "signedIn", trainer, flags: flags(true) })).toBe(true);
    expect(planChatOn({ kind: "signedIn", trainer, flags: flags(false) })).toBe(false);
    expect(planChatOn({ kind: "open", flags: flags(true) })).toBe(true);
    // an older API without flags, the portal's open session, or no session at all
    expect(planChatOn({ kind: "signedIn", trainer })).toBe(false);
    expect(planChatOn({ kind: "open" })).toBe(false);
    expect(planChatOn({ kind: "signedOut" })).toBe(false);
    expect(planChatOn(undefined)).toBe(false);
  });
});

describe("planChatModeOf / planChatOnly", () => {
  const trainer = { id: "t", name: "T", email: "t@x.test", avatarUrl: null, isAdmin: false };
  test("reads the mode; on without one (an older API) is both", () => {
    expect(planChatModeOf({ kind: "open", flags: { impersonation: false, planChat: true, planChatMode: "only" } })).toBe("only");
    expect(planChatModeOf({ kind: "signedIn", trainer, flags: { impersonation: false, planChat: true, planChatMode: "both" } })).toBe("both");
    expect(planChatModeOf({ kind: "signedIn", trainer, flags: { impersonation: false, planChat: true } })).toBe("both");
    expect(planChatModeOf({ kind: "signedIn", trainer, flags: { impersonation: false, planChat: false } })).toBe("off");
    // planChat off wins over a stray mode
    expect(planChatModeOf({ kind: "open", flags: { impersonation: false, planChat: false, planChatMode: "only" } })).toBe("off");
    expect(planChatModeOf({ kind: "signedOut" })).toBe("off");
    expect(planChatModeOf(undefined)).toBe("off");
  });
  test("only in plan chat only", () => {
    expect(planChatOnly({ kind: "open", flags: { impersonation: false, planChat: true, planChatMode: "only" } })).toBe(true);
    expect(planChatOnly({ kind: "open", flags: { impersonation: false, planChat: true, planChatMode: "both" } })).toBe(false);
    expect(planChatOnly(undefined)).toBe(false);
  });
});

describe("per-trainer features on the session", () => {
  const ALL_ON: SessionFeatures = { aiDrafts: true, imports: true, clientPortal: true };
  const open = (features?: Partial<SessionFeatures>): Session => ({
    kind: "open",
    flags: { impersonation: false, planChat: true, planChatMode: "only" },
    features: features && { ...ALL_ON, ...features },
  });

  test("on unless the session says off; an older API without features has everything on", () => {
    expect(featureOn(open(), "imports")).toBe(true);
    expect(featureOn(open({}), "clientPortal")).toBe(true);
    expect(featureOn(open({ imports: false }), "imports")).toBe(false);
    expect(featureOn(open({ imports: false }), "aiDrafts")).toBe(true);
    expect(featureOn({ kind: "signedOut" }, "imports")).toBe(false);
    expect(featureOn(undefined, "imports")).toBe(false);
  });

  test("the plan chat drafts with AI: without AI drafts it falls back to the old builder", () => {
    expect(planChatModeOf(open())).toBe("only");
    expect(planChatOn(open({ aiDrafts: false }))).toBe(false);
    expect(planChatModeOf(open({ aiDrafts: false }))).toBe("off");
  });
});
