import { afterEach, describe, expect, test } from "bun:test";
import { mockFlags } from "./scenario";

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
