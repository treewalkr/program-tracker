import { redactText } from "@pt/shared";
import { FAKE_ID, FIRST_LOG_DATE, FIXTURE_EPOCH, fakeId } from "./eval-fixture";

/**
 * The mechanical half of anonymising a frozen eval case (eval-freeze.ts):
 * real ids → stable fakes, real person names → invented ones, every ISO date
 * shifted by a fixed number of days, contact details masked. The other half
 * is a human reading every free-text field before the commit — a name inside
 * a note in a form this can't spot only a reader catches.
 */

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** An ISO date, alone or leading a timestamp ("2025-03-12T10:00Z" shifts its date part). */
const ISO_DATE = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
const DAY_MS = 86_400_000;

/** Real id → fake id, numbered in the order ids are first met (so the same input always gives the same fakes). */
export class IdMap {
  private readonly map = new Map<string, string>();
  get(real: string): string {
    if (FAKE_ID.test(real)) return real; // already scrubbed
    const key = real.toLowerCase();
    let fake = this.map.get(key);
    if (!fake) {
      fake = fakeId(this.map.size + 1);
      this.map.set(key, fake);
    }
    return fake;
  }
  get size() {
    return this.map.size;
  }
}

/** [real, invented, kind]: a whole multi-word name, or one name part (a one-word name counts as a part). */
export type NameRule = readonly [real: string, invented: string, kind: "full" | "part"];

export interface ScrubPlan {
  ids: IdMap;
  names: readonly NameRule[];
  /** Days added to every ISO date. */
  dayShift: number;
  /** Text never renamed (catalog exercise names: "Arnold Press" stays, whoever is called Arnold). */
  protect?: readonly string[];
  /** Collects "«…context…»" for each loose match of a name the rules left in place (a WARN line for the human read). */
  loose?: string[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isAscii = (s: string) => /^[\x20-\x7e]+$/.test(s);

/** Words a name part may share with training text ("Cardio", "Max"): renaming them would wreck the prompt. */
export const TRAINING_WORDS = [
  "cardio", "session", "sessions", "week", "weeks", "rest", "max", "set", "sets", "rep", "reps", "zone", "easy", "hard",
  "long", "run", "bike", "walk", "upper", "lower", "full", "body", "push", "pull", "legs", "core", "day", "block", "test",
];

/**
 * Name rules for the people in the database: each full name and each name
 * part of 2+ letters — part for part, or the whole stand-in when `partwise`
 * is false. Longest first. A part that is also a training word
 * (`vocabulary`: TRAINING_WORDS plus the words of exercise names) is left
 * out; `nameClashes` lists those for the human read. scrubText decides how
 * strictly each kind matches.
 */
export function nameReplacements(
  people: { real: string; invented: string; partwise?: boolean }[],
  vocabulary: Iterable<string> = TRAINING_WORDS,
): NameRule[] {
  const vocab = new Set([...vocabulary].map((w) => w.toLowerCase()));
  const out = new Map<string, NameRule>();
  for (const { real, invented, partwise = true } of people) {
    const name = real.trim();
    if (!name) continue;
    const parts = name.split(/\s+/);
    if (parts.length === 1) {
      if (!vocab.has(name.toLowerCase()) && !out.has(name)) out.set(name, [name, invented, "part"]);
      continue;
    }
    out.set(name, [name, invented, "full"]);
    const fakeParts = invented.split(/\s+/);
    parts.forEach((p, i) => {
      if (p.length >= 2 && !vocab.has(p.toLowerCase()) && !out.has(p)) out.set(p, [p, partwise ? fakeParts[Math.min(i, fakeParts.length - 1)] : invented, "part"]);
    });
  }
  return [...out.values()].sort((a, b) => b[0].length - a[0].length);
}

/** Name parts nameReplacements leaves alone because they are also training words (printed as WARN lines). */
export function nameClashes(people: { real: string }[], vocabulary: Iterable<string> = TRAINING_WORDS): string[] {
  const vocab = new Set([...vocabulary].map((w) => w.toLowerCase()));
  return [...new Set(people.flatMap((p) => p.real.trim().split(/\s+/)).filter((p) => p && vocab.has(p.toLowerCase())))];
}

/** The words of exercise names, for nameReplacements' vocabulary. */
export const wordsOf = (names: Iterable<string>) => [...names].flatMap((n) => n.toLowerCase().split(/[^\p{L}\p{N}]+/u)).filter((w) => w.length >= 2);

/** Days to add so `firstLog` lands on 2026-01-05. */
export function dayShiftFor(firstLog: string, target = FIRST_LOG_DATE): number {
  return Math.round((Date.parse(`${target}T00:00:00Z`) - Date.parse(`${firstLog}T00:00:00Z`)) / DAY_MS);
}

/** The earliest ISO date in a text (the rendered training log), or null. */
export function earliestDate(text: string | null | undefined): string | null {
  const dates = [...(text ?? "").matchAll(ISO_DATE)].map((m) => m[0]).filter((d) => !Number.isNaN(Date.parse(d)));
  return dates.length ? dates.sort()[0] : null;
}

/** `date` + `days`; anything that would land before 2026-01-01 is held there. */
export function shiftDate(date: string, days: number): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(t)) return date;
  const out = new Date(t + days * DAY_MS).toISOString().slice(0, 10);
  return out < FIXTURE_EPOCH ? FIXTURE_EPOCH : out;
}

/** Only an explicit LINE id ("LINE ID: x", "line id x", "ไลน์ x"): "Finish line:" and "line ideas" stay. */
const LINE_IDS: RegExp[] = [
  /\bline\s*id\b\s*[:：]?\s*@?[A-Za-z0-9._-]{3,}/gi,
  /(?:ไอดีไลน์|ไลน์)\s*[:：]?\s*@?[A-Za-z0-9._-]{3,}/g,
];
/** "@" + a handle starting with a letter, 3+ chars; not "@80%", "@RPE 8", "@easy", nor "5 @Heavy" after a number. */
const HANDLE = /(?<![\p{L}\p{N}._@])(?<!\d\s*)@([A-Za-z][A-Za-z0-9._]{2,})/gu;
const NOT_HANDLES = new Set(["rpe", "rir", ...TRAINING_WORDS]);

const LATIN_EDGE = "(?<![\\p{L}\\p{N}])";
const LATIN_END = "(?![\\p{L}\\p{N}])";
/** Thai has no spaces between words: a part counts only as a whole token, bounded by space, punctuation or the ends. */
const TOKEN_EDGE = "(?<=^|[\\s\\p{P}\\p{S}])";
const TOKEN_END = "(?=$|[\\s\\p{P}\\p{S}])";
const capitalised = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/**
 * The replacing match for a rule (strict) and the loose one that only warns.
 * Full names: anywhere, any case (whole words for Latin). A part: Latin
 * Capitalised as written, whole word, 3+ letters; Thai as a whole token.
 * Loose: a Latin part as a whole word in any case (a 2-letter part as written
 * or upper case, so "on"/"an" don't flood the list); a Thai part anywhere.
 */
function nameRegexes([real, , kind]: NameRule): { strict: RegExp | null; loose: RegExp | null } {
  const latin = isAscii(real);
  if (kind === "full") {
    return { strict: latin ? new RegExp(`${LATIN_EDGE}${escape(real)}${LATIN_END}`, "giu") : new RegExp(escape(real), "giu"), loose: null };
  }
  if (!latin) return { strict: new RegExp(`${TOKEN_EDGE}${escape(real)}${TOKEN_END}`, "gu"), loose: new RegExp(escape(real), "gu") };
  if (real.length <= 2) return { strict: null, loose: new RegExp(`${LATIN_EDGE}(?:${escape(real)}|${escape(real.toUpperCase())})${LATIN_END}`, "gu") };
  return { strict: new RegExp(`${LATIN_EDGE}${escape(capitalised(real))}${LATIN_END}`, "gu"), loose: new RegExp(`${LATIN_EDGE}${escape(real)}${LATIN_END}`, "giu") };
}

export function scrubText(s: string, plan: ScrubPlan): string {
  let out = s.replace(UUID, (id) => plan.ids.get(id));
  out = out.replace(ISO_DATE, (d) => shiftDate(d, plan.dayShift));
  // Exercise names are set aside first, so a name rule never rewrites "Arnold Press".
  const kept: string[] = [];
  for (const name of [...(plan.protect ?? [])].sort((a, b) => b.length - a.length)) {
    if (!name || !out.includes(name)) continue;
    out = out.split(name).join(`\u0000${kept.length}\u0000`);
    kept.push(name);
  }
  const restore = (t: string) => t.replace(/\u0000(\d+)\u0000/g, (_m, i) => kept[Number(i)]);
  const rules = plan.names.map((r) => ({ rule: r, ...nameRegexes(r) }));
  for (const { rule, strict } of rules) if (strict) out = out.replace(strict, rule[1]);
  // Whatever still matches loosely stays as written: a WARN with its context for the human read, never a guess.
  if (plan.loose)
    for (const { loose } of rules)
      for (const m of loose ? out.matchAll(loose) : [])
        plan.loose.push(`«${restore(out.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30)).replace(/\s+/g, " ")}»`);
  out = restore(out);
  out = redactText(out);
  for (const re of LINE_IDS) out = out.replace(re, "LINE [handle]");
  return out.replace(HANDLE, (m, h: string) => (NOT_HANDLES.has(h.toLowerCase()) ? m : "@[handle]"));
}

/** Every string (object keys too) through scrubText; a new value. */
export function scrubDeep<T>(value: T, plan: ScrubPlan): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return scrubText(v, plan);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [scrubText(k, plan), walk(x)]));
    return v;
  };
  return walk(value) as T;
}

/** Round to the nearest `step` (age to 5 years, weight and height to 5). */
export const roundTo = (n: number | null | undefined, step: number): number | null => (n == null ? null : Math.round(n / step) * step);

const WHOLE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Summary = { sessions?: { exercises?: { name: string }[] }[]; routines?: { sessions?: { exercises?: { name: string }[] }[] }[] };

/**
 * loadContext names a previous-program exercise from the library + this trainer's catalog and falls back to the raw
 * exercise id (another trainer's or a deleted exercise). The freeze names those from `nameOf`; a new value, plus the
 * ids it named. An id `nameOf` doesn't know stays as is.
 */
export function nameUnresolvedExercises<T extends Summary | null>(prev: T, nameOf: (id: string) => string | undefined): { value: T; named: string[] } {
  if (!prev) return { value: prev, named: [] };
  const named: string[] = [];
  const fix = (sessions: Summary["sessions"]) =>
    sessions?.map((s) => ({
      ...s,
      exercises: s.exercises?.map((e) => {
        const name = WHOLE_UUID.test(e.name) ? nameOf(e.name) : undefined;
        if (!name) return e;
        named.push(e.name);
        return { ...e, name };
      }),
    }));
  const value = {
    ...prev,
    ...(prev.sessions ? { sessions: fix(prev.sessions) } : {}),
    ...(prev.routines ? { routines: prev.routines.map((r) => ({ ...r, sessions: fix(r.sessions) })) } : {}),
  };
  return { value: value as T, named: [...new Set(named)] };
}
