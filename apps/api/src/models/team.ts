/** The owner's team (docs/teams-plan.md 4c) — bodies derived from the `trainers` columns. See ./shared.ts. */
import { t } from "elysia";
import { MEMBER_ROLES } from "@pt/shared";
import { nonNull } from "../utility";
import { TrainerInsert, TrainerUpdate, oneOf } from "./shared";

export const TeamModel = {
  /** Rename the team. Making a team or closing one stays with the platform admin. */
  rename: t.Object({ name: nonNull(TrainerUpdate.properties.teamName) }),
  /** Invite by email: someone new (a team-only invite) or an existing trainer — the answer is the same either way. */
  invite: t.Object({ email: TrainerInsert.properties.email, role: oneOf(MEMBER_ROLES) }),
  setRole: t.Object({ role: oneOf(MEMBER_ROLES) }),
};
