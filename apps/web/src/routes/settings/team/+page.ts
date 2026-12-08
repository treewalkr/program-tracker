import { redirect } from "@sveltejs/kit";
import { teamPageOn } from "$lib/settingsNav";

/** Settings → Team: teams on and this session in a team (its owner's, or one they work in); else your own settings. */
export const load = async ({ parent }) => {
  const { session } = await parent();
  if (!teamPageOn(session)) redirect(307, "/settings");
};
