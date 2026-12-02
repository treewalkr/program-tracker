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
  test("no draft under review: the pick stays", () => {
    expect(memberPick(null, own, new Map(), providers)).toEqual({ pick: own });
  });

  test("a draft not followed yet: its model, recorded as followed", () => {
    expect(memberPick(flash, own, new Map(), providers)).toEqual({ pick: draftPick(flash, providers), follow: { id: "g-maya", pick: draftPick(flash, providers) } });
  });
});
