import { describe, expect, test } from "bun:test";
import { planStage, planThreadState } from "@pt/shared";
import { mockApi } from "./api";

describe("mockApi planThreads", () => {
  test("the demo members cover a due block and a mid-block one, sorted by name", async () => {
    const rows = await mockApi.planThreads();
    const names = rows.map((r) => r.client.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    const of = (id: string) => rows.find((r) => r.client.id === id)!;
    const [jonas, maya, priya] = [of("cl-jonas"), of("cl-maya"), of("cl-priya")];

    expect(jonas.program).toMatchObject({ name: expect.any(String), status: "active", plannedWeeks: 6, week: 2 });
    expect(planStage(jonas)).toBe("mid");
    expect(planThreadState(jonas).kind).toBe("live");

    expect(maya.program).toMatchObject({ status: "active", plannedWeeks: 6, week: 6 });
    expect(planStage(maya)).toBe("next");
    expect(planThreadState(maya).kind).toBe("due");

    // Priya has only a hand draft: a first block still to plan.
    expect(priya.program?.status).toBe("draft");
    expect(planStage(priya)).toBe("first");
  });

  test("clientId narrows to one row; messages set lastMessageAt and Clear empties it", async () => {
    const [one] = await mockApi.planThreads("cl-jonas");
    expect(one.client.id).toBe("cl-jonas");
    expect(one.lastMessageAt).toBeNull();
    await mockApi.chatTurn({ clientId: "cl-jonas", generationId: null, message: "How did week 1 go?" });
    expect((await mockApi.planThreads("cl-jonas"))[0].lastMessageAt).toEqual(expect.any(String));
    await mockApi.clearChat("cl-jonas");
    expect((await mockApi.planThreads("cl-jonas"))[0].lastMessageAt).toBeNull();
  });
});
