import { expect, test } from "bun:test";
import { openSealedLog, sealLog } from "./lib/log-restore";
import type { ReplacedLog } from "./lib/log-service";

const at = new Date("2026-12-21T09:30:00.000Z");
const log = { id: "l1", loggedBy: "client", durationMin: 52, createdAt: at, reviewedAt: null, sets: [{ id: "s1", reps: 5, asPlanned: true, createdAt: at }] } as unknown as ReplacedLog;
const now = Date.parse("2026-12-21T10:00:00.000Z");

test("a sealed log opens as it was, timestamps included", () => {
  expect(openSealedLog("t1", sealLog("t1", log, now), now + 10_000)).toEqual(log);
});

test("another account's, a changed or a cut one doesn't open", () => {
  const sealed = sealLog("t1", log, now);
  const [payload, mac] = sealed.split(".");
  expect(openSealedLog("t2", sealed, now)).toBeNull();
  const changed = Buffer.from(Buffer.from(payload, "base64url").toString().replace("52", "53")).toString("base64url");
  for (const s of [`${changed}.${mac}`, payload, `${payload}.`, `${payload}.${mac.slice(0, 10)}`, `${sealed}.x`, ""]) expect(openSealedLog("t1", s, now)).toBeNull();
});

test("it lasts five minutes", () => {
  const sealed = sealLog("t1", log, now);
  expect(openSealedLog("t1", sealed, now + 4 * 60_000)?.id).toBe("l1");
  expect(openSealedLog("t1", sealed, now + 6 * 60_000)).toBeNull();
});
