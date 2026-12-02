import { describe, expect, test } from "bun:test";
import {
  landingChips,
  landingGreeting,
  landingStarters,
  planBlockPosition,
  planIntent,
  planStage,
  planThreadState,
  shortDay,
  type PlanLandingContext,
  type PlanThreadLike,
} from "./planChat";
import { STALE_PENDING_MS } from "./ai";

const NOW = Date.parse("2026-12-02T10:00:00Z");

describe("planIntent", () => {
  const plans = [
    "Draft week 4",
    "Plan Ada's next block",
    "plan mali's first block",
    "Fill weeks 4–6 in one go",
    "Copy Accumulation and move the loads up",
    "Start a blank draft",
    "Turn my notes into a block",
    "Put Wednesday's missed bench sets into week 4",
    "Draft a 6-week block for Ada, 3 sessions a week",
    "Could you draft week 4?",
    "Can you plan the next block for her",
    "Please write a deload week",
    "Let's build a 4 week strength block",
    "ok so I'd like you to draft the next block",
    "Next up she needs a new block, draft the program around her squat",
    "Add a deload week",
    "Make her a 4 week block",
    "ช่วยวางแผนบล็อกถัดไปให้หน่อย",
    "วาง program 6 สัปดาห์ให้ Ada",
    "ร่างสัปดาห์ที่ 4 ให้หน่อยครับ",
    "จัดโปรแกรมใหม่ให้ Mali",
  ];
  const asks = [
    "How has Ada's squat moved this block?",
    "Which sessions did Ada miss?",
    "Which periodization fits Ada next?",
    "How should week 1 handle the lower back?",
    "Why did Boon's bench stall?",
    "How did week 3 go?",
    "What do we know about Mali so far?",
    "Is the plan too heavy for her?",
    "Compare periodization schemes",
    "Her squat looks stuck",
    "tell me about her last block",
    "Draft v2 looks heavy, is that right?",
    "Program feels too hard for her?",
    "Plan for next week ok?",
    "Make sure she deloads",
    "Add a note that her knee hurts",
    "Write me a summary of her last month",
    "สัปดาห์ที่แล้ว squat เป็นยังไง",
    "บล็อกนี้หนักไปไหมครับ",
    "วางแผนบล็อกต่อไปดีไหม",
    "Ada พลาดไปกี่ครั้ง",
    "ร่างกายเธอดูล้า",
    "",
    "   ",
  ];
  for (const t of plans) test(`plan: ${t}`, () => expect(planIntent(t)).toBe("plan"));
  for (const t of asks) test(`ask: ${JSON.stringify(t)}`, () => expect(planIntent(t)).toBe("ask"));
});

const thread = (over: Partial<PlanThreadLike> = {}): PlanThreadLike => ({ program: null, generation: null, ...over });
const active = (week: number, plannedWeeks = 6) => ({ name: "Strength II", status: "active" as const, week, plannedWeeks, endsOn: "2026-11-30" });

describe("planThreadState", () => {
  test("no program: needs a plan", () => {
    expect(planThreadState(thread(), NOW)).toEqual({ kind: "none", label: "Needs a plan", detail: "First block · not started", needsPlan: true });
  });
  test("live mid-block names the week", () => {
    expect(planThreadState(thread({ program: active(3) }), NOW)).toMatchObject({ kind: "live", label: "Live", detail: "Strength II · week 3 of 6", needsPlan: false });
  });
  test("last week or later: next block due", () => {
    expect(planThreadState(thread({ program: active(6) }), NOW)).toMatchObject({ kind: "due", detail: "Strength II ends Mon 30 Nov", needsPlan: true });
    expect(planThreadState(thread({ program: active(8) }), NOW)).toMatchObject({ kind: "due", detail: "Strength II ended Mon 30 Nov" });
  });
  test("an AI draft waiting for review wins over the program", () => {
    const g = { kind: "block" as const, status: "validated" as const, version: 2, createdAt: "2026-12-01T09:00:00Z" };
    expect(planThreadState(thread({ program: active(6), generation: g }), NOW)).toMatchObject({ kind: "draft", label: "Draft v2", needsPlan: true });
  });
  test("a fresh pending draft is writing; a stale one is ignored", () => {
    const fresh = { kind: "week" as const, status: "pending" as const, version: 1, createdAt: new Date(NOW - 60_000).toISOString() };
    expect(planThreadState(thread({ generation: fresh }), NOW)).toMatchObject({ kind: "writing", label: "Writing…", detail: "Week draft · writing…" });
    const stale = { ...fresh, createdAt: new Date(NOW - STALE_PENDING_MS - 1).toISOString() };
    expect(planThreadState(thread({ program: active(3), generation: stale }), NOW).kind).toBe("live");
  });
  test("approved or rejected drafts fall back to the program", () => {
    const g = { kind: "block" as const, status: "approved" as const, version: 3, createdAt: "2026-11-01T09:00:00Z" };
    expect(planThreadState(thread({ program: active(2), generation: g }), NOW).kind).toBe("live");
  });
  test("a block that hasn't started says when it starts, not week 1", () => {
    const later = { ...active(1), startsOn: "2026-12-08" };
    expect(planThreadState(thread({ program: later }), NOW)).toEqual({ kind: "live", label: "Starts Tue 8 Dec", detail: "Strength II · starts Tue 8 Dec", needsPlan: false });
    expect(planThreadState(thread({ program: { ...later, startsOn: "2026-12-01" } }), NOW).detail).toBe("Strength II · week 1 of 6");
    expect(planThreadState(thread({ program: { ...later, status: "draft", week: null } }), NOW).kind).toBe("none");
  });
  test("a hand draft program still needs a plan", () => {
    expect(planThreadState(thread({ program: { name: "Base", status: "draft", week: null, plannedWeeks: 4, endsOn: null } }), NOW)).toMatchObject({
      kind: "none",
      detail: "Base · draft, not live",
    });
  });
});

describe("planStage", () => {
  test("first, mid, next", () => {
    expect(planStage(thread())).toBe("first");
    expect(planStage(thread({ program: { name: "B", status: "draft", week: null, plannedWeeks: 4, endsOn: null } }))).toBe("first");
    expect(planStage(thread({ program: active(3) }))).toBe("mid");
    expect(planStage(thread({ program: active(6) }))).toBe("next");
    expect(planStage(thread({ program: { name: "Old", status: "archived", week: null, plannedWeeks: 4, endsOn: null } }))).toBe("next");
  });
});

describe("planBlockPosition", () => {
  const p = { id: "p1", startsOn: "2026-11-04", activatedAt: "2026-11-03T08:00:00Z", createdAt: "2026-11-01T08:00:00Z", plannedWeeks: 4 };
  test("week and end day from startsOn", () => {
    expect(planBlockPosition(p, null, NOW)).toEqual({ week: 5, endsOn: "2026-12-01" });
  });
  test("legacy anchor: the earlier of activation and the first log", () => {
    expect(planBlockPosition({ ...p, startsOn: null }, "2026-11-02", NOW).endsOn).toBe("2026-11-29");
    expect(planBlockPosition({ ...p, startsOn: null }, null, NOW).endsOn).toBe("2026-11-30");
  });
});

test("shortDay", () => {
  expect(shortDay("2026-11-30")).toBe("Mon 30 Nov");
});

const ctx = (over: Partial<PlanLandingContext> = {}): PlanLandingContext => ({
  firstName: "Ada",
  stage: "next",
  programName: "Accumulation",
  week: 6,
  plannedWeeks: 6,
  sessionsPerWeek: 3,
  ...over,
});

describe("landing", () => {
  test("greeting per stage", () => {
    expect(landingGreeting(ctx())).toBe("What's next for Ada?");
    expect(landingGreeting(ctx({ firstName: "Mali", stage: "first", programName: null, week: null }))).toBe("Let's plan Mali's first block");
    expect(landingGreeting(ctx({ firstName: "Priya", stage: "first", programName: "Foundations", week: null, draft: true }))).toBe("Priya's Foundations is a draft, not live yet");
    expect(landingGreeting(ctx({ firstName: "Boon", stage: "mid", programName: "Strength II", week: 3 }))).toBe("Boon is in week 3 of Strength II");
    expect(landingGreeting(ctx({ firstName: "Boon", stage: "mid", programName: "Strength II", week: 1, startsOn: "2026-12-08" }))).toBe("Boon's Strength II starts Tue 8 Dec");
  });

  test("first block: plan, example, paste, ask", () => {
    const chips = landingChips(ctx({ firstName: "Mali", stage: "first", programName: null, week: null, plannedWeeks: null }));
    expect(chips.map((c) => c.label)).toEqual(["Plan first block", "From an example", "Paste notes", "Ask about Mali"]);
    expect(chips[0].items?.[0]).toMatchObject({ title: "Plan Mali's first block", pill: "Suggested", intent: "plan" });
    expect(chips[3].items?.every((i) => i.intent === "ask")).toBe(true);
  });

  test("next block: plan, reuse (copy the last block), paste, ask", () => {
    const chips = landingChips(ctx());
    expect(chips.map((c) => c.label)).toEqual(["Plan next block", "Reuse a block", "Paste notes", "Ask about Ada"]);
    expect(chips[1].items?.[0].title).toBe("Copy Accumulation and move the loads up");
    expect(chips[1].items?.[0].sub).toBe("Same sessions · working weights +2.5% · same RPE targets");
  });

  test("mid-block: draft the next week, fill the rest, ask", () => {
    const chips = landingChips(ctx({ firstName: "Boon", stage: "mid", programName: "Strength II", week: 3, plannedWeeks: 6 }));
    expect(chips.map((c) => c.label)).toEqual(["Draft week 4", "Ask about Boon"]);
    expect(chips[0].items?.map((i) => i.title)).toEqual(["Draft week 4", "Fill weeks 4–6 in one go"]);
  });

  test("mid-block in the second-last week: no fill", () => {
    const chips = landingChips(ctx({ stage: "mid", week: 5, plannedWeeks: 6 }));
    expect(chips[0].items?.map((i) => i.title)).toEqual(["Draft week 6"]);
  });

  test("every chip either opens prompts or sends its own", () => {
    for (const stage of ["first", "next", "mid"] as const) {
      for (const c of landingChips(ctx({ stage, week: 2 }))) {
        expect(c.items?.length ? true : !!c.prompt && !!c.intent).toBe(true);
      }
    }
  });

  test("starters name the member and the sessions a week", () => {
    expect(landingStarters({ firstName: "Ada", sessionsPerWeek: 3, stage: "next" })[2]).toBe("Draft a 6-week block for Ada, 3 sessions a week");
    expect(landingStarters({ firstName: "Ada", sessionsPerWeek: null, stage: "mid" })[2]).toBe("Draft a 6-week block for Ada");
  });

  test("a member with no block gets intake questions, not logged-lift ones", () => {
    const first = landingStarters({ firstName: "Mali", sessionsPerWeek: 3, stage: "first" });
    expect(first).toEqual(["What should Mali's first block focus on?", "What do Mali's goals and limits mean for week 1?", "Draft a 6-week block for Mali, 3 sessions a week"]);
    expect(landingStarters({ firstName: "Ada", sessionsPerWeek: 3, stage: "next" })[0]).toContain("back squat");
  });
});
