import { describe, expect, test } from "bun:test";
import type { TrainingGoalDto } from "$lib/api/types";
import { GoalsPage } from "./goalsPage.svelte";

const row = (id: string, name: string, over: Partial<TrainingGoalDto> = {}): TrainingGoalDto => ({ id, name, presetKey: null, archivedAt: null, usedIn: 0, ...over });

async function open() {
  let rows = [row("power", "Power", { presetKey: "power" }), row("run", "Return to running")];
  const page = new GoalsPage({
    trainingGoals: async () => rows,
    createTrainingGoal: async (name) => {
      if (rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) throw new Error(`"${name}" is already a training goal`);
      const made = row(name, name);
      rows = [...rows, made];
      return made;
    },
    patchTrainingGoal: async (id, patch) => {
      const cur = rows.find((r) => r.id === id)!;
      return { ...cur, name: patch.name ?? cur.name, archivedAt: patch.archived ? "2026-12-25T00:00:00Z" : null };
    },
    deleteTrainingGoal: async () => {},
  });
  await page.load();
  return page;
}
const TAKEN = '"power" is already a training goal';

describe("the Training goals page", () => {
  test("adds, renames, archives and deletes", async () => {
    const page = await open();
    page.type("Marathon");
    expect((await page.add())?.name).toBe("Marathon");
    expect([page.newName, page.added]).toEqual(["", "Added Marathon."]);
    await page.patch(page.own[0], { name: "Back to running" });
    await page.patch(page.presets[0], { archived: true });
    expect([page.own.map((g) => g.name), page.presets.length, page.archived.map((g) => g.name)]).toEqual([["Back to running", "Marathon"], 0, ["Power"]]);
    await page.remove(page.own[1]);
    expect(page.own.map((g) => g.name)).toEqual(["Back to running"]);
  });

  test("a refusal stays until the next action works, then goes", async () => {
    const page = await open();
    page.type("power");
    expect(await page.add()).toBeNull();
    expect([page.error, page.newName]).toEqual([TAKEN, "power"]);
    await page.patch(page.own[0], { archived: true });
    expect(page.error).toBeNull();
  });

  test("a refusal goes as soon as the name is edited or cleared, not only on the next save", async () => {
    const page = await open();
    for (const edit of ["power b", ""]) {
      page.type("power");
      await page.add();
      expect(page.error).toBe(TAKEN);
      page.type("power"); // the field reporting the same text is no edit
      expect(page.error).toBe(TAKEN);
      page.type(edit);
      expect(page.error).toBeNull();
    }
  });
});
