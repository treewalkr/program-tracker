import type { AiDraftDto, ChatMessageDto, GenerationDto } from "$lib/api/types";
import { revisionChain } from "$lib/generation";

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
    };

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
export function planTimeline(messages: readonly ChatMessageDto[], gens: readonly GenerationDto[], since: string | null = null): PlanTimelineItem[] {
  const sorted = [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const starts = [sorted[0]?.createdAt, since].filter((x): x is string => !!x).sort();
  const oldest = starts[0] ?? null;
  const spoken = new Set(messages.map((m) => m.generationId).filter((id): id is string => !!id));
  const open = openDraftChain(gens);

  const items: PlanTimelineItem[] = sorted.map((m) => ({ type: "message", id: m.id, at: m.createdAt, message: m }));
  for (const g of gens) {
    if (spoken.has(g.id)) continue;
    if (!open.has(g.id) && (oldest === null || g.createdAt < oldest)) continue;
    const version = revisionChain([...gens], g.id).length;
    items.push({ type: "draft", id: `draft-${g.id}`, at: g.createdAt, generation: g, version, card: !g.parentGenerationId, ...draftEventLabel(g, version) });
  }
  // Stable: a message and a draft at the same instant keep the message first.
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => a.item.at.localeCompare(b.item.at) || a.i - b.i)
    .map(({ item }) => item);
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
