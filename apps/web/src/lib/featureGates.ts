import { featureOn, sessionCan } from "$lib/access";
import type { Session } from "$lib/api/auth";
import { splitLang, withLang } from "$lib/portal/lang";

/**
 * Which entry points this account's features show (lib/access `featureOn`). A feature that is off
 * is hidden, not shown locked, and the API 404s its routes. A team role without the capability
 * (an assistant: no `ai.use`, no `clients.write`) hides them the same way (lib/roleGates). What stays whatever the features say:
 * reviewing and approving a draft that already exists, writing a program by hand, turning a
 * member's portal off (the API keeps that route open).
 */
export interface FeatureEntries {
  /**
   * AI writing (the `ai_drafts` feature): Ask AI (Draft chat), Generate / Draft next block / Generate
   * week N, Fill with AI, Draft again, drafting a weekly message, distilling preferences, "Remember
   * this for next time?". What was written stays: review, approve, edit, copy, delete.
   */
  aiDraft: boolean;
  /** Paste notes: Write program's Paste tab, the plan chat's paste start. */
  paste: boolean;
  /** The member's portal card and the Overview's portal column. */
  portal: boolean;
}

export const featureEntries = (session: Session | undefined): FeatureEntries => ({
  aiDraft: featureOn(session, "aiDrafts") && sessionCan(session, "ai.use"),
  paste: featureOn(session, "imports") && sessionCan(session, "ai.use"),
  portal: featureOn(session, "clientPortal") && sessionCan(session, "clients.write"),
});

/**
 * The member page's primary draft button: review a ready draft (always — it already exists),
 * else start one, which needs AI drafts. null = no button.
 */
export function draftAction(aiDraft: boolean, state: { draftReady: boolean; hasProgram: boolean }): "review" | "next" | "first" | null {
  if (state.draftReady) return "review";
  if (!aiDraft) return null;
  return state.hasProgram ? "next" : "first";
}

/** Where a direct visit to an AI screen goes while AI drafts are off: the member's page. null = the screen shows. */
export const aiScreenRedirect = (session: Session | undefined, clientId: string): string | null =>
  featureOn(session, "aiDrafts") && sessionCan(session, "ai.use") ? null : `/clients/${clientId}`;

/**
 * An old screen's load (lib/oldScreenLoad): Draft chat only starts AI drafting, so with AI drafts off
 * a visit lands on the member's page, in the page's language. AI Generate also reviews drafts that
 * exist, so it decides on the page once it knows (null here). null = the screen shows.
 */
export function aiScreenLoadRedirect(screen: string, session: Session | undefined, clientId: string | undefined, url: URL): string | null {
  if (screen !== "chat" || !clientId) return null;
  const to = aiScreenRedirect(session, clientId);
  if (!to) return null;
  const { lang } = splitLang(url.pathname);
  return lang ? withLang(to, lang) : to;
}

/**
 * A failed AI draft's way on (AI Generate): back to the version it revised, else run the same brief
 * again in this visit, else back to the settings — or, with AI writing off, back to the member,
 * since both of the last two only lead to starting a new draft.
 */
export function failedDraftAction(aiDraft: boolean, state: { hasParent: boolean; startedHere: boolean }): "previous" | "retry" | "settings" | "member" {
  if (state.hasParent) return "previous";
  if (!aiDraft) return "member";
  return state.startedHere ? "retry" : "settings";
}
