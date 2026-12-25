import { describe, expect, test } from "bun:test";
import { render } from "svelte/server";
import type { TrainingGoalDto } from "$lib/api/types";
import TrainingGoalPicker from "./components/TrainingGoalPicker.svelte";
import { GoalList } from "./goalList.svelte";
import { GoalPicker } from "./goalPicker.svelte";

const goal = (id: string, name: string, over: Partial<TrainingGoalDto> = {}): TrainingGoalDto => ({ id, name, presetKey: null, archivedAt: null, usedIn: 0, ...over });

/** A page with one picker: `server` is what the API holds, `picked` what the page took. */
async function setup(server: TrainingGoalDto[], start: string | null = null) {
  const state = { server, value: start, picked: [] as (string | null)[], creates: [] as string[], refuse: null as Error | null, gate: null as Promise<void> | null };
  const goals = new GoalList({
    trainingGoals: async () => structuredClone(state.server),
    createTrainingGoal: async (name) => {
      state.creates.push(name);
      await state.gate;
      if (state.refuse) throw state.refuse;
      const made = goal(`g-${name}`, name);
      state.server = [...state.server, made];
      return made;
    },
  });
  await goals.ensure();
  const picker = new GoalPicker({ goals: () => goals, value: () => state.value, onchange: (id) => ((state.value = id), state.picked.push(id)) });
  return { state, goals, picker };
}

describe("the training goal picker", () => {
  const server = () => [goal("p", "Power", { presetKey: "power" }), goal("o", "Old one", { archivedAt: "2026-12-01T00:00:00Z" })];

  test("a pick is the page's to take; picking what's there changes nothing", async () => {
    const { state, picker } = await setup(server());
    picker.pick("p");
    picker.pick("p");
    picker.pick(null);
    expect(state.picked).toEqual(["p", null]);
  });

  test("add: the new goal is saved, joins the list and is picked", async () => {
    const { state, goals, picker } = await setup(server());
    await picker.add("Marathon");
    expect(state.creates).toEqual(["Marathon"]);
    expect(goals.list!.map((g) => g.name)).toEqual(["Power", "Old one", "Marathon"]);
    expect(state.picked).toEqual(["g-Marathon"]);
    expect([picker.adding, picker.refusal]).toEqual([null, null]);
  });

  test("add: a taken, archived or too long name is refused before the server is asked; the next pick clears it", async () => {
    const { state, picker } = await setup(server());
    await picker.add("power");
    expect(picker.refusal).toBe("“Power” is already a goal.");
    await picker.add("old ONE");
    expect(picker.refusal).toBe("“Old one” is archived. Restore it under Manage goals.");
    await picker.add("x".repeat(41));
    expect(picker.refusal).toBe("A goal name is at most 40 characters.");
    expect([state.creates, state.picked]).toEqual([[], []]);
    picker.pick("p");
    expect(picker.refusal).toBeNull();
  });

  test("add: the server's refusal is shown, and nothing is picked", async () => {
    const { state, picker } = await setup(server());
    state.refuse = new Error("your role can't do that");
    await picker.add("Marathon");
    expect(picker.refusal).toBe("your role can't do that");
    expect(state.picked).toEqual([]);
    expect(picker.adding).toBeNull();
  });

  test("the field shows the goal, by the program's name for it while the list isn't read; Manage goals only with canAdd", async () => {
    const { goals } = await setup(server());
    const html = (props: Record<string, unknown>) => render(TrainingGoalPicker, { props: { goals, value: "p", onchange: () => {}, ...props } as never }).body;
    expect(html({ canAdd: true })).toContain('href="/training-goals"');
    expect(html({})).not.toContain('href="/training-goals"');
    expect(html({ error: "Not saved" })).toMatch(/role="alert">Not saved</);
    const unread = new GoalList({ trainingGoals: async () => [], createTrainingGoal: async () => goal("x", "x") });
    expect(html({ goals: unread, currentName: "Power" })).toMatch(/<input[^>]*disabled/);
  });
});
