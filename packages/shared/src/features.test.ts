import { describe, expect, test } from "bun:test";
import {
  FEATURE_DEFAULTS,
  FEATURE_VALUES,
  TRAINER_FEATURES,
  featureGlobals,
  featureKilled,
  featureOn,
  isFeatureValue,
  isTrainerFeature,
  resolveFeature,
  resolveFeatures,
} from "./features";

describe("trainer features", () => {
  test("the three new features default on; plan chat's global is its flag", () => {
    expect(FEATURE_DEFAULTS).toEqual({ ai_drafts: "on", imports: "on", client_portal: "on" });
    expect(featureGlobals("off")).toEqual({ plan_chat: "off", ai_drafts: "on", imports: "on", client_portal: "on" });
    for (const f of TRAINER_FEATURES) expect(FEATURE_VALUES[f][0]).toBe("off");
  });

  test("no override and no kill: the global value, so nothing changes until an override is saved", () => {
    expect(resolveFeatures({ overrides: {}, globals: featureGlobals("both"), env: {} })).toEqual(featureGlobals("both"));
    expect(resolveFeatures({ overrides: {}, globals: featureGlobals("off"), env: {} })).toEqual(featureGlobals("off"));
  });

  test("an override beats the global, either way", () => {
    expect(resolveFeature("imports", { killed: false, override: "off", global: "on" })).toBe("off");
    // the plan chat pilot: off for everyone, on for one trainer
    expect(resolveFeature("plan_chat", { killed: false, override: "both", global: "off" })).toBe("both");
    expect(resolveFeature("plan_chat", { killed: false, override: null, global: "only" })).toBe("only");
  });

  test("the env kill switch beats an override", () => {
    expect(resolveFeature("plan_chat", { killed: true, override: "only", global: "both" })).toBe("off");
    const r = resolveFeatures({ overrides: { ai_drafts: "on", plan_chat: "both" }, globals: featureGlobals("both"), env: { AI_DRAFTS: " OFF ", PLAN_CHAT: "off" } });
    expect(r).toEqual({ plan_chat: "off", ai_drafts: "off", imports: "on", client_portal: "on" });
  });

  test("an unknown stored override counts as inherit", () => {
    expect(resolveFeature("imports", { killed: false, override: "both", global: "on" })).toBe("on");
    expect(resolveFeatures({ overrides: { client_portal: "maybe" }, globals: featureGlobals("off"), env: {} }).client_portal).toBe("on");
  });

  test("helpers", () => {
    expect(featureKilled("client_portal", { CLIENT_PORTAL: "off" })).toBe(true);
    expect(featureKilled("client_portal", { CLIENT_PORTAL: "on" })).toBe(false);
    expect(featureOn("only")).toBe(true);
    expect(featureOn("off")).toBe(false);
    expect(featureOn(null)).toBe(false);
    expect(isTrainerFeature("impersonation")).toBe(false);
    expect(isTrainerFeature("imports")).toBe(true);
    expect(isFeatureValue("imports", "both")).toBe(false);
    expect(isFeatureValue("plan_chat", "both")).toBe(true);
  });
});
