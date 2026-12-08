import { apiMode } from "$lib/api";
import { authApi, type SessionInvite } from "$lib/api/auth";
import { mockAnswerInvite } from "$lib/api/mock/scenario";
import { clearAllNewClientDrafts } from "$lib/newClientDraft";

/**
 * Join (accept) or decline a team owner's invite — the API's `/v1/auth/invites`, or the demo's
 * `?team=invited`. Joining lands in that team: a full reload home, since its ids and caches are
 * another account's. Declining changes nothing else (the notice drops the line).
 */
export async function answerTeamInvite(invite: SessionInvite, accept: boolean): Promise<void> {
  if (apiMode === "live") {
    if (accept) await authApi.acceptInvite(invite.workspaceId);
    else await authApi.declineInvite(invite.workspaceId);
  } else mockAnswerInvite(accept);
  if (!accept) return;
  clearAllNewClientDrafts();
  window.location.assign("/");
}
