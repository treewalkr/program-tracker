import { createHash, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, trainers } from "@pt/db";
import {
  currentAiNote,
  feedbackHandle,
  pendingDownvote,
  ticketBasis,
  DEFAULT_FEEDBACK_AI_MODE,
  FEEDBACK_AI_MEDIUM_CAP,
  isOpenFeedback,
  type FeedbackAiConfidence,
  type FeedbackAiMode,
  type FeedbackAiVerdict,
  type FeedbackComment,
  type FeedbackItem,
} from "@pt/shared";
import { adminEmailFromEnv, authDisabled } from "./auth";
import { getDefaultTrainerId } from "./trainer";

/**
 * The feedback auto-reply agent. It runs off-server (a scheduled coding agent
 * on the owner's machine) and talks to `/v1/agent/feedback` with a bearer
 * token. Policy lives here, pure where it can be:
 *
 * - inbox: open tickets where the reporter spoke last (a reply, or an edit
 *   of their ticket) and the agent hasn't answered this version of it yet,
 *   or where the reporter gave the last AI answer 👎 (once per 👎)
 * - send vs draft: in auto mode every answer goes out alone, whatever its
 *   verdict or confidence — but at most one AI answer per reporter message,
 *   and an answer after a 👎 is always a draft; drafts mode drafts them all
 * - closing: the reporter only said thanks or "it's solved" — no reply, just
 *   a private note; "solved" in auto mode closes the ticket quietly
 *   (`mayResolve`), its duplicates' reporters still hear
 */

/**
 * The env admin's trainer id: ADMIN_EMAIL's row, or with auth off the oldest
 * trainer (who acts as admin). With several platform admins this stays the env
 * admin: the AI answers mode is one platform setting kept on that row (any
 * admin's PUT /v1/account/feedback-ai writes it there).
 */
export async function adminTrainerId(): Promise<string | null> {
  const email = adminEmailFromEnv();
  if (email) {
    const [row] = await db.select({ id: trainers.id }).from(trainers).where(eq(trainers.email, email));
    if (row) return row.id;
  }
  return authDisabled() ? getDefaultTrainerId() : null;
}

/** The admin's AI-answers setting — nobody else's is read. No admin row yet → the default. */
export async function feedbackAiMode(): Promise<FeedbackAiMode> {
  const id = await adminTrainerId();
  if (!id) return DEFAULT_FEEDBACK_AI_MODE;
  const [row] = await db.select({ mode: trainers.feedbackAiMode }).from(trainers).where(eq(trainers.id, id));
  return row?.mode ?? DEFAULT_FEEDBACK_AI_MODE;
}

/**
 * Constant-time check of an `Authorization: Bearer …` header against
 * FEEDBACK_AGENT_TOKEN. Hashing both sides first gives equal-length buffers,
 * so neither the token nor its length leaks through timing. Unset → never.
 */
export function agentTokenMatches(header: string | undefined | null, expected = process.env.FEEDBACK_AGENT_TOKEN): boolean {
  if (!expected) return false;
  const m = /^Bearer\s+(.+)$/i.exec(header ?? "");
  if (!m) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(m[1].trim()), digest(expected));
}

const publicReplies = (thread: FeedbackComment[]) =>
  thread.filter((c) => c.kind === "reply" && c.visibility === "public");
const byReporter = (item: FeedbackItem, c: FeedbackComment) =>
  c.authorKind === "human" && item.author !== null && c.author?.id === item.author.id;

/**
 * When the reporter last edited their own ticket, or null. Such an edit is
 * their latest word, like a reply; the admin's edits are not.
 */
const reporterEditedAt = (item: FeedbackItem): string | null =>
  item.editedAt && item.author !== null && item.editedBy?.id === item.author.id ? item.editedAt : null;

/**
 * Whether the agent should look at this ticket now. Pure; expects the admin
 * view (drafts included). The reporter spoke last — by a reply, or by editing
 * the ticket after the last answer — and nothing was answered for this version.
 */
export function needsAnswer(item: FeedbackItem): boolean {
  if (!isOpenFeedback(item.status)) return false;
  if (pendingDownvote(item)) return true;
  const last = publicReplies(item.thread).at(-1);
  const edited = reporterEditedAt(item);
  if (last && !byReporter(item, last) && !(edited && edited > last.createdAt)) return false;
  const basis = ticketBasis(item);
  return !item.thread.some((c) => c.authorKind === "ai" && c.aiMeta?.basis === basis);
}

/** Has an AI answer gone out since the reporter last wrote — replied, edited the ticket, or filed it? */
export function aiRepliedSinceReporter(item: FeedbackItem): boolean {
  const replies = publicReplies(item.thread);
  const from = replies.findLastIndex((c) => byReporter(item, c));
  const edited = reporterEditedAt(item);
  return replies.slice(from + 1).some((c) => c.authorKind === "ai" && !(edited && c.createdAt < edited));
}

/**
 * The confidence an answer is recorded with. `high` needs evidence — at
 * least one citation — and is never given to a verdict a person decides or
 * that waits on the reporter (bug, feature, needs_info): those are capped
 * to `medium`. Pure.
 */
export function cappedConfidence(answer: {
  verdict: FeedbackAiVerdict;
  confidence: FeedbackAiConfidence;
  citations: readonly string[];
}): FeedbackAiConfidence {
  if (answer.confidence !== "high") return answer.confidence;
  if (!answer.citations.some((c) => c.trim())) return "medium";
  return FEEDBACK_AI_MEDIUM_CAP.includes(answer.verdict) ? "medium" : "high";
}

export type AnswerOutcome = "sent" | "drafted";

/**
 * May a `closing` answer with `resolve` close the ticket? Only in auto mode,
 * and not while a 👎 waits — the reporter is unhappy with the last answer,
 * so a person looks first. Pure.
 */
export function mayResolve(mode: FeedbackAiMode, item: FeedbackItem): boolean {
  return mode === "auto" && !pendingDownvote(item);
}

/**
 * Send the reply on its own, or leave it as a draft for the admin. Pure.
 * Auto mode sends every verdict at every confidence; the reply itself says
 * how sure it is. A re-answer after a 👎 is always a draft, and so is a
 * second AI answer to the same reporter message.
 */
export function routeAnswer(mode: FeedbackAiMode, item: FeedbackItem): AnswerOutcome {
  if (mode !== "auto" || pendingDownvote(item)) return "drafted";
  return aiRepliedSinceReporter(item) ? "drafted" : "sent";
}

/** Verdicts the fix agent may take: something to change in the code. */
const FIXABLE_VERDICTS = new Set(["bug", "feature"]);

export type FixCandidate = { ok: true } | { ok: false; reason: string };

/**
 * May the fix agent take this ticket? Pure; expects the admin view. Only an
 * accepted ticket that isn't a duplicate, whose current AI note (same basis —
 * an edit since makes it stale) calls it a bug or feature with a ready,
 * low-risk fix plan. A recorded PR is the caller's to check: it may be
 * closed, and then the ticket is fair game again.
 */
export function fixCandidate(item: FeedbackItem): FixCandidate {
  const no = (reason: string): FixCandidate => ({ ok: false, reason });
  if (item.status !== "accepted") return no(`status ${item.status}`);
  if (item.duplicateOf) return no(`duplicate of ${feedbackHandle(item.duplicateOf.number)}`);
  const note = currentAiNote(item);
  if (!note) return no("no current AI note");
  const m = note.aiMeta;
  if (!FIXABLE_VERDICTS.has(m.verdict)) return no(`verdict ${m.verdict}`);
  if (m.risk !== "low") return no(`risk ${m.risk ?? "unrated"}`);
  if (!m.fixPlan?.length) return no("no fix plan");
  if (m.ready !== true) return no("not ready");
  return { ok: true };
}

/**
 * The version of a ticket the inbox waits on: its basis, plus the pending 👎
 * (if any) — a 👎 changes no text, but it is new work all the same.
 */
export function inboxVersion(item: FeedbackItem): string {
  const down = pendingDownvote(item);
  return down ? `${ticketBasis(item)}:down:${down.rating.at}` : ticketBasis(item);
}

/**
 * Fingerprint of the inbox: which tickets wait, at which version. It changes
 * exactly when there's new work (a new ticket, a reporter's reply, edit or 👎),
 * so a watcher can start the agent once per change. Empty inbox → "".
 */
export function inboxCursor(entries: { id: string; basis: string }[]): string {
  if (!entries.length) return "";
  const text = entries.map((e) => `${e.id}:${e.basis}`).sort().join(",");
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}
