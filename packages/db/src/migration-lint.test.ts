import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import {
  JOURNAL_HELP,
  journalOrderProblems,
  LAST_GRANDFATHERED,
  LAST_WITHOUT_RLS,
  LINT_HELP,
  RLS_HELP,
  migrationNumber,
  stripComments,
  tablesMissingRls,
  unsafeChanges,
} from "./migration-lint";

describe("unsafeChanges", () => {
  const unsafe: [string, string][] = [
    ["DROP TABLE", `DROP TABLE "old_things";`],
    ["DROP COLUMN", `ALTER TABLE "clients" DROP COLUMN "nickname";`],
    ["DROP TYPE", `DROP TYPE "public"."mood";`],
    ["RENAME", `ALTER TABLE "clients" RENAME COLUMN "name" TO "full_name";`],
    ["RENAME", `ALTER TABLE "clients" RENAME TO "people";`],
    ["RENAME", `ALTER TYPE "public"."mood" RENAME VALUE 'ok' TO 'fine';`],
    ["ALTER COLUMN … TYPE", `ALTER TABLE "sets" ALTER COLUMN "reps" SET DATA TYPE numeric;`],
    ["ALTER COLUMN … TYPE", `ALTER TABLE sets ALTER COLUMN reps TYPE numeric USING reps::numeric;`],
    ["SET NOT NULL", `ALTER TABLE "clients" ALTER COLUMN "email" SET NOT NULL;`],
    ["ADD CONSTRAINT … CHECK|UNIQUE", `ALTER TABLE "sets" ADD CONSTRAINT "reps_positive" CHECK ("reps" > 0);`],
    ["ADD CONSTRAINT … CHECK|UNIQUE", `ALTER TABLE "clients" ADD CONSTRAINT "clients_email_unique" UNIQUE("email");`],
    ["CREATE UNIQUE INDEX", `CREATE UNIQUE INDEX "clients_email_idx" ON "clients" USING btree ("email");`],
    ["ADD COLUMN … NOT NULL without DEFAULT", `ALTER TABLE "clients" ADD COLUMN "tier" text NOT NULL;`],
  ];
  for (const [rule, sql] of unsafe) {
    test(`catches ${rule}: ${sql}`, () => {
      expect(unsafeChanges(sql)).toContain(rule);
    });
  }

  test("allows additive changes", () => {
    const sql = `ALTER TABLE "clients" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "feedback_comments" ADD COLUMN "silent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE "things" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "things_name_idx" ON "things" USING btree ("name");
ALTER TABLE "things" ADD CONSTRAINT "things_owner_fk" FOREIGN KEY ("owner") REFERENCES "public"."users"("id");`;
    expect(unsafeChanges(sql)).toEqual([]);
  });

  test("checks each ADD COLUMN clause on its own", () => {
    expect(unsafeChanges(`ALTER TABLE t ADD COLUMN a int DEFAULT 0 NOT NULL, ADD COLUMN b int NOT NULL;`)).toEqual([
      "ADD COLUMN … NOT NULL without DEFAULT",
    ]);
    expect(unsafeChanges(`ALTER TABLE t ADD COLUMN a int NOT NULL DEFAULT 0, ADD COLUMN b int;`)).toEqual([]);
  });

  test("ignores comments and string literals", () => {
    const sql = `-- we used to DROP TABLE here and RENAME things
/* DROP COLUMN "x"; SET NOT NULL */
ALTER TABLE "clients" ADD COLUMN "status" text DEFAULT 'rename -- not a comment';`;
    expect(unsafeChanges(sql)).toEqual([]);
  });

  test("a contract marker allows the file", () => {
    const sql = `-- contract: nothing reads element_shot since v0.1.20
ALTER TABLE "feedback" DROP COLUMN "element_shot";`;
    expect(unsafeChanges(sql)).toEqual([]);
  });

  test("the marker needs a reason", () => {
    expect(unsafeChanges(`-- contract:\nDROP TABLE "x";`)).toEqual(["DROP TABLE"]);
  });
});

describe("tablesMissingRls", () => {
  test("flags a new table without RLS", () => {
    expect(tablesMissingRls(`CREATE TABLE "things" ("id" uuid PRIMARY KEY);`)).toEqual(["things"]);
    expect(tablesMissingRls(`CREATE TABLE IF NOT EXISTS public.things (id uuid);`)).toEqual(["things"]);
  });

  test("passes when the same file enables RLS", () => {
    const sql = `CREATE TABLE "things" ("id" uuid PRIMARY KEY);
--> statement-breakpoint
ALTER TABLE "things" ENABLE ROW LEVEL SECURITY;`;
    expect(tablesMissingRls(sql)).toEqual([]);
    expect(tablesMissingRls(`CREATE TABLE things (id uuid); ALTER TABLE "public"."things" ENABLE ROW LEVEL SECURITY;`)).toEqual([]);
  });

  test("ignores commented-out tables and other tables' RLS", () => {
    expect(tablesMissingRls(`-- CREATE TABLE "old" (id uuid);`)).toEqual([]);
    expect(tablesMissingRls(`CREATE TABLE "a" (id uuid); ALTER TABLE "b" ENABLE ROW LEVEL SECURITY;`)).toEqual(["a"]);
  });
});

describe("stripComments", () => {
  test("keeps -- inside quotes", () => {
    expect(stripComments(`SELECT '--a', "b--c" -- tail`)).toBe(`SELECT '--a', "b--c"  `);
  });
});

describe("migrationNumber", () => {
  test("reads the numeric prefix", () => {
    expect(migrationNumber("0063_add_thing.sql")).toBe(63);
    expect(migrationNumber("0062_feedback_silent.sql")).toBe(62);
    expect(migrationNumber("_journal.json")).toBeNull();
  });
});

describe("drizzle migrations", () => {
  const dir = new URL("../drizzle/", import.meta.url).pathname;
  const files = readdirSync(dir).filter((f) => (migrationNumber(f) ?? 0) > LAST_GRANDFATHERED);

  test("migrations after 0062 are expand-only or marked contract", () => {
    const problems = files.flatMap((f) => {
      const hits = unsafeChanges(readFileSync(dir + f, "utf8"));
      return hits.length ? [`${f}: ${hits.join(", ")}`] : [];
    });
    if (problems.length) throw new Error(`Unsafe migration(s):\n  ${problems.join("\n  ")}\n\n${LINT_HELP}`);
  });

  test(`tables created after ${String(LAST_WITHOUT_RLS).padStart(4, "0")} enable RLS`, () => {
    const problems = files
      .filter((f) => (migrationNumber(f) ?? 0) > LAST_WITHOUT_RLS)
      .flatMap((f) => {
        const missing = tablesMissingRls(readFileSync(dir + f, "utf8"));
        return missing.length ? [`${f}: ${missing.join(", ")}`] : [];
      });
    if (problems.length) throw new Error(`Table(s) without RLS:\n  ${problems.join("\n  ")}\n\n${RLS_HELP}`);
  });

  test("journal entries are in strictly increasing `when` order (else Drizzle skips one)", () => {
    const { entries } = JSON.parse(readFileSync(dir + "meta/_journal.json", "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    const problems = journalOrderProblems(entries);
    if (problems.length) throw new Error(`Out-of-order journal entries:\n  ${problems.join("\n  ")}\n\n${JOURNAL_HELP}`);
  });
});

describe("journalOrderProblems", () => {
  const e = (idx: number, when: number) => ({ idx, when, tag: `${String(idx).padStart(4, "0")}_m` });

  test("strictly increasing passes", () => {
    expect(journalOrderProblems([e(20, 100), e(21, 200), e(22, 300)])).toEqual([]);
  });

  test("an entry below or equal to the one before it fails", () => {
    expect(journalOrderProblems([e(20, 100), e(21, 300), e(22, 200)])).toEqual(["0022_m: when 200 is not after 0021_m's 300"]);
    expect(journalOrderProblems([e(20, 100), e(21, 100)])).toHaveLength(1);
  });

  test("a gap in the numbers is fine; only `when` order counts", () => {
    expect(journalOrderProblems([e(73, 1799300000000), e(75, 1799500000000)])).toEqual([]);
  });

  test("entries up to the grandfathered index are left alone", () => {
    expect(journalOrderProblems([e(11, 300), e(12, 200), e(13, 400)])).toEqual([]);
    expect(journalOrderProblems([e(11, 300), e(12, 200), e(13, 250)])).toEqual([]);
    expect(journalOrderProblems([e(12, 300), e(13, 200)])).toHaveLength(1);
  });

  test("the real journal's one old out-of-order pair is 0011 → 0012", () => {
    const { entries } = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url).pathname, "utf8")) as {
      entries: { idx: number; when: number; tag: string }[];
    };
    expect(journalOrderProblems(entries, -1)).toEqual([expect.stringMatching(/^0012_client_messages: when \d+ is not after 0011_smart_the_hood's/)]);
  });
});
