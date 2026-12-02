import { describe, expect, test } from "bun:test";
import type { ProviderDto } from "$lib/api/types";
import { draftPick, memberPick, type ModelPick } from "./modelPick";

const providers: ProviderDto[] = [
  { id: "mock", label: "Mock", model: "mock", models: ["mock"], configured: true },
  { id: "deepseek", label: "DeepSeek", model: "deepseek-pro", models: ["deepseek-pro", "deepseek-flash"], configured: true, effortLevels: ["low", "high"], defaultEffort: "high" },
];
const own: ModelPick = { providerId: "mock", model: "", effort: "" };
const flash = { id: "g-maya", providerId: "deepseek", model: "deepseek-flash", effort: "low" };

describe("draftPick", () => {
  test("the model a draft was written with, as the menu holds it", () => {
    expect(draftPick(flash, providers)).toEqual({ providerId: "deepseek", model: "deepseek-flash", effort: "low" });
    // The provider's default model and an unknown effort read as "" (the default).
    expect(draftPick({ providerId: "deepseek", model: "deepseek-pro", effort: "max" }, providers)).toEqual({ providerId: "deepseek", model: "", effort: "" });
    expect(draftPick({ providerId: "gone", model: "x", effort: null }, providers)).toBeNull();
  });
});

describe("memberPick", () => {
  test("no draft under review: the trainer's own pick", () => {
    expect(memberPick(null, own, new Map(), providers)).toEqual({ pick: own });
  });

  test("a draft not followed yet: its model, recorded as followed", () => {
    expect(memberPick(flash, own, new Map(), providers)).toEqual({ pick: draftPick(flash, providers), follow: { id: "g-maya", pick: draftPick(flash, providers) } });
  });

  test("a draft followed once keeps that pick; one the trainer re-picked on shows the trainer's", () => {
    const followed = new Map<string, ModelPick | null>([["g-maya", draftPick(flash, providers)]]);
    expect(memberPick(flash, own, followed, providers)).toEqual({ pick: draftPick(flash, providers) });
    followed.set("g-maya", null);
    expect(memberPick(flash, own, followed, providers)).toEqual({ pick: own });
  });

  test("a draft whose provider is gone: the trainer's own pick, and it isn't followed again", () => {
    const d = { id: "g-old", providerId: "gone", model: "x", effort: null };
    expect(memberPick(d, own, new Map(), providers)).toEqual({ pick: own, follow: { id: "g-old", pick: null } });
  });

  test("pick Mock on Maya's DeepSeek draft, visit Ploy, come back: Mock both times", () => {
    const followed = new Map<string, ModelPick | null>();
    let mine = own;
    // Maya's chat opens: the pickers follow her draft.
    const maya = memberPick(flash, mine, followed, providers);
    if (maya.follow) followed.set(maya.follow.id, maya.follow.pick);
    expect(maya.pick.model).toBe("deepseek-flash");
    // The trainer picks Mock: their own pick, and the draft is theirs to pick for from now on.
    mine = { providerId: "mock", model: "", effort: "" };
    followed.set("g-maya", null);
    expect(memberPick(null, mine, followed, providers).pick).toEqual(mine); // Ploy, no draft
    expect(memberPick(flash, mine, followed, providers).pick).toEqual(mine); // back to Maya
  });
});
