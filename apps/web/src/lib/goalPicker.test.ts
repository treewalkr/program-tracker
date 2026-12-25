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

  test("a pick or another add while one is being saved wins, whichever answers last", async () => {
    const { state, goals, picker } = await setup(server());
    let release = () => {};
    state.gate = new Promise<void>((r) => (release = r));
    const slow = picker.add("Marathon");
    expect(picker.adding).toBe("Marathon");
    picker.pick("p");
    expect(picker.adding).toBeNull();
    release();
    await slow;
    // saved and in the list, but the trainer had picked Power since
    expect([state.value, goals.nameOf("g-Marathon")]).toEqual(["p", "Marathon"]);

    state.gate = new Promise<void>((r) => (release = r));
    const older = picker.add("Triathlon");
    state.gate = null;
    await picker.add("Wedding");
    release();
    await older;
    expect([state.value, goals.nameOf("g-Triathlon")]).toEqual(["g-Wedding", "Triathlon"]);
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

/** A tab the test can leave and come back to. */
function tab() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const seen = (v: string) => ((doc.visibilityState = v), doc.dispatchEvent(new Event("visibilitychange")));
  return { win, doc, hide: () => seen("hidden"), show: () => seen("visible"), blur: () => win.dispatchEvent(new Event("blur")), focus: () => win.dispatchEvent(new Event("focus")) };
}

describe("goals changed somewhere else", () => {
  const OLD = "“Old one” is archived. Restore it under Manage goals.";
  const server = () => [goal("p", "Power", { presetKey: "power" }), goal("o", "Old one", { archivedAt: "2026-12-01T00:00:00Z" })];
  const settle = () => Bun.sleep(5);

  test("an archived goal restored in another tab: back here it can be picked, and the refusal is gone", async () => {
    const { state, goals, picker } = await setup(server());
    const t = tab();
    const stop = goals.watch(t.win, t.doc);
    await picker.add("old one");
    expect(picker.refusal).toBe(OLD);
    t.hide();
    state.server = state.server.map((g) => ({ ...g, archivedAt: null }));
    await settle();
    expect(picker.refusal).toBe(OLD);
    t.show();
    await settle();
    expect(goals.list!.find((g) => g.id === "o")!.archivedAt).toBeNull();
    expect(picker.refusal).toBeNull();
    stop();
    state.server = [];
    t.hide();
    t.show();
    await settle();
    expect(goals.list).toHaveLength(2);
  });

  test("one read per return; none for a page just opened, or one that never needed the goals", async () => {
    let reads = 0;
    const goals = new GoalList({ trainingGoals: async () => (reads++, []), createTrainingGoal: async () => goal("x", "x") });
    const t = tab();
    goals.watch(t.win, t.doc);
    t.blur();
    t.focus();
    await settle();
    expect(reads).toBe(0);
    const first = goals.ensure();
    t.focus();
    t.show();
    await first;
    expect(reads).toBe(1);
    // a tab switch fires both pairs of events; two windows side by side only blur and focus
    for (const leaveAndReturn of [() => (t.blur(), t.hide(), t.show(), t.focus()), () => (t.blur(), t.focus())]) {
      const before = reads;
      leaveAndReturn();
      await settle();
      expect(reads).toBe(before + 1);
    }
  });

  test("a re-read that fails keeps the list; one that crosses an add doesn't lose it", async () => {
    const { goals } = await setup(server());
    const read = goals.refresh();
    await goals.add("Marathon");
    await read;
    expect(goals.list!.map((g) => g.name)).toEqual(["Power", "Old one", "Marathon"]);
    const kept = goals.list;
    const failing = new GoalList({ trainingGoals: async () => Promise.reject(new Error("502")), createTrainingGoal: async () => goal("x", "x") });
    failing.list = kept;
    await failing.refresh();
    expect(failing.list).toHaveLength(3);
  });

  test("adding a name another tab added first picks that goal; one archived there is refused", async () => {
    const { state, goals, picker } = await setup(server());
    state.server = [...state.server, goal("m", "Marathon")];
    state.refuse = Object.assign(new Error('"marathon" is already a training goal'), { status: 409 });
    await picker.add("marathon");
    expect([state.picked, picker.refusal]).toEqual([["m"], null]);
    expect(goals.nameOf("m")).toBe("Marathon");
    state.server = [...state.server, goal("w", "Wedding", { archivedAt: "2026-12-01T00:00:00Z" })];
    await picker.add("wedding");
    expect(state.creates).toEqual(["marathon", "wedding"]);
    expect(state.picked).toEqual(["m"]);
    expect(picker.refusal).toBe("“Wedding” is archived. Restore it under Manage goals.");
  });
});
