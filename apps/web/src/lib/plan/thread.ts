import type { AiDraftDto, ChatMessageDto, CoachingRuleDto, GenerationDto, ProgramDto } from "$lib/api/types";
import { revisionChain } from "$lib/generation";
import { weekdayDayMonth } from "$lib/programEdit";

/**
 * The plan chat's thread, built from what the app already keeps (no table of its own):
 * the member's chat messages (the rows Draft chat shows) and their AI drafts. Pure, so the order and
 * the cleared-thread rule are tested without a page.
 */

export type PlanTimelineItem =
  | { type: "message"; id: string; at: string; message: ChatMessageDto }
  | {
      type: "draft";
      id: string;
      at: string;
      generation: GenerationDto;
      version: number;
      label: string;
      tone: "busy" | "good" | "bad" | "quiet";
      /**
       * A first version (written from a brief, not revised from another draft): the thread shows it
       * as a draft card. Later versions no message speaks for (a block plan edit) are a quiet line.
       */
      card: boolean;
    }
  | {
      /** What the trainer decided on a draft: approved it, made its program live, or rejected it. */
      type: "event";
      id: string;
      at: string;
      kind: "approved" | "live" | "rejected";
      label: string;
      tone: "good" | "quiet";
      /** Approved or live: the program it made, which the line's Open program opens. */
      programId?: string;
    }
  | {
      /** A rule the AI learned in this conversation: waiting for the trainer, kept or dismissed. */
      type: "rule";
      id: string;
      at: string;
      rule: CoachingRuleDto;
    };

/** What the thread reads of a program: when it was made (approved) and made live. */
export type ThreadProgram = Pick<ProgramDto, "id" | "name" | "status" | "createdAt" | "activatedAt" | "startsOn">;

const NOUN: Record<GenerationDto["kind"], string> = { block: "Block", week: "Week", fill: "Fill" };

/** The one-line event a draft shows in the thread, by status. */
export function draftEventLabel(g: GenerationDto, version: number): { label: string; tone: "busy" | "good" | "bad" | "quiet" } {
  const name = `${NOUN[g.kind]} draft v${version}`;
  switch (g.status) {
    case "pending":
      return { label: `Writing ${NOUN[g.kind].toLowerCase()} draft v${version}…`, tone: "busy" };
    case "validated":
      return { label: `${name} ready to review`, tone: "good" };
    case "approved":
      return { label: `${name} approved`, tone: "good" };
    case "rejected":
      return { label: `${name} rejected`, tone: "quiet" };
    case "cancelled":
      return { label: `${name} cancelled`, tone: "quiet" };
    default:
      return { label: `${name} failed`, tone: "bad" };
  }
}

/** The ids of the open draft chain: the newest draft and its parents, while it is being written or waits for review. */
export function openDraftChain(gens: readonly GenerationDto[]): Set<string> {
  const newest = [...gens].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!newest || (newest.status !== "pending" && newest.status !== "validated")) return new Set();
  return new Set(revisionChain([...gens], newest.id).map((g) => g.id));
}

/**
 * One timeline in time order: every visible message, plus a line per AI draft that no message
 * already speaks for (a draft written from the brief, not from a chat revision). Only drafts newer
 * than the thread's start show (the oldest visible message, or `since`: a brief sent from this
 * page before any message was stored), plus the open draft chain, so a cleared thread doesn't fill
 * back up with old drafts. With no messages and no `since`, only the open draft chain shows: a
 * draft waiting for review keeps its card after a reload. Nothing at all: the landing.
 */
export function planTimeline(
  messages: readonly ChatMessageDto[],
  gens: readonly GenerationDto[],
  since: string | null = null,
  programs: readonly ThreadProgram[] = [],
  rules: readonly CoachingRuleDto[] = [],
  here: ReadonlySet<string> = new Set(),
): PlanTimelineItem[] {
  const sorted = [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const starts = [sorted[0]?.createdAt, since].filter((x): x is string => !!x).sort();
  const oldest = starts[0] ?? null;
  const spoken = new Set(messages.map((m) => m.generationId).filter((id): id is string => !!id));
  const open = openDraftChain(gens);

  const byId = new Map(programs.map((p) => [p.id, p]));
  const items: PlanTimelineItem[] = sorted.map((m) => ({ type: "message", id: m.id, at: m.createdAt, message: m }));
  for (const g of gens) {
    if (spoken.has(g.id)) continue;
    if (!open.has(g.id) && (oldest === null || g.createdAt < oldest)) continue;
    const version = revisionChain([...gens], g.id).length;
    const line = draftEventLabel(g, version);
    // An approved revision on its own line carries what its approved line would say (that line is skipped).
    const made = ownApprovedLine(g, spoken) ? byId.get(g.approvedProgramId ?? "") : undefined;
    if (made?.status === "draft") line.label += " · not live yet";
    items.push({ type: "draft", id: `draft-${g.id}`, at: g.createdAt, generation: g, version, card: !g.parentGenerationId, ...line });
  }
  for (const e of decisionEvents(gens, programs, spoken, messages)) if (oldest !== null && e.at >= oldest) items.push(e);
  // A rule shows at the time it was proposed, inside the thread; one learned on this visit always shows.
  for (const r of rules) if (here.has(r.id) || (oldest !== null && r.createdAt >= oldest)) items.push({ type: "rule", id: `rule-${r.id}`, at: r.createdAt, rule: r });
  // Stable: a message and a draft at the same instant keep the message first.
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => a.item.at.localeCompare(b.item.at) || a.i - b.i)
    .map(({ item }) => item);
}

/** An approved block revision that shows as its own draft line (no message speaks for it). */
const ownApprovedLine = (g: GenerationDto, spoken: ReadonlySet<string>) =>
  g.status === "approved" && g.kind === "block" && !!g.parentGenerationId && !spoken.has(g.id);

/**
 * The decisions on drafts, as thread lines: "Approved v3 · not live yet" when a block draft's
 * program was made (its `createdAt`), "Live from Mon 8 Dec · Strength Base A moved to the archive"
 * when that program went live (`activatedAt`; the program it built on, when that one is archived), and "Rejected v3" on a rejected version nothing was built from (at the version's
 * own time, or after the newest message about its chain, whichever is later: a rejection keeps no
 * time of its own). An approved or rejected version that already
 * shows as its own line says so there; a week or fill draft writes into the live program, so its program's times
 * aren't its own and only the draft's line speaks for it.
 */
export function decisionEvents(
  gens: readonly GenerationDto[],
  programs: readonly ThreadProgram[],
  spoken: ReadonlySet<string> = new Set(),
  messages: readonly ChatMessageDto[] = [],
): Extract<PlanTimelineItem, { type: "event" }>[] {
  const out: Extract<PlanTimelineItem, { type: "event" }>[] = [];
  const byId = new Map(programs.map((p) => [p.id, p]));
  for (const g of gens) {
    const version = () => revisionChain([...gens], g.id).length;
    if (g.status === "approved" && g.kind === "block" && g.approvedProgramId) {
      const p = byId.get(g.approvedProgramId);
      if (!p) continue;
      const v = version();
      // Approving never makes a block live: the line says so for good, and going live is its own line.
      if (!ownApprovedLine(g, spoken)) out.push({ type: "event", id: `approved-${g.id}`, at: p.createdAt, kind: "approved", label: `Approved v${v} · not live yet`, tone: "good", programId: p.id });
      if (p.activatedAt) {
        const basis = g.basedOnProgramId && g.basedOnProgramId !== p.id ? byId.get(g.basedOnProgramId) : undefined;
        const label = [p.startsOn ? `Live from ${weekdayDayMonth(p.startsOn)}` : "Live", basis?.status === "archived" ? `${basis.name} moved to the archive` : null];
        out.push({ type: "event", id: `live-${g.id}`, at: p.activatedAt, kind: "live", label: label.filter(Boolean).join(" · "), tone: "good", programId: p.id });
      }
    } else if (g.status === "rejected") {
      const built = gens.some((c) => c.parentGenerationId === g.id && c.status !== "failed_provider" && c.status !== "failed_validation" && c.status !== "cancelled");
      const ownLine = !!g.parentGenerationId && !spoken.has(g.id);
      if (built || ownLine) continue;
      const reason = g.rejectReason?.trim();
      const chain = new Set(revisionChain([...gens], g.id).map((c) => c.id));
      const at = messages.reduce((t, m) => (m.generationId && chain.has(m.generationId) && m.createdAt > t ? m.createdAt : t), g.createdAt);
      out.push({ type: "event", id: `rejected-${g.id}`, at, kind: "rejected", label: `Rejected v${version()}${reason ? ` · “${reason}”` : ""}`, tone: "quiet" });
    }
  }
  return out;
}

/**
 * The rules that belong in a member's thread: rules learned from this member's chat or notes
 * (`clientId` is theirs) that still stand (waiting or kept; a dismissed one is gone), plus every
 * rule learned or decided on this visit (`here`), which shows whatever became of it (kept for all
 * members drops the member's id; dismissed). Rules the trainer wrote are managed on /rules.
 */
export function threadRules(rules: readonly CoachingRuleDto[], clientId: string, here: ReadonlySet<string> = new Set()): CoachingRuleDto[] {
  return rules.filter((r) => here.has(r.id) || (r.source !== "manual" && r.clientId === clientId && r.status !== "retired"));
}

/** The AI's line above a rule card: what it learned the rule from. */
export function ruleLead(rule: Pick<CoachingRuleDto, "source">, first: string): string {
  return rule.source === "chat"
    ? "Here's the rule I'd take from that change. Change the wording if you like, then keep it."
    : `That sounds like something to remember for ${first}. Here's the rule I'd write. Change the wording if you like, then keep it.`;
}

/**
 * A built version that can teach a rule ("Remember this for next time?"): one built from a chat
 * request (a revision with its request), as the rule endpoint asks, and not asked yet. A rule
 * carries no link back to its version, so "asked" reads the thread's times: a rule learned from
 * chat (this member's, or one kept for all members) made after this version's message and before
 * the next version's message came from it, and its card already shows below.
 */
export function canRemember(
  m: Pick<ChatMessageDto, "id" | "kind" | "generationId" | "createdAt">,
  gens: readonly GenerationDto[],
  messages: readonly Pick<ChatMessageDto, "id" | "kind" | "createdAt">[] = [],
  rules: readonly Pick<CoachingRuleDto, "source" | "clientId" | "createdAt">[] = [],
  clientId: string | null = null,
): boolean {
  if (m.kind !== "draft" || !m.generationId) return false;
  const g = gens.find((x) => x.id === m.generationId);
  if (!g?.draft || !g.parentGenerationId || !g.revisionMessage) return false;
  const next = messages
    .filter((x) => x.kind === "draft" && x.id !== m.id && x.createdAt > m.createdAt)
    .reduce<string | null>((t, x) => (t === null || x.createdAt < t ? x.createdAt : t), null);
  return !rules.some(
    (r) => r.source === "chat" && (r.clientId === null || r.clientId === clientId) && r.createdAt >= m.createdAt && (next === null || r.createdAt < next),
  );
}

export type ProposalState = "open" | "building" | "built" | "superseded";

/**
 * Where each proposal in the thread stands, as Draft chat reads it: built once a version came from
 * it; building while its Build runs; open only for the newest proposal, unbuilt, on the draft the
 * canvas shows (`targetId`); every other one is superseded (a newer proposal or version replaced it).
 */
export function proposalStates(messages: readonly ChatMessageDto[], targetId: string | null, buildingId: string | null = null): Map<string, ProposalState> {
  const out = new Map<string, ProposalState>();
  let newest: ChatMessageDto | null = null;
  for (const m of messages) if (m.kind === "proposal" && m.proposal && (!newest || m.createdAt >= newest.createdAt)) newest = m;
  for (const m of messages) {
    if (m.kind !== "proposal" || !m.proposal) continue;
    if (m.proposal.builtGenerationId) out.set(m.id, "built");
    else if (m.id === buildingId) out.set(m.id, "building");
    else if (m.id === newest?.id && targetId !== null && m.proposal.parentGenerationId === targetId) out.set(m.id, "open");
    else out.set(m.id, "superseded");
  }
  return out;
}

/**
 * The newest written version in the chain `id` belongs to (its own descendants included): what the
 * canvas opens on for a `?draft=<id>` link. null when `id` has no written draft in its chain.
 */
export function chainTip(gens: readonly GenerationDto[], id: string): GenerationDto | null {
  let best: GenerationDto | null = null;
  for (const g of gens) {
    if (!g.draft || g.status === "pending") continue;
    if (!revisionChain([...gens], g.id).some((x) => x.id === id)) continue;
    if (!best || g.createdAt > best.createdAt) best = g;
  }
  return best;
}

/**
 * The follow-up prompts under the newest draft (the mock's chips): lighten its last hard week, and
 * ask why the main lift's scheme in that week. Each sends as a change or a question on the draft.
 */
export function draftFollowUps(draft: Pick<AiDraftDto, "weeks" | "phasing"> | null | undefined): string[] {
  const weeks = draft?.weeks ?? [];
  if (!weeks.length) return [];
  const deload = (w: number) => draft?.phasing?.weeks?.find((p) => p.week === w)?.directive === "deload";
  const hard = [...weeks].reverse().find((w) => !deload(w.week)) ?? weeks[weeks.length - 1];
  const out = [`Make week ${hard.week} lighter`];
  for (const s of hard.sessions) {
    for (const e of s.exercises) {
      if (e.block === "prep") continue;
      const sets = e.prescribedSets.filter((x) => x.type === "working");
      if (sets.length && sets[0].reps > 0) return [...out, `Why ${sets.length}×${sets[0].reps} in week ${hard.week}?`];
    }
  }
  return out;
}
