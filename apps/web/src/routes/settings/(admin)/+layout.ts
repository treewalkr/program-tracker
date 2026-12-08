import { redirect } from "@sveltejs/kit";
import { canOpenWorkspaceSettings } from "$lib/settingsNav";

/** Workspace settings need a capability that opens one (admins); trainers and support land back on their own settings. */
export const load = async ({ parent }) => {
  const { session } = await parent();
  if (!canOpenWorkspaceSettings(session)) redirect(307, "/settings");
};
