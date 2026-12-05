import { blockIssues, hardSetCount, isPrep, mainWork, movementPrep, programWeekToDraftWeek, rotationOfWeek, type AiProgramDraft } from "@pt/shared";
import type { CatalogEntry } from "../ai/prompt";
import type { EvalFixture } from "./eval-fixture";

type DraftEx = AiProgramDraft["weeks"][number]["sessions"][number]["exercises"][number];
type DraftWeek = AiProgramDraft["weeks"][number];

export interface BlockEval {
  /** Exercise sessions with movement prep / all exercise sessions. */
  withPrep: number;
  sessions: number;
  prepItems: number;
  /** Working sets on prep slots — never in any total. */
  prepSets: number;
  /** Sessions whose main work does not hold exactly one Primary. */
  primaryOff: string[];
  /** A Primary placed in prep (it should lead main work). */
  primaryInPrep: string[];
  /** Cap or ≥ 1 main broken (fixDraftRoles should have fixed these). */
  ruleBroken: string[];
  /** "W1 Lower: Hip CARs, Band pull-apart → Back Squat" for the human spot-check. */
  spotCheck: string[];
}

/**
 * Session-block checks on an AI draft (eval:block): prep never changes the set
 * totals, one Primary counted in main only, the caps hold. The spot-check
 * lines pair each session's prep with its first main lift, so a reader can
 * judge whether the prep fits that session.
 */
export function evalBlocks(draft: AiProgramDraft, nameOf: (e: DraftEx) => string = (e) => e.exerciseName ?? e.exerciseId ?? "?"): BlockEval {
  const out: BlockEval = { withPrep: 0, sessions: 0, prepItems: 0, prepSets: 0, primaryOff: [], primaryInPrep: [], ruleBroken: [], spotCheck: [] };
  for (const w of draft.weeks) {
    if (w.locked) continue;
    for (const s of w.sessions) {
      if (s.kind === "cardio") continue;
      const at = `W${w.week} ${s.name}`;
      out.sessions++;
      const prep = movementPrep(s.exercises);
      const main = mainWork(s.exercises);
      const primaries = main.filter((e) => e.role === "primary").length;
      if (primaries !== 1) out.primaryOff.push(`${at} (${primaries})`);
      if (prep.some((e) => e.role === "primary")) out.primaryInPrep.push(at);
      const broken = blockIssues(s.exercises.map((e) => ({ ...e, block: isPrep(e) ? "prep" : e.block })));
      if (broken.length) out.ruleBroken.push(`${at}: ${broken.join("; ")}`);
      if (prep.length === 0) continue;
      out.withPrep++;
      out.prepItems += prep.length;
      out.prepSets += prep.reduce((n, e) => n + hardSetCount(e.prescribedSets), 0);
      out.spotCheck.push(`${at}: ${prep.map(nameOf).join(", ")} → ${main[0] ? nameOf(main[0]) : "(no main)"}`);
    }
  }
  return out;
}

/** The report cell: "2/4 sessions · 7 items · 1 Primary off". */
export function blockEvalCell(b: BlockEval): string {
  const bad = [
    b.primaryOff.length ? `${b.primaryOff.length} Primary off` : "",
    b.primaryInPrep.length ? `${b.primaryInPrep.length} Primary in prep` : "",
    b.ruleBroken.length ? `${b.ruleBroken.length} RULE BROKEN` : "",
  ].filter(Boolean);
  return [`${b.withPrep}/${b.sessions} sessions`, `${b.prepItems} items`, ...bad].join(" · ");
}

/** What eval:block checks on one validated draft, as counts (results) plus the lines behind them (report). */
export interface DraftScore {
  /** Every week asked for came back (a fill: every week after the trainer's), none extra. */
  weeksOk: boolean;
  /** Odd weeks A, even weeks B on an A/B block; no letters otherwise. */
  rotationOk: boolean;
  /** A/B: exercises in week A that week B doesn't use (0 = B repeats A); null on a same-every-week block. */
  abDiffer: number | null;
  /** Wild jumps between same-letter weeks (load > +15 % and > +2.5 kg, or > +10 kg; %1RM > +7.5; RPE > +1.5; sets ±3). */
  jumps: number;
  primaryOff: number;
  primaryInPrep: number;
  ruleBroken: number;
  /** Fill: the trainer's weeks came back exactly as written; null on a block. */
  lockedOk: boolean | null;
  detail: {
    weeks: string;
    jumps: string[];
    progress: { pairs: number; changed: number; added: number };
    a: string[];
    b: string[];
    blocks: BlockEval;
  };
}

const topSet = (e: DraftEx) => {
  const working = e.prescribedSets.filter((s) => s.type === "working");
  const sets = working.length ? working : e.prescribedSets;
  const max = (k: "targetWeightKg" | "percent1rm" | "targetRpe") => Math.max(0, ...sets.map((s) => s[k] ?? 0));
  return { sets: sets.length, reps: Math.max(...sets.map((s) => s.reps)), kg: max("targetWeightKg"), pct: max("percent1rm"), rpe: max("targetRpe") };
};

/** Same-letter week pairs: how many changed, first loads added, and every wild jump. */
function progression(weeks: DraftWeek[], alternate: boolean, nameOf: (e: DraftEx) => string) {
  const jumps: string[] = [];
  let pairs = 0;
  let changed = 0;
  let added = 0;
  for (const w of weeks) {
    const prev = [...weeks].reverse().find((p) => p.week < w.week && (!alternate || p.rotation === w.rotation));
    if (!prev) continue;
    pairs++;
    const before = new Map(prev.sessions.flatMap((s) => s.exercises.map((e) => [nameOf(e).toLowerCase(), topSet(e)] as const)));
    let differs = false;
    for (const s of w.sessions)
      for (const e of s.exercises) {
        const b = before.get(nameOf(e).toLowerCase());
        const a = topSet(e);
        if (!b) continue;
        if (JSON.stringify(a) !== JSON.stringify(b)) differs = true;
        const at = `W${prev.week}→W${w.week} ${nameOf(e)}`;
        // RPE-only → a load is a first load, not a jump
        if (b.kg === 0 && a.kg > 0) added++;
        else if (b.kg > 0 && ((a.kg > b.kg * 1.15 && a.kg - b.kg > 2.5) || a.kg - b.kg > 10)) jumps.push(`${at} ${b.kg}→${a.kg} kg`);
        if (b.pct > 0 && a.pct - b.pct > 7.5) jumps.push(`${at} ${b.pct}→${a.pct} %1RM`);
        if (b.rpe > 0 && a.rpe - b.rpe > 1.5) jumps.push(`${at} RPE ${b.rpe}→${a.rpe}`);
        if (Math.abs(a.sets - b.sets) >= 3) jumps.push(`${at} ${b.sets}→${a.sets} sets`);
      }
    if (differs) changed++;
  }
  return { pairs, changed, added, jumps };
}

/** Key-sorted JSON, so two equal weeks compare equal whatever the key order. */
const stable = (v: unknown) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));

/**
 * Score a validated block or fill draft against its case (eval:block): weeks
 * returned vs asked, A/B letters, A and B routines differ, same-letter weeks
 * progress without wild jumps, the session-block checks (evalBlocks), and on
 * a fill that the trainer's weeks come back unchanged. Pure; `catalog` names
 * the exercises a draft references by id. `lockedFrom`: the draft to judge the
 * trainer's weeks on — the merged fill before the role check, which may label
 * the trainer's weeks too (they are never written back, so that's no change).
 */
export function scoreDraft(
  draft: AiProgramDraft,
  fixture: EvalFixture,
  catalog: readonly Pick<CatalogEntry, "id" | "name">[] = [],
  opts: { lockedFrom?: AiProgramDraft } = {},
): DraftScore {
  const names = new Map(catalog.map((e) => [e.id, e.name]));
  const nameOf = (e: DraftEx) => e.exerciseName ?? (e.exerciseId ? names.get(e.exerciseId) ?? e.exerciseId : "?");
  const keys = (w: DraftWeek) => [...new Set(w.sessions.flatMap((s) => s.exercises.map((e) => nameOf(e).toLowerCase())))].sort();
  const alternate = fixture.block.alternate;
  const locked = new Set(fixture.kind === "fill" ? fixture.block.lockedWeeks ?? [] : []);

  const want = Array.from({ length: fixture.block.weeks }, (_, i) => i + 1).filter((w) => !locked.has(w));
  const got = draft.weeks.filter((w) => !w.locked).map((w) => w.week).sort((x, y) => x - y);
  const weeksOk = got.length === want.length && got.every((w, i) => w === want[i]);
  const rotationOk = draft.weeks.every((w) => (alternate ? w.rotation === rotationOfWeek(w.week) : w.rotation == null));

  const a = draft.weeks.find((w) => w.rotation === "A" && !w.locked) ?? draft.weeks.find((w) => w.rotation === "A");
  const b = draft.weeks.find((w) => w.rotation === "B" && !w.locked) ?? draft.weeks.find((w) => w.rotation === "B");
  const aKeys = a ? keys(a) : [];
  const bKeys = b ? keys(b) : [];
  const abDiffer = !alternate ? null : a && b ? aKeys.filter((x) => !bKeys.includes(x)).length : 0;

  const prog = progression(draft.weeks, alternate, nameOf);
  const blocks = evalBlocks(draft, nameOf);

  const lockedOk = lockedWeeksKept(opts.lockedFrom ?? draft, fixture);

  return {
    weeksOk,
    rotationOk,
    abDiffer,
    jumps: prog.jumps.length,
    primaryOff: blocks.primaryOff.length,
    primaryInPrep: blocks.primaryInPrep.length,
    ruleBroken: blocks.ruleBroken.length,
    lockedOk,
    detail: {
      weeks: `${got.length}/${want.length}`,
      jumps: prog.jumps,
      progress: { pairs: prog.pairs, changed: prog.changed, added: prog.added },
      a: aKeys,
      b: bKeys,
      blocks,
    },
  };
}

/**
 * Fill: every trainer's week is in the draft, locked and exactly as the program has it. Null on a block.
 * The runner scores the completeFill result, which puts the trainer's weeks back whatever the model sent, so on
 * a real run this can't fail today. Kept as a tripwire in case completeFill (or the runner) ever stops doing that.
 */
export function lockedWeeksKept(draft: AiProgramDraft, fixture: EvalFixture): boolean | null {
  if (!fixture.fill) return null;
  const locked = new Set(fixture.block.lockedWeeks ?? []);
  return fixture.fill.program.sessions
    .filter((w) => locked.has(w.week))
    .every((w) => {
      const back = draft.weeks.find((d) => d.week === w.week);
      return back?.locked === true && stable(back) === stable(programWeekToDraftWeek(w, { locked: true }));
    });
}

/** The checks a trainer would reject a draft on: every week, the letters, B ≠ A, the trainer's weeks kept. */
export const scorePasses = (s: DraftScore) => s.weeksOk && s.rotationOk && (s.abDiffer == null || s.abDiffer > 0) && s.lockedOk !== false;
