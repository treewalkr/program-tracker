import { afterEach, describe, expect, test } from "bun:test";
import { mockAccess, mockFeatures, mockFlags } from "./scenario";

const q = (s: string) => new URLSearchParams(s);

describe("mockFlags", () => {
  const g = globalThis as { sessionStorage?: unknown };
  afterEach(() => delete g.sessionStorage);

  test("off by default; ?flags=plan_chat switches the plan chat on", () => {
    expect(mockFlags(q(""))).toEqual({ impersonation: false, planChat: false, planChatMode: "off" });
    expect(mockFlags(q("flags=plan_chat"))).toEqual({ impersonation: false, planChat: true, planChatMode: "both" });
    expect(mockFlags(q("flags=other,plan_chat")).planChat).toBe(true);
    expect(mockFlags(q("flags=off")).planChat).toBe(false);
  });

  test("?flags=plan_chat_only makes the plan chat replace the old builder", () => {
    expect(mockFlags(q("flags=plan_chat_only"))).toEqual({ impersonation: false, planChat: true, planChatMode: "only" });
    expect(mockFlags(q("flags=plan_chat,plan_chat_only")).planChatMode).toBe("only");
  });

  test("kept for the tab until ?flags=off", () => {
    const store = new Map<string, string>();
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
    expect(mockFlags(q("flags=plan_chat")).planChat).toBe(true);
    expect(mockFlags(q("")).planChat).toBe(true);
    expect(mockFlags(q("flags=off")).planChat).toBe(false);
    expect(mockFlags(q("")).planChat).toBe(false);
    expect(mockFlags(q("flags=plan_chat_only")).planChatMode).toBe("only");
    expect(mockFlags(q("")).planChatMode).toBe("only");
  });
});

describe("mockAccess", () => {
  const g = globalThis as { sessionStorage?: unknown };
  afterEach(() => delete g.sessionStorage);

  test("the demo is the admin unless ?role= picks another", () => {
    expect(mockAccess(q(""))).toEqual({});
    expect(mockAccess(q("role=support"))).toEqual({
      platformRole: "support",
      capabilities: ["trainers.read", "impersonate.view", "feedback.answer"],
    });
    expect(mockAccess(q("role=trainer"))).toEqual({ platformRole: null, capabilities: [] });
    expect(mockAccess(q("role=admin")).capabilities).toContain("roles.manage");
    expect(mockAccess(q("role=owner"))).toEqual({});
  });

  test("kept for the tab until ?role=off", () => {
    const store = new Map<string, string>();
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
    expect(mockAccess(q("role=support")).platformRole).toBe("support");
    expect(mockAccess(q("")).platformRole).toBe("support");
    expect(mockAccess(q("role=off"))).toEqual({});
    expect(mockAccess(q(""))).toEqual({});
  });
});

describe("mockFeatures", () => {
  const g = globalThis as { sessionStorage?: unknown };
  afterEach(() => delete g.sessionStorage);
  const ALL_ON = { aiDrafts: true, imports: true, clientPortal: true };

  test("every feature on by default; ?features=-name turns one off", () => {
    expect(mockFeatures(q(""))).toEqual(ALL_ON);
    expect(mockFeatures(q("features=-imports,-ai_drafts,-client_portal"))).toEqual({ aiDrafts: false, imports: false, clientPortal: false });
    expect(mockFeatures(q("features=-imports"))).toEqual({ ...ALL_ON, imports: false });
    expect(mockFeatures(q("features=imports, -nope ,plan_chat"))).toEqual(ALL_ON);
    expect(mockFeatures(q("features=off"))).toEqual(ALL_ON);
  });

  test("kept for the tab until ?features=off", () => {
    const store = new Map<string, string>();
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
    expect(mockFeatures(q("features=-client_portal")).clientPortal).toBe(false);
    expect(mockFeatures(q("")).clientPortal).toBe(false);
    expect(mockFeatures(q("features=off")).clientPortal).toBe(true);
    expect(mockFeatures(q(""))).toEqual(ALL_ON);
  });
});
