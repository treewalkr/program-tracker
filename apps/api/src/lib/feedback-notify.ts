import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db, emailLog, feedbackComments, feedbackItems, feedbackMutes, trainers } from "@pt/db";
import {
  feedbackEmailPrefs,
  feedbackHandle,
  type FeedbackAuthorKind,
  type FeedbackEmailPrefs,
  type FeedbackStatus,
} from "@pt/shared";
import { adminEmailFromEnv } from "./auth";
import { capabilitiesOf } from "./permissions";
import { appUrl, ensureEmailToken, unsubscribeUrl, type EmailEvent, type UnsubscribeScope } from "./email-links";
import { markdownEmailHtml, markdownEmailText } from "./email-markdown";
import { emailConfigured, sendEmail, type Email, type SendResult } from "./mailer";

/**
 * Feedback emails. Policy (who hears about what) is the pure `feedbackEmails`;
 * `notifyFeedback` loads the facts and sends, fire-and-forget after commit.
 *
 * - created → the admin and everyone else who answers feedback (`feedback.answer`:
 *             admins and support), unless they filed it
 * - reply   → everyone on the thread (reporter, admin, answerers, other repliers) but the author;
 *             an AI answer is labelled as one and invites the reporter to correct it
 *             (everyone else is told it went out, to review it). AI drafts
 *             and private notes never notify — only publishing one does.
 * - status  → the reporter, for accepted / in progress / won't fix / done (unless they made the change)
 * Nobody hears about their own actions. On top of that each person's own say:
 * `feedback_emails = false` silences everything, a muted ticket silences that
 * ticket, and the prefs turn off one kind of event (replies can also be
 * narrowed to "mine" — tickets the person filed, replied on or moved).
 */

export type FeedbackEvent =
  | { kind: "created"; itemId: string }
  /** `by`: who made it public when that isn't the comment's author (the admin sending an AI draft). */
  | { kind: "reply"; itemId: string; commentId: string; by?: string }
  /** `reasonId`: the reply posted with a Won't fix, quoted in its email. */
  | { kind: "status"; itemId: string; commentId: string; reasonId?: string | null };

export interface Person {
  id: string;
  name: string;
  email: string;
  /** Master switch. */
  feedbackEmails: boolean;
  prefs: FeedbackEmailPrefs;
  /** Muted this event's ticket. */
  muted: boolean;
  /** Filed this ticket, replied on it or changed its status. */
  inTicket: boolean;
  /** Secret for their unsubscribe links; null = not made yet (links left out). */
  token: string | null;
}

export interface FeedbackSnapshot {
  item: {
    id: string;
    number: number;
    comment: string;
    route: string;
    shippedIn: string | null;
  };
  reporter: Person | null;
  /** The env admin (ADMIN_EMAIL). */
  admin: Person | null;
  /** Everyone else with a platform role that answers feedback (DB admins, support), not disabled. */
  answerers?: Person[];
  /** Authors of replies on the thread, any order. */
  repliers: Person[];
  /** Who caused the event: the reporter for created, the comment's author otherwise. */
  actor: Person | null;
  /** The reply or status entry behind a reply/status event. */
  comment: { body: string | null; status: FeedbackStatus | null; authorKind: FeedbackAuthorKind } | null;
  /** Won't fix: the reason posted with it, as a public reply; null when none was given. */
  reason: string | null;
  appUrl: string;
}

const EMAILED_STATUSES: FeedbackStatus[] = ["accepted", "in_progress", "wontfix", "done"];

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const MUTED = "color:#656d76";

/**
 * The HTML shell every feedback email shares: a real document that declares
 * light and dark (so dark-mode clients don't guess), an explicit white canvas
 * for clients that invert, and a full-width content cell that wraps long URLs
 * and code instead of widening the message past a phone screen.
 */
function emailDocument(body: string): string {
  const dark = [
    ".pt-canvas{background:#0d1117 !important;color:#e6edf3 !important}",
    ".pt-muted,.pt-muted a{color:#9198a1 !important}",
    ".pt-quote{border-color:#3d444d !important}",
    ".pt-code{background:#161b22 !important;color:#e6edf3 !important}",
    ".pt-canvas a.pt-link{color:#4493f8 !important}",
  ].join("");
  return [
    `<!doctype html><html lang="en"><head><meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width,initial-scale=1">`,
    `<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">`,
    `<style>:root{color-scheme:light dark;supported-color-schemes:light dark}@media (prefers-color-scheme:dark){${dark}}</style>`,
    `</head><body class="pt-canvas" style="margin:0;padding:0;background:#ffffff">`,
    `<table role="presentation" class="pt-canvas" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#ffffff">`,
    `<tr><td class="pt-canvas" style="padding:16px;font:14px/1.5 -apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#1f2328;background:#ffffff;overflow-wrap:anywhere;word-break:break-word">`,
    `<div style="max-width:560px;overflow-wrap:anywhere;word-break:break-word">${body}</div>`,
    `</td></tr></table></body></html>`,
  ].join("");
}

const EVENT_PREF: Record<FeedbackEvent["kind"], { pref: EmailEvent; label: string }> = {
  created: { pref: "newTickets", label: "new-ticket" },
  reply: { pref: "replies", label: "reply" },
  status: { pref: "status", label: "status" },
};

interface Parts {
  lead: string;
  quote?: string;
  /** The quote is a thread reply, written in markdown: render it like the app does. */
  markdown?: boolean;
  after?: string;
}

/** Plain text and matching minimal HTML for one recipient — the links carry their token. */
function compose(snap: FeedbackSnapshot, kind: FeedbackEvent["kind"], to: Person, subject: string, parts: Parts, label: string): Email {
  const handle = feedbackHandle(snap.item.number);
  const link = `${snap.appUrl}/feedback#${handle}`;
  const settings = `${snap.appUrl}/settings/notifications`;
  const unsub = (scope: UnsubscribeScope) => (to.token ? unsubscribeUrl(snap.appUrl, to.token, scope) : null);
  const footer = [
    { label: `Mute ${handle}`, href: unsub({ kind: "ticket", itemId: snap.item.id }) },
    { label: `Stop ${EVENT_PREF[kind].label} emails`, href: unsub({ kind: "event", event: EVENT_PREF[kind].pref }) },
    { label: "Unsubscribe from all", href: unsub({ kind: "all" }) },
    { label: "Manage in Settings", href: settings },
  ].filter((l): l is { label: string; href: string } => l.href !== null);
  const quoteText = parts.quote && parts.markdown ? markdownEmailText(parts.quote) : (parts.quote ?? "");
  const text = [
    parts.lead,
    ...(parts.quote ? ["", ...quoteText.split("\n").map((l) => `  ${l}`)] : []),
    ...(parts.after ? ["", parts.after] : []),
    "",
    `Open ${handle}: ${link}`,
    "",
    "—",
    "Program Tracker feedback.",
    ...footer.map((l) => `${l.label}: ${l.href}`),
  ].join("\n");
  const html = emailDocument(
    [
      `<p style="margin:0 0 12px">${esc(parts.lead)}</p>`,
      parts.quote && parts.markdown
        ? `<div class="pt-quote" style="margin:0 0 12px;padding:2px 0 2px 12px;border-left:3px solid #d0d7de">${markdownEmailHtml(parts.quote)}</div>`
        : parts.quote
          ? `<blockquote class="pt-quote" style="margin:0 0 12px;padding:2px 0 2px 12px;border-left:3px solid #d0d7de;white-space:pre-wrap">${esc(parts.quote)}</blockquote>`
          : "",
      parts.after ? `<p style="margin:0 0 12px;white-space:pre-wrap">${esc(parts.after)}</p>` : "",
      // 12px + 20px line + 12px = a 44px tap target
      `<p style="margin:16px 0"><a href="${esc(link)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#1f883d;color:#ffffff;text-decoration:none;font-size:16px;line-height:20px;font-weight:600">Open ${handle}</a></p>`,
      `<div class="pt-muted" style="margin:24px 0 0;font-size:13px;line-height:20px;${MUTED}">`,
      `<p style="margin:0 0 4px">Program Tracker feedback</p>`,
      // one per line, each a full-height row, so a thumb can't hit the neighbour
      ...footer.map((l) => `<a href="${esc(l.href)}" style="display:block;padding:12px 0;${MUTED}">${esc(l.label)}</a>`),
      `</div>`,
    ].join(""),
  );
  const all = unsub({ kind: "all" });
  const headers = all ? { "List-Unsubscribe": `<${all}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined;
  const log = { trainerId: to.id, kind: `feedback.${kind}`, label: `${handle} · ${label}`, feedbackItemId: snap.item.id };
  return { to: to.email, subject, text, html, ...(headers ? { headers } : {}), log };
}

/** Who hears about an event, once each. Pure. */
export function feedbackRecipients(kind: FeedbackEvent["kind"], snap: FeedbackSnapshot): Person[] {
  const { actor } = snap;
  const wants = (p: Person): boolean => {
    if (!p.feedbackEmails || p.muted) return false;
    if (kind === "created") return p.prefs.newTickets;
    if (kind === "reply") return p.prefs.replies === "all" || (p.prefs.replies === "mine" && p.inTicket);
    return p.prefs.status;
  };
  const seen = new Set<string>();
  const filter = (people: (Person | null)[]) =>
    people.filter((p): p is Person => {
      if (!p || p.id === actor?.id || !wants(p)) return false;
      const key = p.email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const answerers = snap.answerers ?? [];
  if (kind === "created") return filter([snap.admin, ...answerers]);
  if (kind === "reply") return filter([snap.reporter, snap.admin, ...answerers, ...snap.repliers]);
  const status = snap.comment?.status;
  return status && EMAILED_STATUSES.includes(status) ? filter([snap.reporter]) : [];
}

/** Who gets which email for an event. Pure — no DB, no network. */
export function feedbackEmails(kind: FeedbackEvent["kind"], snap: FeedbackSnapshot): Email[] {
  const handle = feedbackHandle(snap.item.number);
  const { item, actor } = snap;
  const actorName = actor?.name ?? (snap.comment?.authorKind === "ai" ? "The AI assistant" : "Someone");
  const send = (subject: string, parts: Parts, label: string) =>
    feedbackRecipients(kind, snap).map((p) => compose(snap, kind, p, subject, parts, label));

  if (kind === "created") {
    return send(`[${handle}] New feedback from ${actorName}: "${clip(item.comment, 60)}"`, {
      lead: item.route ? `${actorName} left feedback on ${item.route}:` : `${actorName} filed a ticket:`,
      quote: item.comment.trim(),
    }, "New ticket");
  }

  if (kind === "reply" && snap.comment?.authorKind === "ai") {
    const answer = { quote: snap.comment.body?.trim() ?? "", markdown: true };
    const about = `${handle} ("${clip(item.comment, 80)}")`;
    // the reporter is the one it answers; the admin and other repliers are the people who review it
    return feedbackRecipients(kind, snap).map((p) =>
      p.id === snap.reporter?.id
        ? compose(snap, kind, p, `[${handle}] AI answer to your feedback`, {
            ...answer,
            lead: `The AI assistant answered ${about}:`,
            after: "This answer was written by an AI that read the app's code. If it's wrong or doesn't help, reply on the ticket to correct it and a person will take a look.",
          }, "AI answer")
        : compose(snap, kind, p, `[${handle}] AI answered ${snap.reporter ? `${snap.reporter.name}'s` : "a"} ticket`, {
            ...answer,
            lead: `The AI assistant answered ${about}${snap.reporter ? ` for ${snap.reporter.name}` : ""}:`,
            after: "It's already on the ticket. Open it to check the answer, and reply there if it needs correcting.",
          }, "AI answer"),
    );
  }

  if (kind === "reply") {
    return send(`[${handle}] ${actorName} replied`, {
      lead: `${actorName} replied on ${handle} ("${clip(item.comment, 80)}"):`,
      quote: snap.comment?.body?.trim() ?? "",
      markdown: true,
    }, "Reply");
  }

  const quote = item.comment.trim();
  const status = snap.comment?.status;
  if (status === "accepted") {
    return send(`[${handle}] Accepted — on the build list`, {
      lead: `${actorName} accepted your feedback:`,
      quote,
      after: "It's on the build list. You'll get another email when it ships.",
    }, "Accepted");
  }
  if (status === "in_progress") {
    return send(`[${handle}] In progress`, {
      lead: `${actorName} started working on your feedback:`,
      quote,
      after: "You'll get another email when it ships.",
    }, "In progress");
  }
  if (status === "wontfix") {
    return send(`[${handle}] Won't fix`, {
      lead: `${actorName} decided not to change this:`,
      quote,
      after: snap.reason ? `Reason: ${snap.reason}` : "Reply on the item if you want to talk it through.",
    }, "Won't fix");
  }
  if (status !== "done") return [];
  const version = item.shippedIn ? `v${item.shippedIn}` : null;
  return send(version ? `[${handle}] Shipped in ${version}` : `[${handle}] Done`, {
    lead: version ? `Your feedback shipped in ${version}:` : `${actorName} marked your feedback done:`,
    quote,
    after: "Thanks for pointing it out. Reload the app to get the latest version.",
  }, version ? `Shipped in ${version}` : "Done");
}

const personColumns = {
  id: trainers.id,
  name: trainers.name,
  email: trainers.email,
  feedbackEmails: trainers.feedbackEmails,
  prefs: trainers.feedbackEmailPrefs,
  token: trainers.emailToken,
};

async function snapshot(event: FeedbackEvent): Promise<FeedbackSnapshot | null> {
  const [item] = await db
    .select({
      id: feedbackItems.id,
      number: feedbackItems.number,
      comment: feedbackItems.comment,
      route: feedbackItems.route,
      shippedIn: feedbackItems.shippedIn,
      trainerId: feedbackItems.trainerId,
    })
    .from(feedbackItems)
    .where(eq(feedbackItems.id, event.itemId));
  if (!item) return null;

  const thread = await db
    .select({
      id: feedbackComments.id,
      trainerId: feedbackComments.trainerId,
      kind: feedbackComments.kind,
      body: feedbackComments.body,
      status: feedbackComments.status,
      authorKind: feedbackComments.authorKind,
    })
    .from(feedbackComments)
    // drafts and private notes are not part of the conversation anyone is emailed about
    .where(and(eq(feedbackComments.itemId, event.itemId), eq(feedbackComments.visibility, "public")));
  const comment = "commentId" in event ? (thread.find((c) => c.id === event.commentId) ?? null) : null;
  const reason = event.kind === "status" && event.reasonId ? (thread.find((c) => c.id === event.reasonId)?.body ?? null) : null;

  const adminEmail = adminEmailFromEnv();
  const ids = new Set<string>();
  if (item.trainerId) ids.add(item.trainerId);
  for (const c of thread) if (c.trainerId) ids.add(c.trainerId);
  const rows = ids.size ? await db.select(personColumns).from(trainers).where(inArray(trainers.id, [...ids])) : [];
  if (adminEmail && !rows.some((p) => p.email.toLowerCase() === adminEmail)) {
    rows.push(...(await db.select(personColumns).from(trainers).where(eq(trainers.email, adminEmail))));
  }
  // everyone else who answers feedback: a platform role with `feedback.answer`, access on
  const staff = (
    await db
      .select({ ...personColumns, role: trainers.platformRole })
      .from(trainers)
      .where(and(isNotNull(trainers.platformRole), isNull(trainers.disabledAt)))
  ).filter((p) => capabilitiesOf(p.role).includes("feedback.answer") && p.email.toLowerCase() !== adminEmail);
  const answererIds = new Set(staff.map((p) => p.id));
  for (const { role: _, ...p } of staff) if (!rows.some((r) => r.id === p.id)) rows.push(p);
  const muted = rows.length
    ? new Set(
        (
          await db
            .select({ trainerId: feedbackMutes.trainerId })
            .from(feedbackMutes)
            .where(and(eq(feedbackMutes.itemId, event.itemId), inArray(feedbackMutes.trainerId, rows.map((p) => p.id))))
        ).map((m) => m.trainerId),
      )
    : new Set<string>();
  const people: Person[] = rows.map((p) => ({
    ...p,
    prefs: feedbackEmailPrefs(p.prefs),
    muted: muted.has(p.id),
    inTicket: ids.has(p.id),
  }));
  const byId = new Map(people.map((p) => [p.id, p]));
  const admin = adminEmail ? (people.find((p) => p.email.toLowerCase() === adminEmail) ?? null) : null;
  const answerers = people.filter((p) => answererIds.has(p.id));

  const reporter = item.trainerId ? (byId.get(item.trainerId) ?? null) : null;
  const actorId = event.kind === "created" ? item.trainerId : event.kind === "reply" && event.by ? event.by : comment?.trainerId;
  return {
    item,
    reporter,
    admin,
    answerers,
    // a past replier hears more only while they're the reporter, the env admin, or still answer feedback
    repliers: thread
      .filter((c) => c.kind === "reply" && c.trainerId)
      .map((c) => byId.get(c.trainerId!)!)
      .filter((p) => p && (p.id === item.trainerId || p.id === admin?.id || answererIds.has(p.id))),
    actor: actorId ? (byId.get(actorId) ?? null) : null,
    comment: comment ? { body: comment.body, status: comment.status, authorKind: comment.authorKind } : null,
    reason: reason?.trim() || null,
    appUrl: appUrl(),
  };
}

/** Records a send attempt for the admin email log. A failed insert never blocks mail. */
async function logEmail(email: Email, result: SendResult): Promise<void> {
  if (!email.log) return;
  await db
    .insert(emailLog)
    .values({ ...email.log, error: result.sent ? null : result.reason })
    .catch((err) => console.error(`email: log insert failed — ${(err as Error).message}`));
}

const inFlight = new Set<Promise<void>>();

/**
 * Fire-and-forget: call after the DB commit, never await in a request. With
 * email unconfigured this returns at once without touching the DB.
 */
export function notifyFeedback(event: FeedbackEvent): void {
  if (!emailConfigured()) return;
  const run = (async () => {
    const snap = await snapshot(event);
    if (!snap) return;
    // links need each recipient's token: make any missing ones first
    for (const p of feedbackRecipients(event.kind, snap)) p.token ??= await ensureEmailToken(p.id);
    for (const email of feedbackEmails(event.kind, snap)) await logEmail(email, await sendEmail(email));
  })()
    .catch((err) => console.error(`email: feedback ${event.kind} notify failed — ${(err as Error).message}`))
    .finally(() => inFlight.delete(run));
  inFlight.add(run);
}

/** Tests: wait for every pending notification to finish. */
export async function settleFeedbackNotifications(): Promise<void> {
  while (inFlight.size) await Promise.all([...inFlight]);
}
