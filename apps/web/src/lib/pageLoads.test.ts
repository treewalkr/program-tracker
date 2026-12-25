import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mockApi, mockState, mockUseBigRoster } from "$lib/api/mock/api";
import { BIG_ROSTER_SIZE } from "$lib/api/mock/bigRoster";
import type { TrainerApi } from "$lib/api/types";
import { localIso } from "$lib/overview";
import { GoalList } from "./goalList.svelte";
import { ProgramPanel } from "./plan/programPanel.svelte";
import { loadDraftEditing, loadGenerateForm, loadLogPage, loadMember, loadNewProgram, loadOverview, loadPlanBrief, loadPlanCanvas, loadPlanChat, loadPlanHand, loadPlanProgram, loadPlanStarts, loadPlanThreads, loadProgramEditing, loadTeamPage, loadWhosNext } from "./pageLoads";

/**
 * No N+1 from the web (AGENTS.md): each page's opening reads run against the demo roster and the
 * 25-member one through a counting wrapper, and no call may repeat more often on the big roster
 * than on the small one. A page whose requests grow with the roster fails here, by name:
 * "Overview: api.client called 25× for 25 members".
 *
 * The pages call the loaders in pageLoads.ts (a .svelte page can't run its onMount under bun test),
 * so the guard covers what those hold; scripts/guards flags a per-member `api.x()` written in the
 * page itself.
 */

type Counts = Record<string, number>;

/** The mock API, counting every call by method name. */
function counting(): { api: TrainerApi; counts: Counts } {
  const counts: Counts = {};
  const api = new Proxy(mockApi as TrainerApi, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (typeof value !== "function" || typeof key !== "string") return value;
      return (...args: unknown[]) => {
        counts[key] = (counts[key] ?? 0) + 1;
        return value.apply(target, args);
      };
    },
  });
  return { api, counts };
}

const today = localIso(new Date());

interface Page {
  name: string;
  /** Opens the page for one member `id` against `api`. */
  open: (api: TrainerApi, id: string) => Promise<unknown>;
}

const pages: Page[] = [
  { name: "Overview", open: (api) => loadOverview(api) },
  // The Members list asks for one page of the roster (`api.roster`), however long the roster is.
  { name: "Members list", open: (api) => api.roster({}) },
  // The member page's Programs tab and the member's current program come back with `api.client`.
  { name: "Member page", open: (api, id) => loadMember(api, id) },
  { name: "Log a session", open: (api, id) => loadLogPage(api, id) },
  // After a save the page re-reads the member's logs, then finds who's next from the whole roster.
  { name: "Log a session, after a save", open: async (api, id) => { await api.sessionLogs(id); await loadWhosNext(api, id, today); } },
  // The plan chat's thread column lists every member from one call.
  { name: "Plan sidebar", open: (api) => loadPlanThreads(api) },
  // A member's plan chat, then a sent question: the turn, the verdicts for its replies and that member's thread row.
  {
    name: "Plan chat",
    open: async (api, id) => {
      const { messages } = await loadPlanChat(api, id);
      await api.llmVerdicts(messages.map((m) => m.id));
      await api.planThreads(id);
    },
  },
  // A brief opened in the plan chat, then the draft canvas beside it.
  { name: "Plan brief", open: (api, id) => loadPlanBrief(api, id, new GoalList(api)) },
  { name: "Plan draft canvas", open: (api) => loadPlanCanvas(api) },
  // Edit pressed on the canvas: what swaps, adds, session types and cardio read, once.
  { name: "Plan draft editing", open: (api) => loadDraftEditing(api) },
  // A hand-built draft opened in the plan chat (blank or pasted notes), and the hand starts' cards.
  { name: "Plan hand draft", open: (api, id) => loadPlanHand(api, id, new GoalList(api)) },
  { name: "Plan hand starts", open: (api) => loadPlanStarts(api) },
  // The form screens without plan chat, and the program page.
  { name: "New program", open: (api) => loadNewProgram(api, new GoalList(api)) },
  { name: "Generate", open: (api) => loadGenerateForm(api, new GoalList(api)) },
  { name: "Program page", open: (api) => loadProgramEditing(api, new GoalList(api)) },
  // The owner's Settings → Team: members, invites and the history in one read.
  { name: "Team settings", open: (api) => loadTeamPage(api) },
  // The member's live program opened in the plan chat's program panel: its logs come in one call.
  {
    name: "Plan chat, live program",
    open: async (api, id) => {
      const { currentProgram } = await api.client(id);
      if (!currentProgram) throw new Error("the member has no live program");
      await loadPlanProgram(api, id, currentProgram.id, new GoalList(api));
    },
  },
];

async function countsFor(page: Page, id: string): Promise<{ counts: Counts; members: number }> {
  const { api: counted, counts } = counting();
  const members = mockState.clients.length;
  await page.open(counted, id);
  return { counts, members };
}

test("Edit on the draft canvas reuses the catalogue the canvas loaded", async () => {
  const { api, counts } = counting();
  await loadPlanCanvas(api);
  await loadDraftEditing(api);
  expect(counts.exercises).toBe(1);
  // A later Edit (the canvas opened again) reads it fresh.
  await loadDraftEditing(api);
  expect(counts.exercises).toBe(2);
});

describe("a page's API calls don't grow with the number of members", () => {
  let restore = () => {};
  const small = new Map<string, Counts>();
  const smallMembers = { n: 0 };

  beforeAll(async () => {
    smallMembers.n = mockState.clients.length;
    const id = (await mockApi.clients())[0].id;
    for (const page of pages) small.set(page.name, (await countsFor(page, id)).counts);
    restore = mockUseBigRoster();
  });
  afterAll(() => restore());

  test("the big roster really has 25 members, more than the demo", async () => {
    expect(mockState.clients.length).toBe(BIG_ROSTER_SIZE);
    expect(smallMembers.n).toBeLessThan(BIG_ROSTER_SIZE);
  });

  for (const page of pages) {
    test(`${page.name}`, async () => {
      const id = (await mockApi.clients()).find((c) => c.status === "active")!.id;
      const { counts, members } = await countsFor(page, id);
      const before = small.get(page.name)!;
      const grew = Object.entries(counts)
        .filter(([call, n]) => n > (before[call] ?? 0))
        .map(([call, n]) => `${page.name}: api.${call} called ${n}× for ${members} members (was ${before[call] ?? 0}× for ${smallMembers.n})`);
      expect(grew, `a page's requests must not grow with the roster — add or use a list endpoint instead of a call per member:\n${grew.join("\n")}`).toEqual([]);
    });
  }
});

describe("Plan chat, live program", () => {
  test("reads the program's logs in one call, and each other read once", async () => {
    const { api, counts } = counting();
    const member = (await mockApi.clients()).find((c) => c.status === "active")!;
    const { currentProgram } = await mockApi.client(member.id);
    const res = await loadPlanProgram(api, member.id, currentProgram!.id, new GoalList(api));
    expect(counts.sessionLogs).toBe(1);
    expect(Object.values(counts).every((n) => n === 1)).toBe(true);
    expect(res.logs!.every((l) => l.programId === currentProgram!.id)).toBe(true);
  });
});

describe("Plan chat, a program whose logs don't load", () => {
  test("opens with its logs unknown, never as a program without logs", async () => {
    const member = (await mockApi.clients()).find((c) => c.status === "active")!;
    const { currentProgram } = await mockApi.client(member.id);
    const res = await loadPlanProgram({ ...mockApi, sessionLogs: async () => { throw new Error("502"); } }, member.id, currentProgram!.id, new GoalList(mockApi));
    expect(res.program.id).toBe(currentProgram!.id);
    expect(res.logs).toBeNull();
  });
});

describe("the training goals", () => {
  const live = async () => {
    const member = (await mockApi.clients()).find((c) => c.status === "active")!;
    return { id: member.id, programId: (await mockApi.client(member.id)).currentProgram!.id };
  };
  const pagesWithGoals: [string, (api: TrainerApi, goals: GoalList, m: { id: string; programId: string }) => Promise<unknown>][] = [
    ["New program", (api, goals) => loadNewProgram(api, goals)],
    ["Generate", (api, goals) => loadGenerateForm(api, goals)],
    ["Program page", (api, goals) => loadProgramEditing(api, goals)],
    ["Plan brief", (api, goals, m) => loadPlanBrief(api, m.id, goals)],
    ["Plan hand draft", (api, goals, m) => loadPlanHand(api, m.id, goals)],
    ["Plan program panel", (api, goals, m) => loadPlanProgram(api, m.id, m.programId, goals)],
  ];

  for (const [name, open] of pagesWithGoals) {
    test(`${name}: one read, and none when the page loads again`, async () => {
      const m = await live();
      const { api, counts } = counting();
      const goals = new GoalList(api);
      await open(api, goals, m);
      expect(counts.trainingGoals).toBe(1);
      expect(goals.list!.length).toBeGreaterThanOrEqual(9);
      await open(api, goals, m);
      expect(counts.trainingGoals).toBe(1);
    });

    test(`${name}: goals that don't load are unknown (null), never an empty list, and the rest still opens`, async () => {
      const m = await live();
      const failing = { ...mockApi, trainingGoals: async () => { throw new Error("502"); } } as TrainerApi;
      const goals = new GoalList(failing);
      expect(await open(failing, goals, m)).toBeTruthy();
      expect(goals.list).toBeNull();
    });
  }

  test("the plan chat's brief, hand draft and program panel share one list: one read, and a goal added in the panel is in the brief's", async () => {
    const m = await live();
    const { api, counts } = counting();
    const goals = new GoalList(api);
    await loadPlanBrief(api, m.id, goals);
    const panel = new ProgramPanel({ api, goals, ask: async () => "cancel" as never });
    await panel.load(m.id, m.programId);
    await loadPlanHand(api, m.id, goals);
    expect(counts.trainingGoals).toBe(1);
    const saved = mockState.trainingGoals;
    try {
      const made = await panel.goals.add("Added in the panel");
      expect(goals.nameOf(made.id)).toBe("Added in the panel");
      expect(counts.trainingGoals).toBe(1);
    } finally {
      mockState.trainingGoals = saved;
    }
  });

  test("a program page nobody can pick on (an assistant, an archived program) reads none", async () => {
    const { api, counts } = counting();
    await loadProgramEditing(api, null);
    expect(counts.trainingGoals).toBeUndefined();
  });
});

describe("Plan chat, hand-built draft", () => {
  test("reads each input once, however many programs or members there are", async () => {
    const { api, counts } = counting();
    const member = (await mockApi.clients())[0];
    await loadPlanHand(api, member.id, new GoalList(api));
    await loadPlanStarts(api);
    expect(counts.client).toBe(1);
    expect(counts.schemes).toBe(2);
    expect(counts.examples).toBe(1);
    expect(Object.entries(counts).every(([k, n]) => n === (k === "schemes" || k === "hiddenSchemePresets" ? 2 : 1))).toBe(true);
  });
});

describe("a role without AI (a team assistant)", () => {
  /** Every TrainerApi read the API closes to a role without ai.use (team-permissions.test.ts READS). */
  const AI_READS = ["providers", "generations", "pendingGenerations", "generation", "imports", "importRow", "llmVerdicts", "llmNotes", "coachingRules", "preferences", "chatMessages", "instructionTemplates", "clientMessages", "clientMessage", "planThreads"];

  test("the pages an assistant opens read nothing from the AI workspace", async () => {
    const { api, counts } = counting();
    const member = (await mockApi.clients())[0];
    await loadOverview(api, { ai: false });
    await api.roster({});
    await loadMember(api, member.id, { ai: false });
    await loadLogPage(api, member.id);
    await loadWhosNext(api, member.id, today);
    expect(Object.keys(counts).filter((k) => AI_READS.includes(k))).toEqual([]);
  });

  test("with AI the same pages still read the providers and the member's drafts", async () => {
    const { api, counts } = counting();
    const member = (await mockApi.clients())[0];
    await loadOverview(api);
    await loadMember(api, member.id);
    expect(counts.providers).toBe(1);
    expect(counts.generations).toBe(1);
  });
});
