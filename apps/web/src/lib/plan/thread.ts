import type { ChatMessageDto, GenerationDto } from "$lib/api/types";
import { revisionChain } from "$lib/generation";

/**
 * The plan chat's thread, built from what the app already keeps (no table of its own):
 * the member's chat messages (the rows Draft chat shows) and their AI drafts. Pure, so the order and
 * the cleared-thread rule are tested without a page.
 */

export type PlanTimelineItem =
  | { type: "message"; id: string; at: string; message: ChatMessageDto }
  | { type: "draft"; id: string; at: string; generation: GenerationDto; version: number; label: string; tone: "busy" | "good" | "bad" | "quiet" };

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
 * already speaks for (a draft written from the brief, not from a chat revision). After New chat
 * (Clear) only drafts newer than the oldest visible message show, and the open draft chain, so a
 * cleared thread doesn't fill back up with old drafts. An empty thread shows nothing: the landing.
 */
export function planTimeline(messages: readonly ChatMessageDto[], gens: readonly GenerationDto[]): PlanTimelineItem[] {
  if (messages.length === 0) return [];
  const sorted = [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const oldest = sorted[0].createdAt;
  const spoken = new Set(messages.map((m) => m.generationId).filter((id): id is string => !!id));
  const open = openDraftChain(gens);

  const items: PlanTimelineItem[] = sorted.map((m) => ({ type: "message", id: m.id, at: m.createdAt, message: m }));
  for (const g of gens) {
    if (spoken.has(g.id)) continue;
    if (g.createdAt < oldest && !open.has(g.id)) continue;
    const version = revisionChain([...gens], g.id).length;
    items.push({ type: "draft", id: `draft-${g.id}`, at: g.createdAt, generation: g, version, ...draftEventLabel(g, version) });
  }
  // Stable: a message and a draft at the same instant keep the message first.
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => a.item.at.localeCompare(b.item.at) || a.i - b.i)
    .map(({ item }) => item);
}
