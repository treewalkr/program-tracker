import { beforeEach, describe, expect, test } from "bun:test";
import type { ProgramDto, TrainingGoalDto } from "$lib/api/types";
import { GoalList } from "./goalList.svelte";
import { GoalSave } from "./goalSave.svelte";

/** The one goal save the program page and the plan chat's panel share. */

const row = (id: string, name: string): TrainingGoalDto => ({ id, name, presetKey: null, archivedAt: null, usedIn: 0 });
const ROWS = [row("a", "Power"), row("b", "Balance"), row("c", "Fat loss")];
const nameOf = (id: string | null) => ROWS.find((r) => r.id === id)?.name ?? null;

let program: ProgramDto;
let calls: (string | null)[];
let saved: (string | null)[];
let answers: (() => Promise<void> | void)[];
let save: GoalSave;

beforeEach(async () => {
  program = { id: "p1", goalId: "a", goalName: "Power", version: 3, weeks: [] } as unknown as ProgramDto;
  calls = [];
  saved = [];
  answers = [];
  const goals = new GoalList({ trainingGoals: async () => ROWS, createTrainingGoal: async (name) => row(name, name) });
  await goals.ensure();
  save = new GoalSave({
    goals,
    program: () => program,
    onsaved: (p) => saved.push(p.goalId),
    api: {
      saveProgramGoal: async (id, goalId) => {
        calls.push(goalId);
        await answers.shift()?.();
        return { id, goalId, goalName: nameOf(goalId), version: 3, weeks: [] } as unknown as ProgramDto;
      },
    },
  });
});

const shown = () => [program.goalId, program.goalName];
const refuse = (message: string) => () => Promise.reject(new Error(message));

describe("GoalSave", () => {
  test("a pick shows at once and is saved; the page hears of it", async () => {
    const done = save.pick("b");
    expect([shown(), save.saving]).toEqual([["b", "Balance"], true]);
    expect(await done).toBe(true);
    expect([shown(), save.saving, save.error, saved]).toEqual([["b", "Balance"], false, null, ["b"]]);
  });

  test("a refused save puts the old goal back and says why; the next pick clears it", async () => {
    answers = [refuse("That training goal is archived.")];
    expect(await save.pick("b")).toBe(false);
    expect([shown(), save.error, saved]).toEqual([["a", "Power"], "That training goal is archived.", []]);
    await save.pick(null);
    expect([shown(), save.error]).toEqual([[null, null], null]);
  });

  test("a second pick during a save isn't lost and can't land first: one save at a time, the last pick wins", async () => {
    let release = () => {};
    answers = [() => new Promise<void>((r) => (release = r))];
    const first = save.pick("b");
    const second = save.pick("c");
    const third = save.pick(null);
    expect([shown(), calls, save.saving]).toEqual([[null, null], ["b"], true]);
    release();
    expect(await Promise.all([first, second, third])).toEqual([true, true, true]);
    // "c" was never sent: the trainer had moved on
    expect([calls, shown(), saved, save.saving]).toEqual([["b", null], [null, null], [null], false]);
  });

  test("a second pick refused goes back to the first, which was saved; a first refused doesn't stop the second", async () => {
    answers = [() => Bun.sleep(1), refuse("no")];
    save.pick("b");
    expect(await save.pick("c")).toBe(false);
    expect([shown(), save.error, saved]).toEqual([["b", "Balance"], "no", ["b"]]);
    answers = [refuse("no")];
    save.pick("a");
    expect(await save.pick("c")).toBe(true);
    expect([shown(), save.error]).toEqual([["c", "Fat loss"], null]);
  });

  test("a program saved meanwhile keeps its new weeks and gets the goal; another program is left alone", async () => {
    answers = [() => void (program = { ...program, version: 4 })];
    await save.pick("b");
    expect([program.version, program.goalId]).toEqual([4, "b"]);
    answers = [() => void (program = { ...program, id: "p2", goalId: null, goalName: null })];
    await save.pick("c");
    expect(shown()).toEqual([null, null]);
  });
});
