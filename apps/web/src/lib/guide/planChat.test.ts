import { describe, expect, test } from "bun:test";
import { PLAN_CHAT_GUIDE, PLAN_CHAT_GUIDE_IDS } from "./planChat";

const kinds = (b: object) => Object.keys(b).join();
const figs = (g: typeof PLAN_CHAT_GUIDE.en) => g.sections.flatMap((s) => s.blocks.flatMap((b) => ("fig" in b ? [b.fig] : [])));

describe("Plan chat guide", () => {
  test("both languages have the same sections, in order, with the same blocks", () => {
    const { en, th } = PLAN_CHAT_GUIDE;
    expect(en.sections.map((s) => s.id)).toEqual([...PLAN_CHAT_GUIDE_IDS]);
    expect(th.sections.map((s) => s.id)).toEqual([...PLAN_CHAT_GUIDE_IDS]);
    en.sections.forEach((s, i) => {
      expect(th.sections[i].blocks.map(kinds)).toEqual(s.blocks.map(kinds));
    });
  });

  test("each drawn figure is placed once, with a caption", () => {
    const placed = figs(PLAN_CHAT_GUIDE.en);
    expect(placed).toEqual([...new Set(placed)]);
    expect(placed).toEqual(["plan-screen", "plan-flow", "plan-brief", "plan-edit", "plan-review", "plan-approve", "plan-panel", "plan-phone"]);
    for (const s of PLAN_CHAT_GUIDE.en.sections) for (const b of s.blocks) if ("fig" in b) expect(b.caption.length).toBeGreaterThan(20);
  });

  test("ends with the quick answers", () => {
    const last = PLAN_CHAT_GUIDE.en.sections.at(-1)!;
    expect(last.id).toBe("answers");
    expect(last.blocks.some((b) => "table" in b)).toBe(true);
  });
});

describe("Plan chat guide, for a first-time reader", () => {
  const { en } = PLAN_CHAT_GUIDE;

  test("opens with six numbered steps, then the words it uses", () => {
    expect(en.sections[0].id).toBe("steps");
    const steps = en.sections[0].blocks.find((b) => "steps" in b);
    expect(steps && "steps" in steps ? steps.steps.length : 0).toBe(6);
    expect(en.sections[1].id).toBe("words");
    const defs = en.sections[1].blocks.find((b) => "defs" in b);
    expect(defs && "defs" in defs ? defs.defs.map((d) => d.dt) : []).toEqual(["Brief", "Draft", "Draft program", "Live", "Pin"]);
  });

  test("warns in text that Approve can't be undone, before the decisions", () => {
    const review = en.sections.find((s) => s.id === "review")!;
    const warn = review.blocks.findIndex((b) => "aside" in b && b.aside.includes("can't be undone"));
    const decisions = review.blocks.findIndex((b) => "defs" in b && b.defs.some((d) => d.dt === "Approve"));
    expect(warn).toBeGreaterThan(-1);
    expect(warn).toBeLessThan(decisions);
  });

  test("the screen figure's numbered key is text, one line per callout", () => {
    const fig = en.sections.flatMap((s) => s.blocks).find((b) => "fig" in b && b.fig === "plan-screen");
    expect(fig && "fig" in fig ? fig.key?.length : 0).toBe(6);
  });
});

describe("Plan chat guide, in Thai", () => {
  const { en, th } = PLAN_CHAT_GUIDE;
  const text = (g: typeof en) => JSON.stringify(g.sections);

  test("is its own translation, not the English", () => {
    expect(th).not.toBe(en);
    for (const s of th.sections) expect(s.h).toMatch(/[฀-๿]/);
  });

  test("calls the member เมมเบอร์, never ลูกค้า or ไคลเอนต์", () => {
    expect(text(th)).toContain("เมมเบอร์");
    expect(text(th)).not.toMatch(/ลูกค้า|ไคลเอนต์/);
  });

  test("keeps the steps, the Approve warning before the decisions, and the screen key", () => {
    expect(th.sections[0].blocks.find((b) => "steps" in b)).toMatchObject({ steps: { length: 6 } });
    const review = th.sections.find((s) => s.id === "review")!;
    const warn = review.blocks.findIndex((b) => "aside" in b && b.aside.includes("ย้อนกลับไม่ได้"));
    const decisions = review.blocks.findIndex((b) => "defs" in b && b.defs.some((d) => d.dt === "Approve"));
    expect(warn).toBeGreaterThan(-1);
    expect(warn).toBeLessThan(decisions);
    const fig = th.sections.flatMap((s) => s.blocks).find((b) => "fig" in b && b.fig === "plan-screen");
    expect(fig && "fig" in fig ? fig.key?.length : 0).toBe(6);
  });
});
