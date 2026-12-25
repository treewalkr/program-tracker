import { describe, expect, test } from "bun:test";
import { localDateOf } from "@pt/shared";
import { mockApi } from "./api";

/** Maya's seeded program (pg-maya-a) has logged weeks 1–5; week 5 is the latest. */
describe("mockApi client messages", () => {
  test("generate → approve(text) → finalText; reject flips status; list newest-first", async () => {
    const gen = await mockApi.generateClientMessage({
      clientId: "cl-maya",
      programId: "pg-maya-a",
      week: 5,
    });
    expect(gen.status).toBe("validated");
    expect(gen.draft).not.toBeNull();
    expect(gen.draft!.message.length).toBeGreaterThan(0);
    expect(gen.draft!.message.length).toBeLessThanOrEqual(1200);
    expect(gen.stats).not.toBeNull();
    expect(gen.stats!.week).toBe(5);
    expect(gen.week).toBe(5);
    expect(gen.finalText).toBeNull();

    const approved = await mockApi.approveClientMessage(gen.id, `  Nice work this week!  `);
    expect(approved.status).toBe("approved");
    expect(approved.finalText).toBe("Nice work this week!");

    // approve-as-is on a second draft: finalText === draft.message
    const second = await mockApi.generateClientMessage({
      clientId: "cl-maya",
      programId: "pg-maya-a",
      week: 5,
    });
    const asIs = await mockApi.approveClientMessage(second.id);
    expect(asIs.finalText).toBe(second.draft!.message);

    const rejected = await mockApi.rejectClientMessage(second.id);
    // reject mirrors the API: no status guard, flips to rejected
    expect(rejected.status).toBe("rejected");

    const list = await mockApi.clientMessages("cl-maya");
    expect(list.length).toBe(2);
    expect(new Date(list[0].createdAt).getTime()).toBeGreaterThanOrEqual(
      new Date(list[1].createdAt).getTime()
    );

    const one = await mockApi.clientMessage(gen.id);
    expect(one.id).toBe(gen.id);
    expect(one.status).toBe("approved");
  });

  test("a week whose only session was skipped whole has nothing to write about (as the API says)", async () => {
    const p = await mockApi.program("pg-maya-a");
    const target = p.weeks[5].sessions.find((x) => x.kind === "exercises")!;
    const ask = () => mockApi.generateClientMessage({ clientId: "cl-maya", programId: p.id, week: 6 });
    await expect(ask()).rejects.toThrow("no logged sessions");
    const saved = await mockApi.logSession({
      clientId: "cl-maya",
      programId: p.id,
      programSessionId: target.id,
      date: localDateOf(Date.now()),
      kind: "exercises",
      sets: [],
      flags: target.exercises.map((e) => ({ programExerciseId: e.id, exerciseId: e.exerciseId, kind: "skipped" })),
    } as never);
    try {
      await expect(ask()).rejects.toThrow("no logged sessions");
    } finally {
      await mockApi.deleteSessionLog(saved.id);
    }
  });

  test("mirrors the API guard contract", async () => {
    expect(
      mockApi.generateClientMessage({
        clientId: "cl-maya",
        programId: "pg-maya-a",
        // Block weeks anchor on the first log (42 days ago), so weeks 1–6 are logged.
        week: 7,
      })
    ).rejects.toThrow("week 7 has no logged sessions");

    expect(
      mockApi.generateClientMessage({
        clientId: "cl-maya",
        programId: "missing",
        week: 5,
      })
    ).rejects.toThrow("program not found");

    expect(
      mockApi.generateClientMessage({
        clientId: "missing",
        programId: "pg-maya-a",
        week: 5,
      })
    ).rejects.toThrow("Member not found.");
  });
});
