import { beforeEach, describe, expect, test } from "bun:test";
import { mockApi } from "$lib/api/mock/api";
import type { ProgramDto, ProgramExampleDto, SessionLogDto, TrainerApi } from "$lib/api/types";
import type { Answer, AskOptions } from "$lib/leaveGuard.svelte";
import { GoalList } from "$lib/goalList.svelte";
import { ProgramPanel } from "./programPanel.svelte";

/**
 * The program panel's controller over a fake API: a six-week live program (Jonas's block from the
 * demo) that started Fri 20 Nov, opened on Sat 28 Nov, so W1 is over and W2 is the member's week.
 * W2's Lower session holds a logged Romanian Deadlift.
 */
const TODAY = "2026-11-28";

let stored: ProgramDto;
let logs: SessionLogDto[];
let logsDown: boolean;
let saves: { baseVersion?: number }[];
let answer: Answer;
let asked: AskOptions[];
let examples: ProgramExampleDto[];
let deleted: boolean;

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

async function fixture() {
  const member = (await mockApi.clients()).find((c) => c.name.startsWith("Jonas"))!;
  const detail = await mockApi.client(member.id);
  const p = clone(detail.currentProgram!);
  p.startsOn = "2026-11-20";
  p.version = 3;
  const lower2 = p.weeks[1].sessions.find((s) => s.name === "Lower")!;
  const rdl2 = lower2.exercises.find((e) => e.exerciseId === "ex-rdl")!;
  const log = {
    id: "log-1",
    loggedBy: "trainer",
    clientId: member.id,
    programId: p.id,
    programSessionId: lower2.id,
    date: "2026-11-27",
    kind: "exercises",
    notes: null,
    perceivedEnergy: null,
    readiness: null,
    flags: null,
    sets: [{ id: "s1", exerciseId: "ex-rdl", programExerciseId: rdl2.id, setNumber: 1, reps: 8, weightKg: 80, rpe: null }],
  } as unknown as SessionLogDto;
  return { member, detail, program: p, logs: [log] };
}

let ctx: Awaited<ReturnType<typeof fixture>>;

const GOALS = [
  { id: "g-power", name: "Power", presetKey: "power", archivedAt: null, usedIn: 0 },
  { id: "g-old", name: "Old one", presetKey: null, archivedAt: "2026-12-01T00:00:00Z", usedIn: 1 },
];
let goalDown = false;

function fakeApi(): TrainerApi {
  return {
    program: async () => clone(stored),
    client: async () => ({ ...ctx.detail, currentProgram: clone(stored) }),
    sessionLogs: async () => {
      if (logsDown) throw new Error("502");
      return clone(logs);
    },
    exercises: () => mockApi.exercises(),
    sessionTypes: async () => [],
    modalities: async () => [],
    cardioTemplates: async () => null,
    hrProfiles: async () => [],
    examples: async () => clone(examples),
    createExample: async (input: { programId: string; goal: string; level: "beginner" | "intermediate" | "advanced"; note?: string }) => {
      const ex = { id: "ex-1", programId: input.programId, goal: input.goal, level: input.level, note: input.note ?? null, daysPerWeek: 3, createdAt: "", program: clone(stored) };
      examples = [ex as unknown as ProgramExampleDto];
      return clone(ex);
    },
    deleteExample: async () => {
      examples = [];
    },
    updateExample: async (id: string, patch: { goal?: string; level?: string; note?: string | null }) => {
      examples = examples.map((x) => (x.id === id ? ({ ...x, ...patch } as ProgramExampleDto) : x));
      return clone(examples.find((x) => x.id === id)!);
    },
    deleteProgram: async () => {
      deleted = true;
    },
    trainingGoals: async () => clone(GOALS),
    createTrainingGoal: async (name: string) => ({ id: "g-new", name, presetKey: null, archivedAt: null, usedIn: 0 }),
    saveProgramGoal: async (_id: string, goalId: string | null) => {
      if (goalDown) throw Object.assign(new Error("That training goal is archived. Restore it or pick another."), { status: 422 });
      stored = { ...stored, goalId, goalName: goalId === "g-new" ? "Marathon" : (GOALS.find((g) => g.id === goalId)?.name ?? null) };
      return clone(stored);
    },
    saveProgramDirection: async (_id: string, direction: string | null) => {
      stored = { ...stored, direction };
      return clone(stored);
    },
    saveProgram: async (_id: string, weeks: ProgramDto["weeks"], phasing: ProgramDto["phasing"], baseVersion?: number) => {
      saves.push({ baseVersion });
      if (baseVersion !== stored.version) throw Object.assign(new Error("This program changed since you opened it."), { status: 409 });
      stored = { ...stored, weeks: clone(weeks), phasing: clone(phasing ?? null), version: stored.version + 1 };
      return clone(stored);
    },
    setProgramStartsOn: async (_id: string, startsOn: string) => {
      stored = { ...stored, startsOn };
      return clone(stored);
    },
  } as unknown as TrainerApi;
}

async function open(): Promise<ProgramPanel> {
  const api = fakeApi();
  const panel = new ProgramPanel({
    api,
    goals: new GoalList(api),
    today: TODAY,
    ask: async (o) => {
      asked.push(o);
      return answer;
    },
  });
  await panel.load(ctx.member.id, stored.id);
  return panel;
}

const week = (panel: ProgramPanel, n: number) => panel.program!.weeks.find((w) => w.week === n)!;
const lower = (panel: ProgramPanel, n: number) => week(panel, n).sessions.find((s) => s.name === "Lower")!;
const names = (panel: ProgramPanel, n: number) => lower(panel, n).exercises.map((e) => e.exerciseName);
/** Remove the Romanian Deadlift from week `n`'s Lower session, as the row's × does. */
function removeRdl(panel: ProgramPanel, n: number) {
  panel.selectWeek(n - 1);
  const s = lower(panel, n);
  panel.setExercises(
    s.id,
    s.exercises.filter((e) => e.exerciseId !== "ex-rdl"),
  );
}

beforeEach(async () => {
  ctx = await fixture();
  stored = clone(ctx.program);
  logs = clone(ctx.logs);
  logsDown = false;
  saves = [];
  answer = "cancel";
  asked = [];
  examples = [];
  deleted = false;
});

describe("ProgramPanel: opening", () => {
  test("opens on the member's week, with each week's dates", async () => {
    const panel = await open();
    expect(panel.currentWeek?.week).toBe(2);
    expect(panel.nowWeek).toBe(2);
    expect(panel.weekDates?.slice(0, 2).map((d) => [d.start, d.end, d.state])).toEqual([
      ["2026-11-20", "2026-11-26", "past"],
      ["2026-11-27", "2026-12-03", "now"],
    ]);
    expect(panel.dirty).toBe(false);
    expect(panel.checks.hasLogs(2)).toBe(true);
    expect(panel.checks.hasLogs(3)).toBe(false);
  });

  test("another member's program opens as theirs, never editable", async () => {
    const panel = new ProgramPanel({ api: fakeApi(), goals: new GoalList(fakeApi()), today: TODAY, ask: async () => answer });
    await panel.load("someone-else", stored.id);
    expect(panel.foreignOwner).toBe(ctx.member.id);
    expect(panel.program).toBeNull();
    expect(panel.editable).toBe(false);
  });
});

describe("ProgramPanel: forward edits", () => {
  test("a cell edit is held until it is committed (the card is left), then goes forward", async () => {
    const panel = await open();
    lower(panel, 2).name = "Legs";
    expect(week(panel, 3).sessions.map((s) => s.name)).toContain("Lower");
    panel.commit();
    for (const n of [3, 4, 5, 6]) expect(week(panel, n).sessions.map((s) => s.name)).toContain("Legs");
    expect(week(panel, 1).sessions.map((s) => s.name)).toContain("Lower");
    expect(panel.toast?.text).toBe("Renamed Lower to Legs in W3–W6");
  });

  test("removing an exercise on W2 goes to W3–W6 at once, never back to W1", async () => {
    const panel = await open();
    removeRdl(panel, 2);
    for (const n of [3, 4, 5, 6]) expect(names(panel, n)).not.toContain("Romanian Deadlift");
    expect(names(panel, 1)).toContain("Romanian Deadlift");
    expect(panel.toast).toEqual({ text: "Removed Romanian Deadlift from W3–W6", undo: true, forward: true });
    expect(panel.dirty).toBe(true);
    expect(panel.edits).toBe(1);
  });

  test("a logged week keeps its exercise, and the toast says so", async () => {
    const panel = await open();
    removeRdl(panel, 1);
    panel.commit();
    expect(names(panel, 2)).toContain("Romanian Deadlift");
    for (const n of [3, 4, 5, 6]) expect(names(panel, n)).not.toContain("Romanian Deadlift");
    expect(panel.toast?.text).toBe("Removed Romanian Deadlift from W3–W6 · W2 kept: has logs");
  });

  test("“W2 only” keeps the edit on its week", async () => {
    const panel = await open();
    panel.setLater(false);
    removeRdl(panel, 2);
    panel.commit();
    expect(names(panel, 3)).toContain("Romanian Deadlift");
    expect(panel.toast).toBeNull();
    expect(panel.edits).toBe(1);
  });

  test("switching week commits the edit first", async () => {
    const panel = await open();
    removeRdl(panel, 2);
    panel.selectWeek(4);
    expect(names(panel, 3)).not.toContain("Romanian Deadlift");
  });

  test("Undo takes back the later weeks first, then the week itself", async () => {
    const panel = await open();
    removeRdl(panel, 2);
    panel.commit();
    panel.undo();
    expect(names(panel, 2)).not.toContain("Romanian Deadlift");
    expect(names(panel, 3)).toContain("Romanian Deadlift");
    expect(panel.toast?.text).toBe("Undone in the later weeks. Week 2 keeps the edit.");
    panel.undo();
    expect(names(panel, 2)).toContain("Romanian Deadlift");
    expect(panel.dirty).toBe(false);
    expect(panel.canUndo).toBe(false);
  });

  test("a new session goes forward only once it holds an exercise", async () => {
    const panel = await open();
    panel.selectWeek(3);
    const sid = panel.addSession("exercises")!;
    const count = (n: number) => week(panel, n).sessions.length;
    const before = count(5);
    panel.selectWeek(4);
    expect(count(4)).toBe(before + 1);
    for (const n of [5, 6]) expect(count(n)).toBe(before);
    expect(panel.toast).toBeNull();
    panel.selectWeek(3);
    const added = week(panel, 4).sessions.find((s) => s.id === sid)!;
    panel.addExercise(sid, "main", { id: "ex-rdl", name: "Romanian Deadlift" });
    panel.commit();
    for (const n of [5, 6]) expect(count(n)).toBe(before + 1);
    expect(panel.toast?.text).toBe(`Added ${added.name} to W5, W6`);
  });

  test("removing an empty session the later weeks hold too removes it there as well", async () => {
    // An empty session already in W4–W6 (as a block saved with one does).
    for (const w of stored.weeks.filter((x) => x.week >= 4)) {
      const seq = Math.max(...w.sessions.filter((x) => x.kind === "exercises").map((x) => x.seq)) + 1;
      w.sessions.push({ id: `empty-w${w.week}`, name: "Extra", seq, order: w.sessions.length, kind: "exercises", weekday: null, exercises: [] } as never);
    }
    const panel = await open();
    panel.selectWeek(3);
    panel.removeSession("empty-w4");
    for (const n of [4, 5, 6]) expect(week(panel, n).sessions.some((s) => s.name === "Extra")).toBe(false);
  });

  test("moving a session to another day moves it in the later weeks too", async () => {
    const panel = await open();
    const s = lower(panel, 2);
    panel.place(s.id, 5, 0);
    expect(lower(panel, 2).weekday).toBe(5);
    expect(lower(panel, 4).weekday).toBe(5);
    expect(lower(panel, 1).weekday).toBe(4);
    expect(panel.toast?.text).toBe("Moved Lower to Fri, also in W3–W6");
  });
});

describe("ProgramPanel: adding and removing weeks", () => {
  test("Add a week copies the last week that isn't a deload, with fresh ids; Undo takes it back", async () => {
    const panel = await open();
    const n = panel.program!.weeks.length;
    const ids = new Set(panel.program!.weeks.flatMap((w) => w.sessions.map((s) => s.id)));
    panel.addWeek();
    const weeks = panel.program!.weeks;
    expect(weeks.length).toBe(n + 1);
    expect(weeks.map((w) => w.week)).toEqual(Array.from({ length: n + 1 }, (_, i) => i + 1));
    expect(panel.currentWeek?.week).toBe(n + 1);
    expect(weeks[n].sessions.map((s) => s.name)).toEqual(weeks[n - 1].sessions.map((s) => s.name));
    expect(weeks[n].sessions.some((s) => ids.has(s.id))).toBe(false);
    expect(panel.toast?.text).toMatch(new RegExp(`^Week ${n + 1} added: a copy of week \\d+\\.$`));
    panel.undo();
    expect(panel.program!.weeks.length).toBe(n);
  });

  test("Remove a week: the weeks after it move up; logged weeks (and those before the last logged one) stay", async () => {
    const panel = await open();
    const n = panel.program!.weeks.length;
    expect(panel.removeWeekWhy(1)).toBe("Weeks 1–2 have logs, so they stay.");
    expect(panel.removeWeekWhy(2)).toBe("Weeks 1–2 have logs, so they stay.");
    expect(panel.removeWeekWhy(4)).toBeNull();
    const w5 = JSON.stringify(week(panel, 5).sessions.map((s) => s.id));
    panel.removeWeek(4);
    expect(panel.program!.weeks.length).toBe(n - 1);
    expect(JSON.stringify(week(panel, 4).sessions.map((s) => s.id))).toBe(w5);
    expect(panel.toast?.text).toBe("Week 4 removed. The weeks after it moved up.");
    panel.removeWeek(2);
    expect(panel.program!.weeks.length).toBe(n - 1);
  });
});

describe("ProgramPanel: Undo steps", () => {
  test("a tool that changes nothing adds no Undo step", async () => {
    const panel = await open();
    const s = lower(panel, 2);
    const at = week(panel, 2).sessions.filter((x) => (x.weekday ?? null) === (s.weekday ?? null)).findIndex((x) => x.id === s.id);
    panel.place(s.id, s.weekday ?? null, at);
    expect(panel.canUndo).toBe(false);
    panel.setRotation(false);
    expect(panel.canUndo).toBe(false);
    panel.place(s.id, 7, 0);
    panel.autoPlace();
    panel.autoPlace();
    expect(panel.toast?.text).toBe("Every week's sessions are already on the member's days.");
    // the second Auto-place changed nothing: the first Undo takes back the first one, the next the move
    panel.undo();
    expect(lower(panel, 2).weekday).toBe(7);
    panel.undo();
    expect(panel.dirty).toBe(false);
    expect(panel.canUndo).toBe(false);
  });
});

describe("ProgramPanel: saving", () => {
  test("Save sends the version it opened and makes the next one", async () => {
    const panel = await open();
    removeRdl(panel, 2);
    expect(await panel.save()).toBe(true);
    expect(saves).toEqual([{ baseVersion: 3 }]);
    expect(panel.program?.version).toBe(4);
    expect(panel.dirty).toBe(false);
    expect(panel.canUndo).toBe(false);
    expect(panel.toast?.text).toBe("Saved v4 · Removed Romanian Deadlift from W3–W6 · Jonas sees it in the portal now");
    // the forward edit was committed before saving
    expect(stored.weeks[4].sessions.find((s) => s.name === "Lower")!.exercises.map((e) => e.exerciseId)).not.toContain("ex-rdl");
  });

  test("the note from a commit made just before Save (leaving the card) stays in the saved toast", async () => {
    const panel = await open();
    removeRdl(panel, 1);
    panel.commit();
    expect(await panel.save()).toBe(true);
    expect(panel.toast?.text).toBe("Saved v4 · Removed Romanian Deadlift from W3–W6 · W2 kept: has logs · Jonas sees it in the portal now");
  });

  test("an edit made while the save is on its way stays, unsaved", async () => {
    const panel = await open();
    removeRdl(panel, 2);
    const saving = panel.save();
    lower(panel, 4).name = "Legs";
    expect(await saving).toBe(true);
    expect(panel.program?.version).toBe(4);
    expect(lower(panel, 4)).toBeUndefined();
    expect(week(panel, 4).sessions.map((s) => s.name)).toContain("Legs");
    expect(panel.dirty).toBe(true);
    expect(stored.weeks[3].sessions.map((s) => s.name)).toContain("Lower");
  });

  test("Save keeps what its own commit says about the later weeks", async () => {
    const panel = await open();
    panel.selectWeek(0);
    // a cell edit not committed yet: Save commits it
    lower(panel, 1).exercises = lower(panel, 1).exercises.filter((e) => e.exerciseId !== "ex-rdl");
    expect(await panel.save()).toBe(true);
    expect(panel.toast?.text).toBe("Saved v4 · Removed Romanian Deadlift from W3–W6 · W2 kept: has logs · Jonas sees it in the portal now");
  });

  test("a stale save (409) keeps the edits and offers only Reload latest", async () => {
    const panel = await open();
    stored = { ...stored, version: 4 }; // an AI fill saved meanwhile
    removeRdl(panel, 2);
    expect(await panel.save()).toBe(false);
    expect(panel.stale).toBe(true);
    expect(panel.saveError).toBe("This program changed since you opened it. Reload to see the latest.");
    expect(panel.dirty).toBe(true);
    await panel.reloadLatest();
    expect(panel.stale).toBe(false);
    expect(panel.saveError).toBeNull();
    expect(panel.dirty).toBe(false);
    expect(panel.program?.version).toBe(4);
    expect(names(panel, 2)).toContain("Romanian Deadlift");
  });

  test("Reload latest stays on the week the trainer was on", async () => {
    const panel = await open();
    stored = { ...stored, version: 4 };
    removeRdl(panel, 5);
    expect(await panel.save()).toBe(false);
    await panel.reloadLatest();
    expect(panel.currentWeek?.week).toBe(5);
  });

  test("a 409 on a save that already landed counts as saved", async () => {
    const panel = await open();
    removeRdl(panel, 2);
    panel.commit();
    // the first save landed but its reply was lost: the server holds exactly these edits
    stored = { ...stored, weeks: clone(panel.program!.weeks), version: 4 };
    expect(await panel.save()).toBe(true);
    expect(panel.stale).toBe(false);
    expect(panel.dirty).toBe(false);
  });

  test("Discard drops every unsaved edit", async () => {
    const panel = await open();
    removeRdl(panel, 2);
    panel.commit();
    panel.toggleDeload();
    panel.discard();
    expect(panel.dirty).toBe(false);
    expect(panel.canUndo).toBe(false);
    expect(names(panel, 3)).toContain("Romanian Deadlift");
  });

  test("a new start date keeps the unsaved edits", async () => {
    const panel = await open();
    removeRdl(panel, 2);
    await panel.setStart("change", "2026-11-23");
    expect(panel.program?.startsOn).toBe("2026-11-23");
    expect(panel.dirty).toBe(true);
    expect(names(panel, 2)).not.toContain("Romanian Deadlift");
    expect(panel.weekDates?.[0].start).toBe("2026-11-23");
  });

  test("a new start date doesn't take another tab's version: the next save still conflicts", async () => {
    const panel = await open();
    removeRdl(panel, 2);
    stored = { ...stored, version: 4, weeks: stored.weeks.map((w) => (w.week === 5 ? { ...w, sessions: w.sessions.map((s) => ({ ...s, notes: "Other tab" })) } : w)) };
    await panel.setStart("change", "2026-11-23");
    expect(await panel.save()).toBe(false);
    expect(saves).toEqual([{ baseVersion: 3 }]);
    expect(panel.stale).toBe(true);
    expect(stored.weeks[4].sessions[0].notes).toBe("Other tab");
  });
});

describe("ProgramPanel: the logs didn't load", () => {
  /** Opened with a failing logs read: W2's logged Romanian Deadlift isn't known. */
  async function openWithoutLogs() {
    logsDown = true;
    return open();
  }
  const others = (panel: ProgramPanel, n: number) => clone(panel.program!.weeks.filter((w) => w.week !== n));

  test("it says so, and an edit stays on its week until the logs load", async () => {
    const panel = await openWithoutLogs();
    expect(panel.logsMissing).toBe(true);
    const rest = others(panel, 1);
    removeRdl(panel, 1);
    expect(names(panel, 1)).not.toContain("Romanian Deadlift");
    expect(others(panel, 1)).toEqual(rest);
    expect(panel.toast).toMatchObject({ undo: false });
    expect(panel.toast?.text).toContain("W1 only");
    expect(await panel.save()).toBe(true);
  });

  test("moves stay on the open week; tools that write several weeks are held", async () => {
    const panel = await openWithoutLogs();
    panel.selectWeek(0);
    const rest = others(panel, 1);
    panel.place(lower(panel, 1).id, 7, 0);
    expect(lower(panel, 1).weekday).toBe(7);
    expect(others(panel, 1)).toEqual(rest);

    const all = clone(panel.program!.weeks);
    panel.copyTo([2, 3]);
    panel.autoPlace();
    panel.applyPlan([]);
    await panel.setRotation(true);
    panel.removeWeek(6);
    expect(panel.program!.weeks).toEqual(all);
    expect(panel.toast?.text).toContain("logs");
    expect(panel.removeWeekWhy(6)).toContain("logs");
  });

  test("Try again loads them, keeps the edits and lets edits go forward again, past the logged exercise", async () => {
    const panel = await openWithoutLogs();
    panel.selectWeek(0);
    panel.place(lower(panel, 1).id, 7, 0);
    await panel.retryLogs();
    expect(panel.logsMissing).toBe(true);
    logsDown = false;
    await panel.retryLogs();
    expect(panel.logsMissing).toBe(false);
    expect(lower(panel, 1).weekday).toBe(7);
    removeRdl(panel, 2);
    expect(names(panel, 3)).not.toContain("Romanian Deadlift");
  });

  test("a program with no member has no logs to wait for", async () => {
    stored.clientId = null;
    const panel = await openWithoutLogs();
    expect(panel.logsMissing).toBe(false);
  });

  test("Reload latest keeps the logs it already has when they don't come back", async () => {
    const panel = await open();
    logsDown = true;
    await panel.reloadLatest();
    expect(panel.logsMissing).toBe(false);
    expect(panel.checks.hasLogs(2)).toBe(true);
  });
});

describe("ProgramPanel: direction", () => {
  test("Save direction saves it on its own: no new version, unsaved edits stay", async () => {
    const panel = await open();
    removeRdl(panel, 2);
    panel.direction = "  Bench focus, double progression ";
    expect(await panel.saveDirection()).toBe(true);
    expect(stored.direction).toBe("Bench focus, double progression");
    expect(stored.version).toBe(3);
    expect(panel.program?.direction).toBe("Bench focus, double progression");
    expect(panel.directionSaved).toBe(true);
    expect(panel.dirty).toBe(true);
    expect(names(panel, 3)).not.toContain("Romanian Deadlift");
  });

  test("a blank direction clears it", async () => {
    stored = { ...stored, direction: "Squat focus" };
    const panel = await open();
    expect(panel.direction).toBe("Squat focus");
    panel.direction = "   ";
    await panel.saveDirection();
    expect(stored.direction).toBeNull();
  });
});

describe("ProgramPanel: training goal", () => {
  test("a pick is saved on its own: no new version, unsaved edits stay; clearing it too", async () => {
    const panel = await open();
    expect(panel.goals.list?.map((g) => g.id)).toEqual(["g-power", "g-old"]);
    removeRdl(panel, 2);
    expect(await panel.goal.pick("g-power")).toBe(true);
    expect(stored).toMatchObject({ goalId: "g-power", goalName: "Power", version: 3 });
    expect(panel.program).toMatchObject({ goalId: "g-power", goalName: "Power" });
    expect(panel.dirty).toBe(true);
    expect(names(panel, 3)).not.toContain("Romanian Deadlift");
    expect(await panel.goal.pick(null)).toBe(true);
    expect(panel.program).toMatchObject({ goalId: null, goalName: null });
  });

  test("a goal added from the picker joins the list", async () => {
    const panel = await open();
    const made = await panel.goals.add("Marathon");
    await panel.goal.pick(made.id);
    expect(panel.goals.list?.at(-1)?.name).toBe("Marathon");
    expect(panel.program?.goalName).toBe("Marathon");
  });

  test("a refused save puts the old goal back and says why", async () => {
    stored = { ...stored, goalId: "g-power", goalName: "Power" };
    const panel = await open();
    goalDown = true;
    try {
      expect(await panel.goal.pick("g-old")).toBe(false);
      expect(panel.program).toMatchObject({ goalId: "g-power", goalName: "Power" });
      expect(panel.goal.error).toBe("That training goal is archived. Restore it or pick another.");
      expect(panel.goal.saving).toBe(false);
    } finally {
      goalDown = false;
    }
  });
});

describe("ProgramPanel: example library", () => {
  test("Mark as an example adds it with the goal and level; Remove takes it out", async () => {
    const panel = await open();
    expect(panel.example).toBeNull();
    expect(await panel.markExample({ goal: "  strength ", level: "intermediate", note: " " })).toBe(true);
    expect(examples.map((e) => [e.goal, e.level, e.note])).toEqual([["strength", "intermediate", null]]);
    expect(panel.example?.goal).toBe("strength");
    await panel.removeExample();
    expect(panel.example).toBeNull();
    expect(examples).toEqual([]);
  });

  test("a program already in the library opens as one", async () => {
    examples = [{ id: "ex-9", programId: stored.id, goal: "hypertrophy", level: "advanced", note: null, daysPerWeek: 4, createdAt: "", program: clone(stored) }];
    const panel = await open();
    expect(panel.example?.id).toBe("ex-9");
  });
});

describe("ProgramPanel: edit an example, delete the program", () => {
  test("Edit changes the example's goal, level and note", async () => {
    const panel = await open();
    await panel.markExample({ goal: "strength", level: "intermediate", note: "" });
    expect(await panel.updateExample({ goal: " power ", level: "advanced", note: "Peak block" })).toBe(true);
    expect(panel.example).toMatchObject({ goal: "power", level: "advanced", note: "Peak block" });
  });

  test("Delete: a live program, one with logs or an example stays; an unlogged draft goes", async () => {
    const live = await open();
    expect(live.deleteWhy).toMatch(/live program/);
    expect(await live.deleteProgram()).toBe(false);
    stored = { ...stored, status: "draft" };
    const logged = await open();
    expect(logged.deleteWhy).toMatch(/logged sessions/);
    logs = [];
    const draft = await open();
    expect(draft.deleteWhy).toBeNull();
    expect(await draft.deleteProgram()).toBe(true);
    expect(deleted).toBe(true);
  });
});

describe("ProgramPanel: deload", () => {
  test("Deload this week applies the member's rule; pressing again puts the week back", async () => {
    const panel = await open();
    panel.selectWeek(3);
    const before = clone(week(panel, 4));
    panel.toggleDeload();
    expect(panel.weekDeloaded).toBe(true);
    const sets = (n: number) => lower(panel, n).exercises[0].prescribedSets.length;
    expect(sets(4)).toBe(Math.ceil(before.sessions.find((s) => s.name === "Lower")!.exercises[0].prescribedSets.length / 2));
    expect(panel.toast?.text).toStartWith("Week 4 is a deload week: half the sets per exercise");
    panel.toggleDeload();
    expect(panel.weekDeloaded).toBe(false);
    expect(week(panel, 4)).toEqual(before);
  });

  test("a rule changed beside Deload this week is the one the next deload uses", async () => {
    const panel = await open();
    panel.setClient({ ...panel.client!, effectiveDeload: { setsKeptPercent: 60, loadPercent: -20, loadBasis: "previous", rpeCap: 6, amrap: false } });
    panel.selectWeek(3);
    panel.toggleDeload();
    expect(panel.toast?.text).toBe("Week 4 is a deload week: 60 % of the sets per exercise (rounded up), loads −20 % from last week, RPE 6 cap, no AMRAP sets.");
  });

  test("Undo in the head takes the deload back too", async () => {
    const panel = await open();
    panel.selectWeek(3);
    const before = clone(week(panel, 4));
    panel.toggleDeload();
    panel.undo();
    expect(week(panel, 4)).toEqual(before);
    expect(panel.dirty).toBe(false);
  });
});

describe("ProgramPanel: copy a week and A/B weeks", () => {
  test("Copy this week to… skips a logged week", async () => {
    const panel = await open();
    panel.selectWeek(0);
    removeRdl(panel, 1);
    panel.setLater(false);
    panel.commit();
    panel.copyTo([2, 3]);
    expect(names(panel, 3)).not.toContain("Romanian Deadlift");
    expect(names(panel, 2)).toContain("Romanian Deadlift");
    expect(panel.toast?.undo).toBe(true);
    expect(panel.toast?.text).toContain("W2");
  });

  test("A/B off with different routines asks; Cancel keeps the A/B weeks", async () => {
    const panel = await open();
    await panel.setRotation(true);
    expect(panel.alternating).toBe(true);
    panel.setLater(false);
    removeRdl(panel, 4); // a B week now differs from the A weeks
    panel.commit();
    answer = "cancel";
    await panel.setRotation(false);
    expect(asked.map((a) => a.title)).toEqual(["Make every week the same?"]);
    expect(panel.alternating).toBe(true);
  });

  test("A/B off: “Use Week A” copies the A routine over the B weeks (logged weeks stay)", async () => {
    const panel = await open();
    await panel.setRotation(true);
    panel.setLater(false);
    removeRdl(panel, 4);
    panel.commit();
    answer = "choice:A";
    await panel.setRotation(false);
    expect(panel.alternating).toBe(false);
    expect(names(panel, 4)).toContain("Romanian Deadlift");
    expect(panel.toast?.undo).toBe(true);
  });

  test("A/B off: “Keep each week's workouts” only drops the letters", async () => {
    const panel = await open();
    await panel.setRotation(true);
    panel.setLater(false);
    removeRdl(panel, 4);
    panel.commit();
    answer = "choice:keep";
    await panel.setRotation(false);
    expect(panel.alternating).toBe(false);
    expect(names(panel, 4)).not.toContain("Romanian Deadlift");
  });
});
