import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { like } from "drizzle-orm";
import { appSettings, db } from "@pt/db";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { flagEnabled, flagKilled, isFlagName, listFlags, setFlag } from "./lib/flags";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select({ key: appSettings.key }).from(appSettings).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping flag DB tests");
}

test("flag names and the env kill switch", () => {
  expect(isFlagName("impersonation")).toBe(true);
  expect(isFlagName("nope")).toBe(false);
  expect(flagKilled("impersonation", { IMPERSONATION: "off" })).toBe(true);
  expect(flagKilled("impersonation", { IMPERSONATION: " OFF " })).toBe(true);
  expect(flagKilled("impersonation", { IMPERSONATION: "on" })).toBe(false);
  expect(flagKilled("impersonation", {})).toBe(false);
  expect(isFlagName("plan_chat")).toBe(true);
  expect(flagKilled("plan_chat", { PLAN_CHAT: "off" })).toBe(true);
  expect(flagKilled("plan_chat", { IMPERSONATION: "off" })).toBe(false);
  expect(flagKilled("impersonation", { PLAN_CHAT: "off" })).toBe(false);
});

describe.skipIf(!dbUp)("flags over app_settings", () => {
  const savedEnv = { IMPERSONATION: process.env.IMPERSONATION, PLAN_CHAT: process.env.PLAN_CHAT };
  const clear = () => db.delete(appSettings).where(like(appSettings.key, "flag:%"));
  afterEach(async () => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await clear();
  });
  afterAll(clear);

  test("off until set; set on, then off again", async () => {
    delete process.env.IMPERSONATION;
    await clear();
    expect(await flagEnabled("impersonation")).toBe(false);
    expect((await listFlags())[0]).toMatchObject({ name: "impersonation", enabled: false, stored: false, updatedAt: null });

    const on = await setFlag("impersonation", true, null);
    expect(on).toMatchObject({ enabled: true, stored: true, killed: false });
    expect(await flagEnabled("impersonation")).toBe(true);

    await setFlag("impersonation", false, null);
    expect(await flagEnabled("impersonation")).toBe(false);
  });

  test("IMPERSONATION=off beats the stored value", async () => {
    await setFlag("impersonation", true, null);
    process.env.IMPERSONATION = "off";
    expect(await flagEnabled("impersonation")).toBe(false);
    expect((await listFlags())[0]).toMatchObject({ enabled: false, stored: true, killed: true });
  });

  test("plan_chat is off by default, and listed after impersonation", async () => {
    delete process.env.PLAN_CHAT;
    await clear();
    expect(await flagEnabled("plan_chat")).toBe(false);
    expect((await listFlags()).map((f) => f.name)).toEqual(["impersonation", "plan_chat"]);
    expect((await listFlags())[1]).toMatchObject({ enabled: false, stored: false, killed: false, updatedAt: null });

    await setFlag("plan_chat", true, null);
    expect(await flagEnabled("plan_chat")).toBe(true);
    // one flag never switches another
    expect(await flagEnabled("impersonation")).toBe(false);
  });

  test("PLAN_CHAT=off beats the stored value", async () => {
    await setFlag("plan_chat", true, null);
    process.env.PLAN_CHAT = "off";
    expect(await flagEnabled("plan_chat")).toBe(false);
    expect((await listFlags())[1]).toMatchObject({ name: "plan_chat", enabled: false, stored: true, killed: true });
    expect(await setFlag("plan_chat", true, null)).toMatchObject({ enabled: false, stored: true, killed: true });
  });
});
