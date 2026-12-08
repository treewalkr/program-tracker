import { describe, expect, test } from "bun:test";
import type { Session, SessionFeatures } from "./api/auth";
import { aiScreenLoadRedirect, aiScreenRedirect, draftAction, failedDraftAction, featureEntries } from "./featureGates";

const ALL_ON: SessionFeatures = { aiDrafts: true, imports: true, clientPortal: true };
const open = (off: Partial<SessionFeatures> = {}): Session => ({ kind: "open", features: { ...ALL_ON, ...off } });

describe("feature entry points", () => {
  test("every entry shows with every feature on, and with an older API that sends no features", () => {
    expect(featureEntries(open())).toEqual({ aiDraft: true, paste: true, portal: true });
    expect(featureEntries({ kind: "open" })).toEqual({ aiDraft: true, paste: true, portal: true });
  });

  test("each feature off hides only its own entries", () => {
    expect(featureEntries(open({ aiDrafts: false }))).toEqual({ aiDraft: false, paste: true, portal: true });
    expect(featureEntries(open({ imports: false }))).toEqual({ aiDraft: true, paste: false, portal: true });
    expect(featureEntries(open({ clientPortal: false }))).toEqual({ aiDraft: true, paste: true, portal: false });
    expect(featureEntries(open({ aiDrafts: false, imports: false, clientPortal: false }))).toEqual({ aiDraft: false, paste: false, portal: false });
  });

  test("the member page's draft button: a ready draft is always reviewable; starting one needs AI drafts", () => {
    expect(draftAction(true, { draftReady: false, hasProgram: false })).toBe("first");
    expect(draftAction(true, { draftReady: false, hasProgram: true })).toBe("next");
    expect(draftAction(true, { draftReady: true, hasProgram: true })).toBe("review");
    expect(draftAction(false, { draftReady: true, hasProgram: true })).toBe("review");
    expect(draftAction(false, { draftReady: false, hasProgram: true })).toBeNull();
    expect(draftAction(false, { draftReady: false, hasProgram: false })).toBeNull();
  });

  test("a direct visit to an AI-only screen lands on the member's page while AI drafts are off", () => {
    expect(aiScreenRedirect(open(), "c1")).toBeNull();
    expect(aiScreenRedirect(open({ imports: false }), "c1")).toBeNull();
    expect(aiScreenRedirect(open({ aiDrafts: false }), "c1")).toBe("/clients/c1");
  });

  test("Draft chat's load sends a visit to the member's page in the page's language; AI Generate decides on its page", () => {
    const u = (p: string) => new URL(`https://pt.test${p}`);
    const off = open({ aiDrafts: false });
    expect(aiScreenLoadRedirect("chat", off, "c1", u("/en/clients/c1/chat"))).toBe("/en/clients/c1");
    expect(aiScreenLoadRedirect("chat", off, "c1", u("/th/clients/c1/chat"))).toBe("/th/clients/c1");
    expect(aiScreenLoadRedirect("chat", open(), "c1", u("/en/clients/c1/chat"))).toBeNull();
    expect(aiScreenLoadRedirect("generate", off, "c1", u("/en/clients/c1/generate"))).toBeNull();
    expect(aiScreenLoadRedirect("new", off, "c1", u("/en/clients/c1/programs/new"))).toBeNull();
  });

  test("a failed AI draft never offers a new draft with AI writing off: back to the version it revised, else the member", () => {
    const at = (hasParent: boolean, startedHere: boolean) => ({ hasParent, startedHere });
    expect(failedDraftAction(true, at(false, true))).toBe("retry");
    expect(failedDraftAction(true, at(false, false))).toBe("settings");
    expect(failedDraftAction(true, at(true, true))).toBe("previous");
    expect(failedDraftAction(false, at(false, true))).toBe("member");
    expect(failedDraftAction(false, at(false, false))).toBe("member");
    expect(failedDraftAction(false, at(true, false))).toBe("previous");
  });
});
