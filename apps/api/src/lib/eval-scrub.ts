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
const ISO_DATE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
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

export interface ScrubPlan {
  ids: IdMap;
  /** [real, invented]; full names and single name parts. */
  names: [string, string][];
  /** Days added to every ISO date. */
  dayShift: number;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isAscii = (s: string) => /^[\x20-\x7e]+$/.test(s);

/**
 * Name replacements for the people in the database: each full name (any case)
 * and each name part of 3+ letters (exact case, whole word for Latin script,
 * so "Max" never turns "max HR" into a name) — part for part, or the whole
 * stand-in when `partwise` is false. Longest first.
 */
export function nameReplacements(people: { real: string; invented: string; partwise?: boolean }[]): [string, string][] {
  const out = new Map<string, string>();
  for (const { real, invented, partwise = true } of people) {
    const name = real.trim();
    if (!name) continue;
    out.set(name, invented);
    const parts = name.split(/\s+/);
    const fakeParts = invented.split(/\s+/);
    if (parts.length > 1)
      parts.forEach((p, i) => {
        if (p.length >= 3 && !out.has(p)) out.set(p, partwise ? fakeParts[Math.min(i, fakeParts.length - 1)] : invented);
      });
  }
  return [...out].sort((a, b) => b[0].length - a[0].length);
}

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

export function scrubText(s: string, plan: ScrubPlan): string {
  let out = s.replace(UUID, (id) => plan.ids.get(id));
  out = out.replace(ISO_DATE, (d) => shiftDate(d, plan.dayShift));
  for (const [real, invented] of plan.names) {
    const full = real.includes(" ");
    const re = isAscii(real)
      ? new RegExp(`(?<![\\p{L}\\p{N}])${escape(real)}(?![\\p{L}\\p{N}])`, full ? "giu" : "gu")
      : new RegExp(escape(real), full ? "giu" : "gu");
    out = out.replace(re, invented);
  }
  return redactText(out);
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
