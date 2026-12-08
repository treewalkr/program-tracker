import { describe, expect, test } from "bun:test";
import { localDateOf } from "@pt/shared";
import { mockApi } from "./api";

const isoWeekday = () => (new Date().getDay() + 6) % 7 + 1; // 1=Mon … 7=Sun

describe("mockApi cardio", () => {
  test("clients() exposes cl-nat's seeded cardio target", async () => {
    const clients = await mockApi.clients();
    const nat = clients.find((c) => c.id === "cl-nat");
    expect(nat?.cardioTarget).toEqual({ unit: "minutes", value: 180 });
  });

  // runs before the logSession test — only the seeded 35-min run counts
  test("notifications surfaces cardio-behind for a behind client", async () => {
    const feed = await mockApi.notifications();
    const find = () => feed.find((s) => s.id === "cardio-behind:cl-nat");
    // cl-nat: target 180 min, seeded 35-min run today. The week counts from the block start
    // (#9) and Nat's block started 6 days ago, so today is always day 7 of the block week:
    // 35 min is short of the pace on any calendar day.
    expect(find()).toBeDefined();
    expect(find()!.kind).toBe("cardio-behind");
    expect(find()!.title).toBe("Cardio behind weekly target");
    expect(find()!.altHref).toBe("/clients/cl-nat");
  });

  test("notifications raise cardio-behind for a client without a program (F18)", async () => {
    const c = await mockApi.createClient({ name: "ZZ-TEST Runner", email: "zz-runner@example.com", goals: null, limitations: null, sessionsPerWeek: null });
    await mockApi.updateClient(c.id, { cardioTarget: { unit: "sessions", value: 3 } });
    const s = (await mockApi.notifications()).find((x) => x.id === `cardio-behind:${c.id}`);
    if (isoWeekday() >= 4) {
      expect(s).toBeDefined();
      expect(s!.programId).toBeNull();
    } else {
      expect(s).toBeUndefined();
    }
  });

  test("logSession stores a cardio log; sessionLogs returns kind and cardio", async () => {
    const before = await mockApi.sessionLogs("cl-nat");
    expect(before.some((l) => l.kind === "cardio" && l.cardio?.durationMin === 35)).toBe(true);
    expect(before.every((l) => l.kind === "exercises" || l.kind === "cardio")).toBe(true);

    const saved = await mockApi.logSession({
      clientId: "cl-nat",
      programId: "pg-nat-a",
      date: localDateOf(Date.now()),
      kind: "cardio",
      cardio: { modality: "Bike", durationMin: 45, hrZone: 2 },
      sets: [],
    });

    const after = await mockApi.sessionLogs("cl-nat");
    const logged = after.find((l) => l.cardio?.modality === "Bike");
    expect(logged).toBeDefined();
    expect(logged!.kind).toBe("cardio");
    // stored like the API: seconds filled from an old build's minutes
    expect(logged!.cardio).toEqual({ modality: "Bike", durationMin: 45, durationSec: 2700, hrZone: 2 });
    expect(logged!.sets).toEqual([]);
    // the mock state is shared by every test file in the run: leave Nat's week as seeded
    await mockApi.deleteSessionLog(saved.id);
    expect((await mockApi.sessionLogs("cl-nat")).some((l) => l.cardio?.modality === "Bike")).toBe(false);
  });
});
