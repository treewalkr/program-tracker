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
