import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FAKE_ID,
  FIXTURE_EPOCH,
  INVENTED_NAMES,
  INVENTED_OTHER,
  expectedLockedWeeks,
  loadFixtures,
  lockedDraftWeeks,
  messagesFor,
} from "./lib/eval-fixture";
import { IdMap, dayShiftFor, earliestDate, nameReplacements, roundTo, scrubDeep, scrubText } from "./lib/eval-scrub";

/** Hand-made, invented cases (always tested) and the frozen ones, once committed. */
const SYNTHETIC_DIR = join(import.meta.dir, "__fixtures__", "eval-synthetic");
const COMMITTED_DIR = join(import.meta.dir, "..", "evals", "block");
const suites = [SYNTHETIC_DIR, ...(existsSync(join(COMMITTED_DIR, "cases")) ? [COMMITTED_DIR] : [])];

const rawFiles = (dir: string) => [join(dir, "catalog.json"), ...readdirSync(join(dir, "cases")).filter((f) => f.endsWith(".json")).map((f) => join(dir, "cases", f))];

for (const dir of suites) {
  describe(`eval fixtures in ${dir.split("/apps/api/")[1]}`, () => {
    const suite = loadFixtures(dir);

    test("every case parses, with unique ids", () => {
      expect(suite.fixtures.length).toBeGreaterThanOrEqual(4);
      expect(suite.catalog.length).toBeGreaterThan(0);
    });

    test("every case renders both messages with the real builders", () => {
      for (const f of suite.fixtures) {
        const m = messagesFor(f, suite.catalog);
        expect(m.system.length).toBeGreaterThan(1000);
        expect(m.user).toContain(`CLIENT: ${f.context.client.name}`);
        expect(m.user).toContain(`- ${suite.catalog[0].id} | ${suite.catalog[0].name}`);
        expect(m.builder).toBe(f.kind === "fill" ? "buildFillMessages" : "buildGenerationMessages");
        if (f.kind === "fill") expect(m.user).toContain(`PROGRAM BEING FILLED: ${f.fill!.programName}`);
      }
    });

    test("no case carries a training goal, so no frozen prompt renders the line", () => {
      for (const f of suite.fixtures) {
        const m = messagesFor(f, suite.catalog);
        expect({ id: f.id, line: `${m.system}\n${m.user}`.includes("TRAINING GOAL") }).toEqual({ id: f.id, line: false });
        expect(Object.keys(f.context).filter((k) => /goal/i.test(k))).toEqual([]);
      }
    });

    test("client names come from the invented list", () => {
      for (const f of suite.fixtures) expect(INVENTED_NAMES as readonly string[]).toContain(f.context.client.name);
    });

    test("no date before 2026-01-01 and no real-looking id anywhere in the files", () => {
      for (const file of rawFiles(dir)) {
        const text = readFileSync(file, "utf8");
        const early = [...text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)].map((m) => m[0]).filter((d) => d < FIXTURE_EPOCH);
        expect({ file, early }).toEqual({ file, early: [] });
        const realIds = [...text.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi)].map((m) => m[0]).filter((id) => !FAKE_ID.test(id));
        expect({ file, realIds }).toEqual({ file, realIds: [] });
      }
    });

    test("a fill case's locked weeks are the program's first weeks, with weeks left to fill", () => {
      const fills = suite.fixtures.filter((f) => f.kind === "fill");
      expect(fills.length).toBeGreaterThan(0);
      for (const f of fills) {
        expect(f.block.lockedWeeks).toEqual(expectedLockedWeeks(f));
        expect(f.block.lockedWeeks!.length).toBeLessThan(f.fill!.program.sessions.length);
        expect(lockedDraftWeeks(f).map((w) => [w.week, w.locked])).toEqual(f.block.lockedWeeks!.map((w) => [w, true]));
      }
    });
  });
}

describe("eval catalog per trainer", () => {
  test("a case sees the library and its own trainer's exercises, never another trainer's", () => {
    const suite = loadFixtures(SYNTHETIC_DIR);
    for (const f of suite.fixtures) {
      const { user } = messagesFor(f, suite.catalog);
      expect(user).toContain("| Sled Push Intervals (");
      expect(user).not.toContain("Prowler March");
    }
  });
});

describe("eval scrub", () => {
  const people = [
    { real: "Jane Realperson", invented: "Mara Quillon" },
    { real: "Max Power", invented: "another client", partwise: false },
    { real: "สมชาย ใจดี", invented: "Tobin Arkwright" },
    { real: "Li Wei", invented: "Ilse Varga" },
    { real: "Arnold Smith", invented: INVENTED_OTHER, partwise: false },
  ];
  const plan = () => ({
    ids: new IdMap(),
    names: nameReplacements(people),
    dayShift: dayShiftFor("2025-10-01"),
    protect: ["Arnold Press"],
  });

  const withLoose = () => ({ ...plan(), loose: [] as string[] });

  test("full names go anywhere, in any case; a part only Capitalised, as a whole word", () => {
    const p = withLoose();
    expect(scrubText("JANE REALPERSON said Jane's knee hurts", p)).toBe("Mara Quillon said Mara's knee hurts");
    expect(scrubText("Max Power booked; power to the people", p)).toBe("another client booked; power to the people");
    expect(scrubText("ใจดี ชวน สมชาย ใจดี มา, สมชาย ตอบ", p)).toBe("Arkwright ชวน Tobin Arkwright มา, Tobin ตอบ");
    expect(p.loose).toEqual(["«another client booked; power to the people»"]);
  });

  test("a lowercase or run-together name part stays, and comes back as a WARN with its context", () => {
    const p = withLoose();
    expect(scrubText("jane and realperson, lower case", p)).toBe("jane and realperson, lower case");
    expect(scrubText("ฝากบอกสมชายด้วย", p)).toBe("ฝากบอกสมชายด้วย");
    expect(p.loose).toEqual(["«jane and realperson, lower case»", "«jane and realperson, lower case»", "«ฝากบอกสมชายด้วย»"]);
  });

  test("a Thai part inside a longer word, or an English word that is also a nickname, is not renamed", () => {
    const p = { ...plan(), names: nameReplacements([{ real: "Ice Bank", invented: "Mara Quillon" }, { real: "ปอ", invented: "Tobin" }]), loose: [] as string[] };
    expect(scrubText("ice the knee after; bank holiday; ระวังปอด", p)).toBe("ice the knee after; bank holiday; ระวังปอด");
    expect(scrubText("Ice came, ปอ too", p)).toBe("Mara came, Tobin too");
    expect(p.loose).toHaveLength(3);
  });

  test("two-letter parts are never replaced, only warned about as written or upper case", () => {
    const p = withLoose();
    expect(scrubText("Li came early, LI signed, then Wei left; an apple", p)).toBe("Li came early, LI signed, then Varga left; an apple");
    expect(p.loose).toHaveLength(2);
    const on = { ...plan(), names: nameReplacements([{ real: "On Kasem", invented: "Mara Quillon" }]) };
    expect(scrubText("On Monday Kasem trained", on)).toBe("On Monday Quillon trained");
  });

  test("a part that is also a training word is left alone (the human read catches it)", () => {
    expect(scrubText("Max likes max HR work", plan())).toBe("Max likes max HR work");
  });

  test("exercise names are never renamed", () => {
    expect(scrubText("Arnold Press 3×10, then Arnold went home", plan())).toBe(`Arnold Press 3×10, then ${INVENTED_OTHER} went home`);
  });

  test("timestamps shift with their date; handles and explicit LINE ids are masked", () => {
    const p = plan();
    expect(scrubText("logged 2025-10-01T10:00Z", p)).toBe("logged 2026-01-05T10:00Z");
    expect(scrubText("ig @jane_doe99, LINE ID: jdoe_77, line id janed, ไลน์ jd1234", p)).toBe("ig @[handle], LINE [handle], LINE [handle], LINE [handle]");
    expect(scrubText("mail jd@example.com", p)).toBe("mail [email]");
  });

  test("training text that looks like a handle or a LINE id stays", () => {
    const p = plan();
    for (const t of ["3x5 @80%", "squat @RPE 8, @rir 2", "tempo @easy", "5 @Heavy", "Finish line: 3 rounds", "Follow the line", "line ideas for next week"])
      expect(scrubText(t, p)).toBe(t);
  });

  test("ids become stable fakes; dates shift so the first log is 2026-01-05, never before 2026-01-01", () => {
    const p = plan();
    const real = "3f2b8c1e-9a4d-4b7e-8f00-1234567890ab";
    const out: unknown = scrubDeep({ [real]: [real, `label:${real}`], other: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" }, p);
    expect(out).toEqual({
      "00000000-0000-4000-8000-000000000001": ["00000000-0000-4000-8000-000000000001", "label:00000000-0000-4000-8000-000000000001"],
      other: "00000000-0000-4000-8000-000000000002",
    });
    expect(scrubText("2025-10-01 Session 1; 1RM 2025-03-01", p)).toBe("2026-01-05 Session 1; 1RM 2026-01-01");
    expect(earliestDate("2025-11-02 x\n2025-10-01 y")).toBe("2025-10-01");
  });

  test("contact details are masked; numbers round to 5", () => {
    expect(scrubText("mail jane@example.com or 081-234-5678", plan())).toBe("mail [email] or [phone]");
    expect([roundTo(37, 5), roundTo(72.4, 5), roundTo(null, 5)]).toEqual([35, 70, null]);
  });
});
