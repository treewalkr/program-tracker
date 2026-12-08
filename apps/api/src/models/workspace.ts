/** Teams — the session's workspace (docs/teams-plan.md §6). Not a row of its own: it names a `trainers` id. */
import { t } from "elysia";
import { TEAM_CAPABILITIES, TEAM_ROLES } from "@pt/shared";

/** Where a session works, with what the person may do there. */
const workspace = t.Object({
  id: t.String(),
  name: t.String(),
  own: t.Boolean(),
  role: t.UnionEnum(TEAM_ROLES),
  capabilities: t.Array(t.UnionEnum(TEAM_CAPABILITIES)),
});

export const WorkspaceModel = {
  workspace,
  /** Where to work: a team the person is a live member of, or null for their own account. */
  switch: t.Object({ workspaceId: t.Union([t.Null(), t.String({ format: "uuid" })]) }),
  switched: t.Object({ workspace }),
};
