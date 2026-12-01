import { afterEach, describe, expect, test } from "bun:test";
import { mockFlags } from "./scenario";

const q = (s: string) => new URLSearchParams(s);

describe("mockFlags", () => {
  const g = globalThis as { sessionStorage?: unknown };
  afterEach(() => delete g.sessionStorage);

  test("off by default; ?flags=plan_chat switches the plan chat on", () => {
    expect(mockFlags(q(""))).toEqual({ impersonation: false, planChat: false });
    expect(mockFlags(q("flags=plan_chat")).planChat).toBe(true);
    expect(mockFlags(q("flags=other,plan_chat")).planChat).toBe(true);
    expect(mockFlags(q("flags=off")).planChat).toBe(false);
  });

  test("kept for the tab until ?flags=off", () => {
    const store = new Map<string, string>();
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
    expect(mockFlags(q("flags=plan_chat")).planChat).toBe(true);
    expect(mockFlags(q("")).planChat).toBe(true);
    expect(mockFlags(q("flags=off")).planChat).toBe(false);
    expect(mockFlags(q("")).planChat).toBe(false);
  });
});
