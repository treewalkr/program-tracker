import { MEMBER_ROLE_INFO, isMemberRole } from "@pt/shared";
import type { TeamEvent } from "$lib/api/admin";

const role = (r: string | null) => (r && isMemberRole(r) ? MEMBER_ROLE_INFO[r].label.toLowerCase() : (r ?? "member"));

/**
 * One line of a team's history (Platform → Trainers › Team, Settings → Team): what changed, without the actor or
 * the time, which the row shows beside it. The member's name is the one stored with the event,
 * so a deleted invite still reads.
 */
export function teamEventText(e: TeamEvent): string {
  const who = e.memberName ?? e.memberEmail ?? "a deleted trainer";
  switch (e.action) {
    case "team_created":
      return `Made the team ${e.to ?? ""}`.trim();
    case "team_renamed":
      return `Renamed the team from ${e.from ?? "?"} to ${e.to ?? "?"}`;
    case "team_closed":
      return `Dissolved ${e.from ?? "the team"}`;
    case "team_paused":
      return "Turned the owner's access off: the team is paused";
    case "team_resumed":
      return "Turned the owner's access back on: the team works again";
    case "member_added":
      return `Added ${who} as ${role(e.to)}`;
    case "member_removed":
      return `Removed ${who} (${role(e.from)})`;
    case "role_changed":
      return `Changed ${who} from ${role(e.from)} to ${role(e.to)}`;
    case "member_only_set":
      return `Made ${who} team-only`;
    case "member_only_cleared":
      return `Gave ${who} an account of their own`;
    case "member_invited":
      return `Invited ${who} as ${role(e.to)}`;
    case "invite_accepted":
      return `${who} joined as ${role(e.to)}`;
    case "invite_declined":
      return `${who} declined the invite`;
    case "invite_cancelled":
      return `Cancelled the invite to ${who}`;
    case "member_left":
      return `${who} left the team (${role(e.from)})`;
  }
}
