import { describe, expect, test } from "bun:test";
import type { ClientDto, GenerationDto, InstructionTemplateDto, ProgramDto, SessionLogDto } from "./api/types";
import {
  defaultBlockWeeks,
  defaultWeeksChoice,
  estimatedWaitSeconds,
  waitLabel,
  briefMeter,
  composeRequest,
  generateSubtitle,
  instructionsPreview,
  ledgerRows,
  pendingProgram,
  approvedDraftVersion,
  recentLogCount,
  starterMode,
  STARTERS,
  summaryLine,
} from "./generateForm";

const mkProgram = (o: Partial<ProgramDto> & { id: string }): ProgramDto => ({
  clientId: "c1",
  name: "Base",
  description: null,
  status: "draft",
  version: 1,
  aiAssisted: true,
  createdFromProgramId: null,
  weeks: [],
  createdAt: "2026-11-01T00:00:00Z",
  ...o,
});
const mkGen = (o: Partial<GenerationDto> & { id: string }): GenerationDto => ({
  clientId: "c1",
  basedOnProgramId: null,
  kind: "block",
  targetWeek: null,
  providerId: "zai",
  model: "m",
  status: "approved",
  draft: null,
  error: null,
  parentGenerationId: null,
  revisionMessage: null,
  instructions: null,
  rejectReason: null,
  approvedProgramId: null,
  exampleProgramIds: [],
  createdAt: "2026-11-01T00:00:00Z",
  ...o,
});
const mkClient = (o: Partial<ClientDto> = {}): ClientDto => ({
  id: "c1",
  name: "Ada Lovelace",
  email: "ada@example.com",
  status: "active",
  goals: null,
  limitations: null,
  sessionsPerWeek: null,
  ...o,
});
const mkLog = (id: string, date: string): SessionLogDto => ({
  id,
  clientId: "c1",
  programId: "p1",
  programSessionId: null,
  date,
  kind: "exercises",
  notes: null,
  perceivedEnergy: null,
  sets: [],
});
const mkTpl = (id: string, content: string, name = id): InstructionTemplateDto => ({
  id,
  name,
  content,
  updatedAt: "2026-11-01T00:00:00Z",
});

const ledgerBase = {
  clientId: "c1",
  client: mkClient(),
  current: null,
  pending: null,
  weekMode: null,
  plannedWeeks: 6,
  recentLogs: 0,
  periodContext: null,
  templates: [],
  learned: null,
  matchedExamples: [] as string[],
};

describe("approvedDraftVersion", () => {
  test("is the version of the draft the program was made from, not the program's", () => {
    const gens = [
      mkGen({ id: "v2", parentGenerationId: "v1", approvedProgramId: "pa", createdAt: "2026-11-02T00:00:00Z" }),
      mkGen({ id: "v1", status: "validated", createdAt: "2026-11-01T00:00:00Z" }),
    ];
    expect(approvedDraftVersion(gens, "pa")).toBe(2);
  });

  test("is null when no draft made the program", () => {
    expect(approvedDraftVersion([mkGen({ id: "g", approvedProgramId: "pb" })], "pa")).toBeNull();
  });
});

describe("pendingProgram", () => {
  test("pendingProgram returns the draft of the newest approved block gen", () => {
    const gens = [
      mkGen({ id: "g1", approvedProgramId: "pa", createdAt: "2026-11-01T00:00:00Z" }),
      mkGen({ id: "g2", approvedProgramId: "pb", createdAt: "2026-11-03T00:00:00Z" }),
    ].reverse();
    const programs = [mkProgram({ id: "pa" }), mkProgram({ id: "pb" })];
    expect(pendingProgram(gens, programs)?.id).toBe("pb");
  });

  test("pendingProgram ignores a later approved week gen", () => {
    const gens = [
      mkGen({ id: "g1", approvedProgramId: "pa", createdAt: "2026-11-01T00:00:00Z" }),
      mkGen({ id: "g2", kind: "week", approvedProgramId: "pc", createdAt: "2026-11-04T00:00:00Z" }),
    ];
    const programs = [mkProgram({ id: "pa" }), mkProgram({ id: "pc", status: "active" })];
    expect(pendingProgram(gens, programs)?.id).toBe("pa");
  });

  test("pendingProgram is null once the program is active", () => {
    const gens = [mkGen({ id: "g", approvedProgramId: "pa" })];
    expect(pendingProgram(gens, [mkProgram({ id: "pa", status: "active" })])).toBeNull();
  });

  test("pendingProgram is null without an approved gen", () => {
    const gens = [mkGen({ id: "g1", status: "validated" }), mkGen({ id: "g2", status: "rejected" })];
    expect(pendingProgram(gens, [mkProgram({ id: "pa" })])).toBeNull();
  });
});

describe("ledgerRows", () => {
  test("program row flags an approved-but-inactive program", () => {
    const rows = ledgerRows({ ...ledgerBase, pending: mkProgram({ id: "p1", name: "Strength Base B", version: 1 }) });
    expect(rows.find((r) => r.key === "Program")).toEqual({
      key: "Program",
      value: "None active — “Strength Base B” is approved but not active",
      lamp: "amber",
      link: { href: "/programs/p1", label: "Open program" },
    });
  });

  test("the plan chat points Open program at its own program panel", () => {
    const pending = mkProgram({ id: "p1", name: "Strength Base B", version: 1 });
    const rows = ledgerRows({ ...ledgerBase, pending, programLink: (p) => `/plan/c1?program=${p.id}` });
    expect(rows.find((r) => r.key === "Program")?.link).toEqual({ href: "/plan/c1?program=p1", label: "Open program" });
  });

  test("ledger lists every input in order", () => {
    const rows = ledgerRows(ledgerBase);
    expect(rows.map((r) => r.key)).toEqual([
      "Profile",
      "Limitations",
      "Program",
      "Training logs",
      "Templates",
      "Learned preferences",
      "Example programs",
    ]);
    expect(rows[1].link?.href).toBe("/clients/c1#settings");
    expect(rows[6].link?.href).toBe("/examples");
    expect(rows[4].lamp).toBe("gray");
  });

  test("example row names the matches and says what they match on", () => {
    const one = ledgerRows({ ...ledgerBase, matchedExamples: ["Gold Block"] }).find((r) => r.key === "Example programs");
    expect(one).toEqual({
      key: "Example programs",
      value: "1 matched by goal, level and days/week: Gold Block",
      lamp: "green",
    });
    const two = ledgerRows({ ...ledgerBase, matchedExamples: ["Gold Block", "Hypertrophy A"] }).find(
      (r) => r.key === "Example programs"
    );
    expect(two?.value).toBe("2 matched by goal, level and days/week: Gold Block, Hypertrophy A");
  });

  test("block plan row only with an active program", () => {
    const rows = ledgerRows({
      ...ledgerBase,
      current: mkProgram({ id: "p2", name: "Base", version: 2, status: "active" }),
      periodContext: "week 2 of 6",
    });
    expect(rows[4]).toEqual({ key: "Block plan", value: "week 2 of 6", lamp: "green" });
    expect(rows.find((r) => r.key === "Program")?.value).toBe("Base · v2");
  });
});

describe("generateSubtitle", () => {
  const base = { firstName: "Ada", current: null, weekMode: null, plannedWeeks: 6, recentLogs: 0 };

  test("week mode names whose week it re-drafts", () => {
    expect(generateSubtitle({ ...base, weekMode: 3 })).toBe(
      "Re-drafts Ada's week 3 of 6 from this week's logs. The pre-drafted week 3 is replaced when you approve."
    );
  });

  test("cold start subtitle says profile alone", () => {
    expect(generateSubtitle(base)).toBe(
      "Ada has no active program and no logged sessions, so this draft starts from the profile alone."
    );
  });

  test("cold start with logs counts them", () => {
    expect(generateSubtitle({ ...base, recentLogs: 3 })).toBe(
      "Ada has no active program; this draft reads the profile and 3 logged sessions from the last 8 weeks."
    );
  });

  test("active subtitle counts real logs", () => {
    const current = mkProgram({ id: "p", name: "Base", status: "active" });
    expect(generateSubtitle({ ...base, current, recentLogs: 1 })).toBe(
      "Builds on “Base” for Ada and 1 logged session from the last 8 weeks."
    );
    expect(generateSubtitle({ ...base, current })).toBe("Builds on “Base” for Ada. No sessions logged in the last 8 weeks.");
  });
});

test("recentLogCount counts only the last 56 days", () => {
  const logs = [mkLog("a", "2026-11-05"), mkLog("b", "2026-09-11"), mkLog("c", "2026-09-10")];
  expect(recentLogCount(logs, new Date("2026-11-06T12:00:00Z"))).toBe(2);
});

test("recentLogCount leaves out a session noted as not done", () => {
  const skipped = { ...mkLog("b", "2026-11-04"), kind: "exercises" as const, sets: [], flags: [{ programExerciseId: null, exerciseId: "x", kind: "skipped" as const }] };
  const done = { ...mkLog("a", "2026-11-05"), sets: [{ exerciseId: "x" }] } as never;
  expect(recentLogCount([done, skipped], new Date("2026-11-06T12:00:00Z"))).toBe(1);
});

test("recentLogCount window edge is the local calendar day, not UTC", () => {
  const logs = [mkLog("b", "2026-09-11"), mkLog("c", "2026-09-10")];
  // bun test runs in UTC; pin a zone east of Greenwich, where 00:30 local is still yesterday in UTC
  const tz = process.env.TZ;
  process.env.TZ = "Asia/Bangkok";
  try {
    expect(recentLogCount(logs, new Date(2026, 10, 6, 0, 30))).toBe(1);
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});

describe("composeRequest", () => {
  const tpl = [mkTpl("a", "rule a")];

  test("keep sends the note as direction", () => {
    expect(composeRequest({ note: " Build squat ", keep: true, weekMode: null, templates: tpl })).toEqual({
      instructions: "rule a",
      direction: "Build squat",
      directionTooLong: false,
    });
  });

  test("without keep the note follows the templates", () => {
    expect(composeRequest({ note: " Build squat ", keep: false, weekMode: null, templates: tpl })).toEqual({
      instructions: "rule a\n\nBuild squat",
      direction: "",
      directionTooLong: false,
    });
  });

  test("week mode ignores keep", () => {
    const r = composeRequest({ note: "Build squat", keep: true, weekMode: 3, templates: tpl });
    expect(r.direction).toBe("");
    expect(r.instructions).toBe("rule a\n\nBuild squat");
  });

  test("direction over 500 chars is flagged", () => {
    expect(composeRequest({ note: "x".repeat(501), keep: true, weekMode: null, templates: [] }).directionTooLong).toBe(true);
    expect(composeRequest({ note: "x".repeat(500), keep: true, weekMode: null, templates: [] }).directionTooLong).toBe(false);
  });

  test("handoff note and templates merge like before", () => {
    const r = composeRequest({ note: "n", keep: false, weekMode: null, templates: [mkTpl("a", "a"), mkTpl("b", "b")] });
    expect(r.instructions).toBe("a\n\nb\n\nn");
  });
});

test("starters follow page state", () => {
  const active = mkProgram({ id: "p", status: "active" });
  expect(starterMode(null, null)).toBe("cold");
  expect(starterMode(active, null)).toBe("active");
  expect(starterMode(active, 3)).toBe("week");
  expect(STARTERS.cold[0]).toBe("Build a first block around the main goal");
  for (const list of Object.values(STARTERS)) expect(list).toHaveLength(3);
});

test("summary line has four bits", () => {
  expect(
    summaryLine({
      client: mkClient({ goals: "Strength" }),
      current: null,
      pending: mkProgram({ id: "p1", version: 1 }),
      recentLogs: 0,
      rulesOn: 1,
    })
  ).toEqual([
    { lamp: "green", text: "Profile" },
    { lamp: "amber", text: "v1 not active" },
    { lamp: "gray", text: "No logs" },
    { lamp: "green", text: "1 rule" },
  ]);
});

test("preview mirrors the prompt lines", () => {
  expect(instructionsPreview({ direction: "D", learned: "L", instructions: "" })).toBe(
    "STANDING DIRECTION (block-level — applies to every generation of this block): D\n\nLEARNED PREFERENCES (the trainer's standing style, distilled from past feedback — apply alongside the rules above):\nL\n\nTRAINER INSTRUCTIONS: none"
  );
});

describe("block length and Weeks (FB-013)", () => {
  const prog = (weeks: number, ab = false) =>
    ({ phasing: null, weeks: Array.from({ length: weeks }, (_, i) => ({ week: i + 1, ...(ab ? { rotation: i % 2 ? "B" : "A" } : {}), sessions: [] })) }) as never;
  test("length follows the current program, capped 2–12; else 4", () => {
    expect(defaultBlockWeeks(null)).toBe(4);
    expect(defaultBlockWeeks(prog(6))).toBe(6);
    expect(defaultBlockWeeks(prog(16))).toBe(12);
  });
  test("length is the longer of the planned count and the written weeks", () => {
    const planned = (n: number, written: number) => ({ ...(prog(written) as object), phasing: { plannedWeeks: n, weeks: [] } }) as never;
    expect(defaultBlockWeeks(planned(8, 3))).toBe(8);
    expect(defaultBlockWeeks(planned(4, 6))).toBe(6);
  });
  test("Weeks follows the current program, else the trainer's last choice", () => {
    expect(defaultWeeksChoice(prog(4, true), "same")).toBe("alternate");
    expect(defaultWeeksChoice(prog(4), "alternate")).toBe("same");
    expect(defaultWeeksChoice(null, "alternate")).toBe("alternate");
  });
  test("estimated wait scales with weeks", () => {
    expect(estimatedWaitSeconds("zai", 8)).toBe(210 * 8);
    expect(waitLabel(estimatedWaitSeconds("zai", 8))).toBe("about 28 min");
    expect(waitLabel(estimatedWaitSeconds("deepseek", 4))).toBe("about 2 min");
  });
});

describe("briefMeter", () => {
  const meter = (note: string, keep: boolean, templates: InstructionTemplateDto[]) =>
    briefMeter({ instructions: composeRequest({ note, keep, weekMode: null, templates }).instructions, note, keep, templates });

  test("counts the exact wire text and hides below 75%", () => {
    const m = meter(" hi ", false, [mkTpl("a", "rule a")]);
    expect(m).toEqual({ used: 10, max: 6000, show: false, over: false, overBy: 0, split: { note: 2, rules: 8 }, fixRule: null });
  });

  test("shows from 75% of the limit", () => {
    expect(meter("x".repeat(4499), false, []).show).toBe(false);
    expect(meter("x".repeat(4500), false, []).show).toBe(true);
  });

  test("keep: the note goes as direction and is not counted", () => {
    const m = meter("x".repeat(400), true, [mkTpl("a", "y".repeat(5000))]);
    expect(m.used).toBe(5000);
    expect(m.split).toEqual({ note: 0, rules: 5000 });
  });

  test("over: the smallest rule that fixes it on its own", () => {
    const tpls = [mkTpl("big", "a".repeat(4000), "Big"), mkTpl("mid", "b".repeat(1500), "Mid"), mkTpl("small", "c".repeat(100), "Small")];
    const m = meter("n".repeat(600), false, tpls);
    // 4000 + 1500 + 100 + 600 + 3 × 2 separators
    expect(m.used).toBe(6206);
    expect(m.over).toBe(true);
    expect(m.overBy).toBe(206);
    expect(m.split).toEqual({ note: 600, rules: 5606 });
    expect(m.fixRule).toEqual({ id: "mid", name: "Mid" });
  });

  test("over by more than any one rule: no fix rule", () => {
    const tpls = Array.from({ length: 40 }, (_, k) => mkTpl(`r${k}`, "r".repeat(150)));
    const m = meter("n".repeat(1998), false, tpls);
    expect(m.overBy).toBe(40 * 150 + 1998 + 40 * 2 - 6000);
    expect(m.fixRule).toBeNull();
  });

  test("exactly at the limit is not over", () => {
    const m = meter("n".repeat(1998), false, [mkTpl("a", "a".repeat(4000))]);
    expect(m.used).toBe(6000);
    expect(m.over).toBe(false);
  });
});

test("the goal comes first in the preview, worded as in the prompt; without one nothing changes", () => {
  expect(instructionsPreview({ goal: "Power", direction: "D", learned: null, instructions: "x" })).toBe(
    "TRAINING GOAL (this block, trainer's choice; the phase plan sits under it): Power\n\nSTANDING DIRECTION (block-level — applies to every generation of this block): D\n\nTRAINER INSTRUCTIONS: x"
  );
  const plain = instructionsPreview({ direction: "D", learned: null, instructions: "x" });
  expect(instructionsPreview({ goal: null, direction: "D", learned: null, instructions: "x" })).toBe(plain);
  expect(plain).not.toContain("TRAINING GOAL");
});

test("the ledger names the goal when there is one, and says nothing without", () => {
  expect(ledgerRows({ ...ledgerBase, goal: "Power" }).find((r) => r.key === "Training goal")).toEqual({ key: "Training goal", value: "Power", lamp: "green" });
  for (const goal of [null, undefined]) expect(ledgerRows({ ...ledgerBase, goal }).some((r) => r.key === "Training goal")).toBe(false);
});
