import { afterAll, describe, expect, test } from "bun:test";
import { TRAINING_GOAL_PRESETS } from "@pt/shared";
import { mockApi, mockState } from "./api";

const ARCHIVED = "That training goal is archived. Restore it or pick another.";
const week = () => ({
  week: 1,
  sessions: [{ id: crypto.randomUUID(), name: "Lower", seq: 1, order: 0, kind: "exercises" as const, weekday: 1,
    exercises: [{ id: crypto.randomUUID(), exerciseId: "ex-squat", order: 0, prescribedSets: [{ setNumber: 1, type: "working" as const, reps: 5, amrap: false }] }] }],
});

// The demo state is shared by every test file in the run: what this file makes leaves with it.
const clientIds: string[] = [];
const saved = mockState.trainingGoals;
afterAll(() => {
  mockState.trainingGoals = saved;
  mockState.clients = mockState.clients.filter((c) => !clientIds.includes(c.id));
  mockState.programs = mockState.programs.filter((p) => !clientIds.includes(p.clientId ?? ""));
  mockState.generations = mockState.generations.filter((g) => !clientIds.includes(g.clientId));
});
const newClient = async () => {
  const c = await mockApi.createClient({ name: "Goal Test", email: `${crypto.randomUUID()}@test.dev` } as never);
  clientIds.push(c.id);
  return c.id;
};
const custom = () => mockApi.createTrainingGoal(`Goal ${crypto.randomUUID().slice(0, 8)}`);
const program = (clientId: string, extra: { goalId?: string | null; createdFromProgramId?: string } = {}) =>
  mockApi.createProgram({ clientId, name: "Block", weeks: [week()], ...extra });

describe("mockApi training goals (mirrors /v1/training-goals)", () => {
  test("the presets in order, then the trainer's own; usage counts programs", async () => {
    const goals = await mockApi.trainingGoals();
    expect(goals.slice(0, 9).map((g) => [g.presetKey, g.name])).toEqual(TRAINING_GOAL_PRESETS.map((p) => [p.key, p.name]));
    expect(goals[9]).toMatchObject({ name: "Return to running", presetKey: null, archivedAt: null, usedIn: 0 });
    expect(goals.find((g) => g.presetKey === "max_strength")!.usedIn).toBeGreaterThan(0);
  });

  test("create normalizes, refuses a taken, empty or over-length name", async () => {
    const made = await mockApi.createTrainingGoal("  Mock   goal ");
    expect(made).toMatchObject({ name: "Mock goal", presetKey: null, archivedAt: null, usedIn: 0 });
    await expect(mockApi.createTrainingGoal("mock GOAL")).rejects.toMatchObject({ message: '"mock GOAL" is already a training goal', status: 409 });
    await expect(mockApi.createTrainingGoal("power")).rejects.toMatchObject({ status: 409 });
    await expect(mockApi.createTrainingGoal("  ")).rejects.toMatchObject({ status: 422 });
    await expect(mockApi.createTrainingGoal("x".repeat(41))).rejects.toMatchObject({ status: 422 });
  });

  test("presets are locked: archive and restore only", async () => {
    const power = (await mockApi.trainingGoals()).find((g) => g.presetKey === "power")!;
    await expect(mockApi.patchTrainingGoal(power.id, { name: "Explosive" })).rejects.toMatchObject({ message: "preset goals can't be renamed", status: 409 });
    await expect(mockApi.deleteTrainingGoal(power.id)).rejects.toMatchObject({ message: "preset goals can only be archived", status: 409 });
    expect((await mockApi.patchTrainingGoal(power.id, { archived: true })).archivedAt).not.toBeNull();
    expect((await mockApi.patchTrainingGoal(power.id, { archived: false })).archivedAt).toBeNull();
  });

  test("a program takes, inherits, changes and clears a goal; a rename reaches it; a used goal can't be deleted", async () => {
    const [clientId, goal] = [await newClient(), await custom()];
    const p = await program(clientId, { goalId: goal.id });
    expect(p).toMatchObject({ goalId: goal.id, goalName: goal.name });
    expect(await program(clientId)).toMatchObject({ goalId: null, goalName: null });
    expect(await program(clientId, { createdFromProgramId: p.id })).toMatchObject({ goalId: goal.id });
    expect(await program(clientId, { createdFromProgramId: p.id, goalId: null })).toMatchObject({ goalId: null });
    await mockApi.patchTrainingGoal(goal.id, { name: `${goal.name} v2` });
    expect((await mockApi.program(p.id)).goalName).toBe(`${goal.name} v2`);
    await expect(mockApi.deleteTrainingGoal(goal.id)).rejects.toMatchObject({ message: "used in 2 programs — archive it instead", status: 409 });
    expect(await mockApi.saveProgramGoal(p.id, null)).toMatchObject({ goalId: null, goalName: null, version: p.version });
    await expect(mockApi.saveProgramGoal(p.id, "tg-nope")).rejects.toMatchObject({ message: "training goal not found", status: 404 });
    const spare = await custom();
    await mockApi.deleteTrainingGoal(spare.id);
    expect((await mockApi.trainingGoals()).some((g) => g.id === spare.id)).toBe(false);
  });

  test("an archived goal can't be newly picked; the program that has it keeps it, and so do its copies", async () => {
    const [clientId, goal] = [await newClient(), await custom()];
    const p = await program(clientId, { goalId: goal.id });
    await mockApi.patchTrainingGoal(goal.id, { archived: true });
    await expect(program(clientId, { goalId: goal.id })).rejects.toMatchObject({ message: ARCHIVED, status: 422 });
    await expect(mockApi.generate({ clientId, goalId: goal.id })).rejects.toMatchObject({ message: ARCHIVED, status: 422 });
    expect((await mockApi.generations(clientId)).length).toBe(0);
    expect((await mockApi.saveProgramGoal(p.id, goal.id)).goalId).toBe(goal.id);
    expect((await program(clientId, { createdFromProgramId: p.id })).goalId).toBe(goal.id);
  });

  test("a block draft carries its goal through a revision to the approved program, under its new name", async () => {
    const [clientId, goal] = [await newClient(), await custom()];
    const p = await program(clientId, { goalId: goal.id });
    const draft = await mockApi.generate({ clientId, basedOnProgramId: p.id });
    expect(draft.goalId).toBe(goal.id);
    await mockApi.saveProgramGoal(p.id, null);
    await expect(mockApi.deleteTrainingGoal(goal.id)).rejects.toMatchObject({ message: "used in 1 AI draft not approved yet — archive it instead" });
    const revised = await mockApi.reviseGeneration(draft.id, "less volume");
    expect(revised.goalId).toBe(goal.id);
    await mockApi.patchTrainingGoal(goal.id, { name: `${goal.name} v2` });
    expect(await mockApi.approveGeneration(revised.id)).toMatchObject({ goalId: goal.id, goalName: `${goal.name} v2` });
  }, 15_000);

  test("the roster row names the active program's goal", async () => {
    const { items } = await mockApi.roster({ limit: 50 });
    expect(items.find((c) => c.id === "cl-maya")?.program?.goalName).toBe("Max strength");
  });
});
