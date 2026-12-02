import { STALE_PENDING_MS, type GenerationKind, type GenerationStatus } from "./ai";
import { addDays } from "./importHistory";
import { blockAnchorDate, localDateOf, weekOf } from "./metrics";
import { COPY_LOAD_STEP_PERCENT } from "./progression";

/**
 * The plan chat (`/plan`): pure rules its thread list and landing read. No AI call lives here: the
 * ask-or-plan guess is a keyword rule, and every label comes from the member's program and latest
 * AI draft as `GET /v1/plan/threads` sends them.
 */

// ---------------------------------------------------------------------------
// Where a member's block stands
// ---------------------------------------------------------------------------

/** The program fields the block maths reads (an active program's anchor, as `blockAnchorDate`). */
export interface PlanBlockProgram {
  id: string;
  startsOn: string | null;
  activatedAt: string | null;
  createdAt: string;
  plannedWeeks: number;
}

/**
 * Today's block week (1-based) and the block's last day, from the same anchor every other block-week
 * window uses: `startsOn`, else the earlier of activation and the first log, else creation.
 * `firstLogDate` is the program's earliest log (YYYY-MM-DD), or null.
 */
export function planBlockPosition(
  p: PlanBlockProgram,
  firstLogDate: string | null,
  now = Date.now(),
): { week: number; endsOn: string } {
  const program = { id: p.id, clientId: null, name: "", status: "active", weeks: [], startsOn: p.startsOn, activatedAt: p.activatedAt, createdAt: p.createdAt };
  const logs = firstLogDate ? [{ programId: p.id, date: firstLogDate.slice(0, 10), sets: [] }] : [];
  const anchor = blockAnchorDate(program, logs).slice(0, 10);
  return { week: weekOf(program, logs, now), endsOn: addDays(anchor, Math.max(1, p.plannedWeeks) * 7 - 1) };
}

/** One member's row in the thread list: the fields `planThreadState` and the landing read. */
export interface PlanThreadLike {
  program: {
    name: string;
    status: "draft" | "active" | "archived";
    /** Today's block week for an active program; null otherwise. */
    week: number | null;
    plannedWeeks: number;
    /** An active program's last day (YYYY-MM-DD); null otherwise. */
    endsOn: string | null;
    /** The block's set first day (YYYY-MM-DD), if it has one. */
    startsOn?: string | null;
  } | null;
  /** The member's newest AI draft, whatever its status. */
  generation: {
    kind: GenerationKind;
    status: GenerationStatus;
    /** 1-based revision-chain length (v1 = the first draft). */
    version: number;
    createdAt: string;
  } | null;
}

/**
 * The member's stage, which picks the landing's greeting and chips:
 * - `first`: no program yet, or only a hand draft;
 * - `next`: the block is in its last week or over (or finished and archived);
 * - `mid`: a live block with weeks still to go.
 */
export type PlanStage = "first" | "next" | "mid";

/** An active block's first day while it is still ahead (YYYY-MM-DD); null once it has started. */
export function planStartsLater(p: { status: string; startsOn?: string | null } | null, now = Date.now()): string | null {
  const day = p?.status === "active" ? p.startsOn?.slice(0, 10) : null;
  return day && day > localDateOf(now) ? day : null;
}

export function planStage(t: Pick<PlanThreadLike, "program">): PlanStage {
  const p = t.program;
  if (!p || p.status === "draft") return "first";
  if (p.status === "active" && p.week != null && p.week < p.plannedWeeks) return "mid";
  return "next";
}

export type PlanThreadKind = "writing" | "draft" | "live" | "due" | "none";

export interface PlanThreadState {
  kind: PlanThreadKind;
  /** Short status: "Writing…", "Draft v2", "Live", "Next block due", "Needs a plan". */
  label: string;
  /** The thread row's second line: "Strength II · week 3 of 6". */
  detail: string;
  /** Sorts the row under "Needs a plan" in the thread list. */
  needsPlan: boolean;
}

const KIND_NOUN: Record<GenerationKind, string> = { block: "Block", week: "Week", fill: "Fill" };

/**
 * A member's thread status, newest first: an AI draft being written, an AI draft waiting for review,
 * then the program (live mid-block, due a next block, or none). A pending draft older than
 * `STALE_PENDING_MS` is dead, as the rest of the app treats it.
 */
export function planThreadState(t: PlanThreadLike, now = Date.now()): PlanThreadState {
  const g = t.generation;
  const p = t.program;
  if (g?.status === "pending" && now - Date.parse(g.createdAt) < STALE_PENDING_MS) {
    return { kind: "writing", label: "Writing…", detail: `${KIND_NOUN[g.kind]} draft · writing…`, needsPlan: true };
  }
  if (g?.status === "validated") {
    return { kind: "draft", label: `Draft v${g.version}`, detail: `${KIND_NOUN[g.kind]} draft v${g.version} · not approved`, needsPlan: true };
  }
  const later = planStartsLater(p, now);
  if (p && later) {
    return { kind: "live", label: `Starts ${shortDay(later)}`, detail: `${p.name} · starts ${shortDay(later)}`, needsPlan: false };
  }
  if (p?.status === "active" && p.week != null) {
    if (p.week < p.plannedWeeks) {
      return { kind: "live", label: "Live", detail: `${p.name} · week ${p.week} of ${p.plannedWeeks}`, needsPlan: false };
    }
    const ends = p.endsOn ? ` ${p.week > p.plannedWeeks ? "ended" : "ends"} ${shortDay(p.endsOn)}` : " · last week";
    return { kind: "due", label: "Next block due", detail: `${p.name}${ends}`, needsPlan: true };
  }
  if (p?.status === "draft") return { kind: "none", label: "Needs a plan", detail: `${p.name} · draft, not live`, needsPlan: true };
  return { kind: "none", label: "Needs a plan", detail: p ? `${p.name} · finished` : "First block · not started", needsPlan: true };
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-30" → "Sun 30 Nov". */
export function shortDay(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

// ---------------------------------------------------------------------------
// Ask or plan
// ---------------------------------------------------------------------------

export type PlanIntent = "ask" | "plan";

/** Polite lead-ins stripped before the first word is read ("Could you draft…" reads as "draft…"). */
const LEAD_IN = /^(please|pls|ok(ay)?|so|now|hey|hi|then|and|also|can you|could you|would you|will you|let'?s|lets|i('d| would)? (like|want) (you )?to|i need (you )?to|help me|go ahead and|time to)\b[\s,]*/i;
/** The lead-ins that make what follows a request ("Could you draft week 4?"), not filler ("so", "ok"). */
const REQUEST = /^(please|pls|can you|could you|would you|will you|let'?s|lets|i('d| would)? (like|want)|i need|help me|go ahead and|time to)\b/i;
/** Verbs that start a request for a draft or a change. */
const PLAN_VERB = /^(plan|draft|build|create|generate|fill|start|copy|reuse|program|set up|put|swap|replace|move|turn|redo|rewrite|prepare|design|lay out|map out)\b/i;
/** Everyday verbs that start a plan request only with a plan noun after them ("Write a deload week", not "Write me a summary"). */
const SOFT_VERB = /^(make|add|write)\b/i;
/** Words that open a message and also name a plan ("Draft v2 looks heavy?"): with a closing `?` and no request lead-in, a question. */
const PLAN_NOUN_START = /^(plan|draft|program|programme)\b/i;
/** Opening words of a question. */
const QUESTION = /^(why|what|what's|whats|how|who|when|where|which|does|do|did|is|are|was|were|can|could|should|would|will|has|have|tell me|show me|explain|compare)\b/i;
/** Plan verb + plan noun anywhere: "…and draft the next block for her". */
const PLAN_PHRASE = /\b(plan|draft|write|build|make|add|create|generate|fill)\b[^.?!]{0,40}\b(block|week|weeks|program|programme|plan|draft|mesocycle|cycle)\b/i;

/** Thai: a request for a plan, anywhere in the message (Thai has no spaces between words; ร่างกาย is "body"). */
const THAI_PLAN = /(วางแผน|ร่าง(?!กาย)|จัดโปรแกรม|เขียนโปรแกรม|ทำโปรแกรม|(?:วาง|จัด|เขียน|ทำ)\s*(?:program|programme|block|บล็อก|โปรแกรม))/i;
/** Thai: a question word at the end (before a polite particle), or a question mark. */
const THAI_QUESTION = /(ไหม|มั้ย|มั๊ย|หรือเปล่า|รึเปล่า|ยังไง|อะไร|เท่าไร|เท่าไหร่|กี่\S{0,8})\s*(ครับ|คับ|ค่ะ|คะ|จ้ะ|นะ)?\s*$|[?？]\s*$/;
const THAI = /[\u0E00-\u0E7F]/;

/**
 * Whether a typed message asks a question ("ask", Q&A) or asks for a draft ("plan"). A keyword rule,
 * no AI call: a request led by a plan verb ("Draft week 4", "Could you plan Ada's next block") is a
 * plan; a question ("How did week 3 go?", "Which scheme fits next?", "Draft v2 looks heavy?") is an
 * ask, even when it names a block. Thai reads by its plan verbs (วางแผน, ร่าง, จัดโปรแกรม…) and its
 * question words at the end (ไหม, ยังไง, กี่…). Anything unclear is an ask: a wrong ask costs one tap to switch,
 * a wrong plan an AI draft.
 */
export function planIntent(text: string): PlanIntent {
  let s = text.trim();
  if (!s) return "ask";
  if (THAI.test(s)) return THAI_QUESTION.test(s) ? "ask" : THAI_PLAN.test(s) ? "plan" : "ask";
  let request = false;
  for (let i = 0; i < 3; i++) {
    const next = s.replace(LEAD_IN, "");
    if (next === s) break;
    if (REQUEST.test(s)) request = true;
    s = next;
  }
  if (!request && s.endsWith("?") && PLAN_NOUN_START.test(s)) return "ask";
  if (SOFT_VERB.test(s)) return PLAN_PHRASE.test(s) ? "plan" : "ask";
  if (PLAN_VERB.test(s)) return "plan";
  if (QUESTION.test(s) || s.endsWith("?")) return "ask";
  return PLAN_PHRASE.test(s) ? "plan" : "ask";
}

// ---------------------------------------------------------------------------
// The landing: greeting, action chips and their example prompts
// ---------------------------------------------------------------------------

/** What the landing knows about the member. */
export interface PlanLandingContext {
  firstName: string;
  stage: PlanStage;
  /** The current (or last) program's name; null when there is none. */
  programName: string | null;
  /** Today's block week of a live program; null otherwise. */
  week: number | null;
  plannedWeeks: number | null;
  sessionsPerWeek: number | null;
  /** A live block's first day while it is still ahead (`planStartsLater`); null or absent once started. */
  startsOn?: string | null;
  /** The program is a draft, not live yet (`programName` names it). */
  draft?: boolean;
}

/** One example prompt under a chip. `prompt` is what is sent; `intent` says what it starts. */
export interface PlanChipItem {
  title: string;
  sub?: string;
  /** A small green tag on the item ("Suggested", "Next up"). */
  pill?: string;
  prompt: string;
  intent: PlanIntent;
}

/** An action chip under the composer: opens its example prompts, or starts its own prompt. */
export interface PlanChip {
  key: string;
  label: string;
  icon: "sparkle" | "layers" | "file" | "comment" | "swap";
  items?: PlanChipItem[];
  /** For a chip without items: the prompt it sends. */
  prompt?: string;
  intent?: PlanIntent;
}

/** The landing's greeting, by stage. */
export function landingGreeting(c: PlanLandingContext): string {
  if (c.stage === "first" && c.draft && c.programName) return `${c.firstName}'s ${c.programName} is a draft, not live yet`;
  if (c.stage === "first") return `Let's plan ${c.firstName}'s first block`;
  if (c.startsOn && c.programName) return `${c.firstName}'s ${c.programName} starts ${shortDay(c.startsOn)}`;
  if (c.stage === "mid" && c.week != null && c.programName) return `${c.firstName} is in week ${c.week} of ${c.programName}`;
  return `What's next for ${c.firstName}?`;
}

const asks = (c: PlanLandingContext): string[] =>
  c.stage === "first"
    ? [`What do we know about ${c.firstName} so far?`, `What should week 1 look out for?`, `Which periodization fits ${c.firstName}?`]
    : c.stage === "mid"
      ? [`How did week ${Math.max(1, (c.week ?? 2) - 1)} go?`, `Which sessions did ${c.firstName} miss this block?`, `How is ${c.firstName}'s main lift moving?`]
      : [`How has ${c.firstName}'s squat moved this block?`, `Which sessions did ${c.firstName} miss?`, `Which periodization fits ${c.firstName} next?`];

/**
 * The landing's chips for the member's stage:
 * - `first`: Plan first block, From an example, Paste notes, Ask;
 * - `next`: Plan next block, Reuse a block, Paste notes, Ask;
 * - `mid`: Draft week N (with Fill the rest), Ask; a fully written block gets Ask alone.
 */
export function landingChips(c: PlanLandingContext): PlanChip[] {
  const ask: PlanChip = {
    key: "ask",
    label: `Ask about ${c.firstName}`,
    icon: "comment",
    items: asks(c).map((q) => ({ title: q, prompt: q, intent: "ask" as const })),
  };
  const per = c.sessionsPerWeek ? `${c.sessionsPerWeek} sessions a week` : null;
  const paste: PlanChip = { key: "paste", label: "Paste notes", icon: "file", prompt: "Turn my notes into a block", intent: "plan" };

  if (c.stage === "mid") {
    const n = (c.week ?? 0) + 1;
    const last = c.plannedWeeks ?? n;
    if (n > last) return [ask];
    const items: PlanChipItem[] = [
      { title: `Draft week ${n}`, sub: [c.programName, `week ${n} of ${last}`].filter(Boolean).join(" · "), pill: "Next up", prompt: `Draft week ${n}`, intent: "plan" },
    ];
    if (n < last) items.push({ title: `Fill weeks ${n}–${last} in one go`, prompt: `Fill weeks ${n}–${last}`, intent: "plan" });
    return [{ key: "week", label: `Draft week ${n}`, icon: "sparkle", items }, ask];
  }

  const first = c.stage === "first";
  const planPrompt = first ? `Plan ${c.firstName}'s first block` : `Plan ${c.firstName}'s next block`;
  const plan: PlanChip = {
    key: "plan",
    label: first ? "Plan first block" : "Plan next block",
    icon: "sparkle",
    items: [
      { title: planPrompt, sub: [per, first ? "from the intake" : "from the logged block"].filter(Boolean).join(" · "), pill: "Suggested", prompt: planPrompt, intent: "plan" },
      { title: "Compare periodization schemes", sub: `Every scheme you can start from, best fit for ${c.firstName} first`, prompt: "Compare periodization schemes", intent: "ask" },
      { title: "Start from a blank draft", sub: per ? `Empty weeks, ${per}` : "Empty weeks to fill by hand", prompt: "Start a blank draft", intent: "plan" },
    ],
  };
  if (first) {
    const example: PlanChip = { key: "example", label: "From an example", icon: "layers", prompt: "Start from an example", intent: "plan" };
    return [plan, example, paste, ask];
  }
  const reuse: PlanChip = {
    key: "reuse",
    label: "Reuse a block",
    icon: "swap",
    items: [
      ...(c.programName ? [{ title: `Copy ${c.programName} and move the loads up`, sub: `Same sessions · working weights +${COPY_LOAD_STEP_PERCENT}% · same RPE targets`, prompt: `Copy ${c.programName} and move the loads up`, intent: "plan" as const }] : []),
      { title: "Start from an example", sub: `Examples that fit ${c.firstName}`, prompt: "Start from an example", intent: "plan" },
    ],
  };
  return [plan, reuse, paste, ask];
}

/**
 * The three starter prompts under the chips (as Draft chat's empty state offers). A member with no
 * block yet gets questions about the intake, not about lifts and sessions they haven't logged.
 */
export function landingStarters(c: Pick<PlanLandingContext, "firstName" | "sessionsPerWeek" | "stage">): string[] {
  const draft = `Draft a 6-week block for ${c.firstName}${c.sessionsPerWeek ? `, ${c.sessionsPerWeek} sessions a week` : ""}`;
  if (c.stage === "first") {
    return [`What should ${c.firstName}'s first block focus on?`, `What do ${c.firstName}'s goals and limits mean for week 1?`, draft];
  }
  return [`How has ${c.firstName}'s back squat e1RM moved over the last 4 weeks?`, `Which sessions did ${c.firstName} miss this block?`, draft];
}
