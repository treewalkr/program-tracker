import {
  INSTRUCTION_PRESETS,
  MAX_AI_BLOCK_WEEKS,
  MIN_BLOCK_WEEKS,
  fillLockedWeeks,
  loggedWeeks,
  mentionsAlternating,
  weekRangeLabel,
  type SignalProgram,
  type WeeksChoice,
} from "@pt/shared";
import type { InstructionTemplateDto, ProgramDto, SessionLogDto, TrainerApi } from "$lib/api/types";
import {
  briefMeter,
  composeRequest,
  defaultBlockWeeks,
  defaultWeeksChoice,
  estimatedWaitSeconds,
  instructionsPreview,
  waitLabel,
  type BriefMeter,
  type LedgerRow,
} from "$lib/generateForm";
import { blockPulse, pulseSummary, weekOf } from "$lib/metrics";

/**
 * The plan chat's brief card, before it is sent: what the trainer sets (block length, Same or A/B
 * weeks, rules, the note) and what follows from it (the request body, the size meter, the A/B hint,
 * the wait). A thin layer over `generateForm.ts`, which the Generate page reads too, so both build
 * the same request from the same brief. Pure: the card and its tests read it without a page.
 *
 * Three modes, as the API has three kinds of draft:
 * - `block`: a whole new block (`POST /v1/ai/generate`);
 * - `week`: one week of the live program (`/generate` with `targetWeek`);
 * - `fill`: every week of the live program not yet logged or kept (`POST /v1/ai/fill`).
 */

export type BriefMode = "block" | "week" | "fill";

/** The hand-built ways to start a block (blank, copy, example, pasted notes, a scheme to start from): not an AI brief. */
export type HandStart = "blank" | "copy" | "example" | "paste" | "scheme";

/**
 * "Compare periodization schemes": every scheme to start a block from, as a card in the chat. The
 * landing sends it as a question (it starts no draft), so the page checks for it before Q&A. Only a
 * request for the list counts ("Compare periodization schemes", "Show me all the schemes"), not a
 * question that names a scheme ("Show me how Jonas is progressing on this scheme").
 */
export const schemeAsk = (text: string) =>
  /^(please\s+)?((show|list)\s+(me\s+)?(the\s+|all\s+|my\s+|every\s+)?(\w+\s+)?(periodi[sz]ation\s+|progression\s+)?schemes\b|compare\b.*\bschemes\b)/i.test(text.trim());

/**
 * What a "plan this" message asks for: an AI brief (and its mode), or a hand-built start. A week
 * brief always drafts the upcoming week; `asked` is the week the message named when it was another.
 */
export type BriefAsk = { kind: "brief"; mode: BriefMode; targetWeek: number | null; note: string; asked?: number } | { kind: "hand"; start: HandStart };

/** A live program, as a week brief reads it: its length and today's block week. */
export interface LiveWeeks {
  plannedWeeks: number;
  currentWeek: number;
}

/**
 * The week a week brief drafts: the upcoming one, as `POST /v1/ai/generate` takes no other (it
 * answers 422 "target week must be the upcoming week"). null when the block has no week left.
 */
export function upcomingWeek(live: LiveWeeks): number | null {
  const n = live.currentWeek + 1;
  return n <= live.plannedWeeks ? n : null;
}

/** The week brief's line when the trainer named a week that can't be drafted now; null when it can. */
export function weekNotice(asked: number | null | undefined, target: number | null): string | null {
  if (asked == null || asked === target) return null;
  return target ? `Only week ${target} can be drafted now.` : "No week is left to draft in this block.";
}

/** A message that only asks for the draft ("Draft week 5", "Plan Maya's next block") carries no note for the AI. */
const REQUEST_ONLY =
  /^(please\s+)?(plan|draft|write|generate|fill|build|re-?draft)\b[^.!?\n]{0,48}?\b(block|program|programme|week\s*\d+|weeks\s*\d+\s*[–-]\s*\d+(\s+in one go)?|the rest)\s*[.!]?$/i;

/**
 * Read a "plan this" message (typed, or an example prompt): which brief it opens, and the note it
 * carries. A live program turns "week N" into a week brief and "fill" into a fill; anything else is
 * a block brief. A week brief drafts the upcoming week whatever N says (`asked` keeps N when it
 * differs). Blank, copy, example, pasted-notes and compare-schemes starts are hand-built. The message
 * becomes the brief's note unless it only asks for the draft.
 */
export function briefAsk(text: string, live: LiveWeeks | null): BriefAsk {
  const t = text.trim();
  if (schemeAsk(t)) return { kind: "hand", start: "scheme" };
  if (/\bblank\b/i.test(t)) return { kind: "hand", start: "blank" };
  if (/\b(paste|notes?)\b/i.test(t) && /\b(paste|turn|from|into)\b/i.test(t)) return { kind: "hand", start: "paste" };
  if (/\bexample\b/i.test(t)) return { kind: "hand", start: "example" };
  if (/^(please\s+)?(copy|reuse)\b/i.test(t)) return { kind: "hand", start: "copy" };
  const note = REQUEST_ONLY.test(t) ? "" : t;
  if (live && /\bfill\b/i.test(t)) return { kind: "brief", mode: "fill", targetWeek: null, note };
  const week = live && !/\bblock\b/i.test(t) ? /\bweek\s*(\d{1,2})\b/i.exec(t) : null;
  if (week && live) {
    const n = Number(week[1]);
    const next = upcomingWeek(live);
    return n === next ? { kind: "brief", mode: "week", targetWeek: next, note } : { kind: "brief", mode: "week", targetWeek: next, note, asked: n };
  }
  return { kind: "brief", mode: "block", targetWeek: null, note };
}

export interface PlanBrief {
  mode: BriefMode;
  /** Block mode: weeks in the block (2–12). */
  weeks: number;
  /** Block mode: same routine every week, or A/B weeks. */
  choice: WeeksChoice;
  note: string;
  /** Block mode: the note goes as the block's standing direction. */
  keep: boolean;
  /** Rule ids turned on (`builtin:<key>` or the trainer's own). */
  selected: string[];
  /** Week mode: the week re-drafted. */
  targetWeek: number | null;
}

/** Built-in rules first (read-only, ids `builtin:<key>`), then the trainer's own, as on Generate. */
export function briefTemplates(own: readonly InstructionTemplateDto[]): InstructionTemplateDto[] {
  return [...INSTRUCTION_PRESETS.map((p) => ({ id: `builtin:${p.key}`, name: p.name, content: p.content, updatedAt: "" })), ...own];
}

/**
 * The brief a card opens with. Block length and Weeks start from the program the draft builds on
 * (its planned length, its A/B setting), else 4 weeks and the trainer's last Weeks choice. A
 * training signal's note and hinted rule ride in, as they do on Generate (a rule no longer in the
 * library is dropped).
 */
export function briefDefaults(i: {
  mode: BriefMode;
  current: Pick<ProgramDto, "phasing" | "weeks"> | null;
  lastChoice: WeeksChoice;
  templates: readonly InstructionTemplateDto[];
  note?: string | null;
  templateHint?: string | null;
  targetWeek?: number | null;
}): PlanBrief {
  const hint = i.templateHint && i.templates.some((t) => t.id === i.templateHint) ? [i.templateHint] : [];
  return {
    mode: i.mode,
    weeks: defaultBlockWeeks(i.current),
    choice: defaultWeeksChoice(i.current, i.lastChoice),
    note: i.note ?? "",
    keep: false,
    selected: hint,
    targetWeek: i.mode === "week" ? (i.targetWeek ?? null) : null,
  };
}

/** Fill mode: the weeks the AI writes and the ones it keeps (the trainer's and the logged ones). */
export function fillPlan(program: ProgramDto | null, logs: readonly SessionLogDto[]): { kept: number[]; writes: number[]; tooLong: boolean } {
  if (!program) return { kept: [], writes: [], tooLong: false };
  const kept = fillLockedWeeks(program.weeks, loggedWeeks(program as unknown as SignalProgram, logs));
  return { kept, writes: program.weeks.map((w) => w.week).filter((w) => !kept.includes(w)), tooLong: program.weeks.length > MAX_AI_BLOCK_WEEKS };
}

export interface BriefCheck {
  /** The rules ticked, in library order. */
  rules: InstructionTemplateDto[];
  /** composeRequest: what goes as `instructions` and what as the block direction. */
  request: { instructions: string; direction: string; directionTooLong: boolean };
  meter: BriefMeter;
  /** The note asks for A/B weeks while Weeks says same every week. */
  abHint: boolean;
  /** Block length is a whole number in 2–12. */
  weeksValid: boolean;
  /** Why Generate is off, in a sentence; null when it is on. */
  blocked: string | null;
  /** "about 4 min". */
  wait: string;
  /** The Generate button: "Draft 6 weeks", "Draft week 4", "Fill weeks 4–6". */
  go: string;
}

/** Everything the card shows that follows from the brief. */
export function briefCheck(
  b: PlanBrief,
  i: { templates: readonly InstructionTemplateDto[]; providerId: string; fill?: { writes: number[]; tooLong: boolean } | null },
): BriefCheck {
  const rules = i.templates.filter((t) => b.selected.includes(t.id));
  const asDirection = b.mode === "block" && b.keep;
  const request = composeRequest({ note: b.note, keep: asDirection, weekMode: b.mode === "week" ? (b.targetWeek ?? 0) || 1 : null, templates: rules });
  const meter = briefMeter({ instructions: request.instructions, note: b.note, keep: asDirection, templates: rules });
  const weeksValid = Number.isInteger(b.weeks) && b.weeks >= MIN_BLOCK_WEEKS && b.weeks <= MAX_AI_BLOCK_WEEKS;
  const abHint = b.mode === "block" && b.choice === "same" && mentionsAlternating(b.note);
  const writes = i.fill?.writes ?? [];
  const n = b.mode === "block" ? b.weeks : b.mode === "week" ? 1 : writes.length;

  let blocked: string | null = null;
  if (!i.providerId) blocked = "No AI model is set up.";
  else if (b.mode === "block" && !weeksValid) blocked = `AI drafts are ${MIN_BLOCK_WEEKS}–${MAX_AI_BLOCK_WEEKS} weeks. Longer blocks: build them by hand.`;
  else if (b.mode === "week" && !b.targetWeek) blocked = "No week is left to draft in this block.";
  else if (b.mode === "fill" && i.fill?.tooLong) blocked = `AI fills blocks of up to ${MAX_AI_BLOCK_WEEKS} weeks. Fill the rest by hand.`;
  else if (b.mode === "fill" && writes.length === 0) blocked = "Every week is yours or logged: nothing left to fill.";
  else if (request.directionTooLong) blocked = "A block direction is limited to 500 characters. Shorten it or untick Keep.";
  else if (meter.over) blocked = `The brief is ${meter.overBy.toLocaleString("en-US")} characters over the AI's limit.`;

  const go = b.mode === "week" ? `Draft week ${b.targetWeek ?? ""}`.trim() : b.mode === "fill" ? `Fill ${weekRangeLabel(writes)}` : `Draft ${n} week${n === 1 ? "" : "s"}`;
  return { rules, request, meter, abHint, weeksValid, blocked, wait: waitLabel(estimatedWaitSeconds(i.providerId, Math.max(1, n))), go };
}

/** The model the draft runs on, as the composer's model menu holds it. */
export interface BriefModel {
  providerId: string;
  model: string;
  effort: string;
}

/**
 * Send the brief: block and week drafts through `POST /v1/ai/generate`, a fill through
 * `POST /v1/ai/fill`. The held request resolves when the draft is written (or fails, or is
 * cancelled); the page wraps it in the app's generation watch.
 */
export function sendBrief(
  api: Pick<TrainerApi, "generate" | "fillProgram">,
  b: PlanBrief,
  i: { clientId: string; current: ProgramDto | null; check: BriefCheck; model: BriefModel },
) {
  const m = { providerId: i.model.providerId, model: i.model.model || undefined, effort: i.model.effort || undefined };
  const instructions = i.check.request.instructions || undefined;
  if (b.mode === "fill") {
    if (!i.current) throw new Error("No live program to fill.");
    return api.fillProgram({ clientId: i.clientId, programId: i.current.id, ...m, instructions });
  }
  if (b.mode === "week") {
    return api.generate({ clientId: i.clientId, basedOnProgramId: i.current?.id ?? null, targetWeek: b.targetWeek ?? undefined, ...m, instructions });
  }
  return api.generate({
    clientId: i.clientId,
    basedOnProgramId: i.current?.id ?? null,
    plannedWeeks: b.weeks,
    alternate: b.choice === "alternate",
    direction: i.check.request.direction || undefined,
    ...m,
    instructions,
  });
}

/** The prompt lines the AI gets from this brief (the card's "as the AI gets them" fold). */
export function briefPreview(b: PlanBrief, check: BriefCheck, current: Pick<ProgramDto, "direction"> | null, learned: string | null): string {
  return instructionsPreview({
    direction: b.mode === "block" ? check.request.direction : (current?.direction ?? ""),
    learned,
    instructions: check.request.instructions,
  });
}

/**
 * The ledger's block-plan line for a program: its week, the week's directive and target, and (for
 * a whole block) how the block has gone. The Generate page builds the same line.
 */
export function periodContextLine(current: ProgramDto | null, logs: SessionLogDto[], targetWeek: number | null): string | null {
  if (!current) return null;
  const w = targetWeek ?? weekOf(current, logs);
  const plan = current.phasing?.weeks?.find((x) => x.week === w) ?? null;
  const bits = [`week ${w} of ${current.phasing?.plannedWeeks ?? current.weeks.length}`];
  if (plan?.directive) bits.push(`directive ${plan.directive}`);
  if (plan?.target) {
    const labels: Record<string, string> = { overall_volume: "overall volume", rep_volume: "rep volume", intensity: "intensity" };
    bits.push(`target ${labels[plan.target.metric] ?? plan.target.metric.replace("_", " ")} ${plan.target.deltaPercent >= 0 ? "+" : ""}${plan.target.deltaPercent}%`);
  }
  const pulse = targetWeek ? null : pulseSummary(blockPulse(current, logs));
  if (pulse) bits.push(pulse);
  return bits.join(" · ");
}

/** The ledger folded to one line: "8 sources · 3 with nothing yet". */
export function ledgerFold(rows: readonly LedgerRow[]): string {
  const missing = rows.filter((r) => r.lamp === "gray").length;
  const n = rows.length;
  return `${n} source${n === 1 ? "" : "s"}${missing ? ` · ${missing} with nothing yet` : ""}`;
}

/** Weeks in words, as the chat says them: "Week 4", "Weeks 3–6", "Weeks 3, 5 and 6". */
export function weeksPhrase(weeks: readonly number[]): string {
  const w = [...new Set(weeks)].sort((a, b) => a - b);
  if (w.length === 0) return "";
  if (w.length === 1) return `Week ${w[0]}`;
  if (w.every((x, i) => i === 0 || x === w[i - 1] + 1)) return `Weeks ${w[0]}–${w[w.length - 1]}`;
  return `Weeks ${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`;
}

/** The card's heading: "Brief", "Week 4 brief", "Weeks 4–6 brief". */
export function briefHeading(b: PlanBrief, fillWrites: readonly number[] = []): string {
  if (b.mode === "week") return b.targetWeek ? `Week ${b.targetWeek} brief` : "Week brief";
  if (b.mode === "fill") return fillWrites.length ? `${weeksPhrase(fillWrites)} brief` : "Fill brief";
  return "Brief";
}
