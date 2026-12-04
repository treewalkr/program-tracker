import * as shared from "@pt/shared";
import { z } from "zod";
import { FAKE_ID, type EvalCatalogEntry, type EvalFixture } from "./eval-fixture";

/**
 * What eval:freeze prints for the human read before frozen cases are
 * committed: every free-text field of every case (whatever key it sits
 * under, so fields loadContext adds later show up too), the catalog's
 * trainer-made names and notes, and WARN lines for what the scrub can't
 * fix by itself — dates in other forms, name parts it had to leave alone,
 * ids where a name should be.
 */

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december";
const THAI_MONTHS = "ม\\.ค\\.|ก\\.พ\\.|มี\\.ค\\.|เม\\.ย\\.|พ\\.ค\\.|มิ\\.ย\\.|ก\\.ค\\.|ส\\.ค\\.|ก\\.ย\\.|ต\\.ค\\.|พ\\.ย\\.|ธ\\.ค\\.|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม";
const DATE_FORMS: [string, RegExp][] = [
  ["day/month/year", /(?<!\d)\d{1,2}[/.]\d{1,2}[/.](?:\d{4}|\d{2})(?!\d)/g],
  ["Buddhist-era year", /(?<!\d)25[4-9]\d(?!\d)/g],
  ["month name", new RegExp(`(?<![\\p{L}])(?:\\d{1,2}\\s*(?:${MONTHS})\\.?|(?:${MONTHS})\\.?\\s*\\d{1,2})(?![\\p{L}])`, "giu")],
  ["Thai month", new RegExp(`(?:\\d{1,2}\\s*)?(?:${THAI_MONTHS})(?:\\s*\\d{2,4})?`, "gu")],
];

/** Dates in forms the scrub does not shift (DD/MM/YYYY, Buddhist-era years, month names): each "kind: match". */
export function dateWarnings(text: string): string[] {
  return DATE_FORMS.flatMap(([kind, re]) => [...text.matchAll(re)].map((m) => `${kind}: ${m[0]}`));
}

/** Every value of every enum @pt/shared exports, plus the fixture's own kinds: known, so not free text. */
const ENUM_VALUES = new Set<string>([
  ...Object.values(shared).flatMap((v) => (v instanceof z.ZodEnum ? (v.options as unknown[]).map(String) : [])),
  "block",
  "fill",
  "exercises",
]);

/**
 * Only ids and known enum values are skipped — not free text. Anything else prints, a lone lowercase word
 * ("somchai", "jdoe_77", "12.03.2025") included, so the reader and the date check see it.
 */
const isToken = (s: string) =>
  FAKE_ID.test(s) || (s.startsWith("label:") && FAKE_ID.test(s.slice(6))) || ENUM_VALUES.has(s) || /^[A-Z]$/.test(s);

/**
 * Every string leaf as "path: value", first path per distinct value (with a
 * count when it repeats), skipping machine tokens and `skip` values (catalog
 * exercise names). `skipPaths` leaves out whole fields printed elsewhere.
 */
export function freeTextLines(value: unknown, opts: { skip?: ReadonlySet<string>; skipPaths?: readonly string[] } = {}): string[] {
  const seen = new Map<string, { path: string; n: number }>();
  const walk = (v: unknown, path: string) => {
    if (opts.skipPaths?.includes(path)) return;
    if (typeof v === "string") {
      const s = v.trim();
      if (!s || isToken(s) || opts.skip?.has(s)) return;
      const hit = seen.get(s);
      if (hit) hit.n++;
      else seen.set(s, { path, n: 1 });
      return;
    }
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(value, "");
  return [...seen].map(([s, { path, n }]) => `${path}: ${s}${n > 1 ? `  (×${n})` : ""}`);
}

/** The whole printout for one frozen set: catalog first, then every case. */
export function reviewReport(fixtures: readonly EvalFixture[], catalog: readonly EvalCatalogEntry[], opts: { nameClashes?: readonly string[]; looseNames?: readonly string[] } = {},
): string[] {
  const out: string[] = [];
  const warn = (s: string) => out.push(`WARN ${s}`);
  for (const p of opts.nameClashes ?? []) warn(`a real name part is also a training word and was NOT replaced: "${p}" — check the text for it`);
  for (const l of opts.looseNames ?? []) warn(`a name part matched loosely and was NOT replaced (lowercase, run-together or 2-letter) — check it: ${l}`);
  out.push("", `--- catalog.json: ${catalog.length} exercises, ${catalog.filter((e) => e.owner).length} trainer-made (notes dropped) ---`);
  for (const e of catalog) if (e.owner) out.push(`trainer-made (${e.owner}): ${e.name}`);
  for (const e of catalog) if (e.note) out.push(`note on ${e.name}: ${e.note}`);
  for (const e of catalog) for (const w of dateWarnings(`${e.name} ${e.note ?? ""}`)) warn(`catalog ${e.name}: ${w}`);

  const names = new Set(catalog.map((e) => e.name));
  for (const f of fixtures) {
    const c = f.context;
    out.push("", `--- cases/${f.id}.json — ${f.about} ---`);
    const numbers = Object.entries(c.client).filter(([, v]) => typeof v === "number" || typeof v === "boolean" || (Array.isArray(v) && v.every((x) => typeof x === "number")));
    out.push(`client numbers: ${numbers.map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(" · ") || "none"}`);
    const lines = freeTextLines(f, { skip: names, skipPaths: ["context.trainingLog", "frozenFrom"] });
    out.push(...lines);
    out.push("training log:", ...(c.trainingLog ?? "(none)").split("\n").map((l) => `  ${l}`));
    const all = JSON.stringify(f);
    for (const w of dateWarnings(lines.join("\n") + "\n" + (c.trainingLog ?? ""))) warn(`${f.id}: date not shifted — ${w}`);
    // A fake id where a name belongs: an exercise the catalog no longer resolves.
    const shown = [...all.matchAll(/"(?:name|exerciseName)":"(00000000-0000-4000-8000-\d{12})"/g)].map((m) => m[1]);
    for (const id of new Set(shown)) warn(`${f.id}: an id stands where an exercise name should be (${id}) — the exercise is missing from the catalog`);
  }
  return out;
}
