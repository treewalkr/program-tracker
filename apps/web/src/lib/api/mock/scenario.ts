import { capabilitiesOf, isPlatformRole } from "@pt/shared";
import type { PlanChatMode, SessionAccess, SessionFlags } from "../auth";

/**
 * The raw `?mock=` demo choice, kept for the tab in sessionStorage (its own key, apart from the
 * portal mock's), so a name set on one URL still holds after navigating. The trainer mock reads
 * it once, when it loads: `roster` swaps the three demo members for the 25-member roster
 * (bigRoster.ts). `?mock=off` clears it.
 */
const KEY = "pt.mock.trainer";

export function mockScenarioName(): string | null {
  if (typeof location === "undefined") return null;
  const asked = new URLSearchParams(location.search).get("mock");
  try {
    if (asked) sessionStorage.setItem(KEY, asked === "off" ? "" : asked);
    return sessionStorage.getItem(KEY) || null;
  } catch {
    return asked && asked !== "off" ? asked : null;
  }
}

const FLAGS_KEY = "pt.mock.flags";

/**
 * Feature flags for the demo, kept for the tab like the scenario: `?flags=plan_chat` switches the
 * plan chat on beside the old builder (both), `?flags=plan_chat_only` makes it replace the old
 * builder screens (a comma list, for more later), `?flags=off` clears them. Off by default, as on a
 * fresh server. Reads the load's URL, not `location`, so a client-side navigation counts.
 */
export function mockFlags(params: URLSearchParams): SessionFlags & { planChatMode: PlanChatMode } {
  const asked = params.get("flags");
  let on = asked && asked !== "off" ? asked : "";
  try {
    if (asked) sessionStorage.setItem(FLAGS_KEY, on);
    on = sessionStorage.getItem(FLAGS_KEY) ?? "";
  } catch {
    // no storage: the URL alone decides
  }
  const names = on.split(",").map((s) => s.trim());
  const planChatMode: PlanChatMode = names.includes("plan_chat_only") ? "only" : names.includes("plan_chat") ? "both" : "off";
  return { impersonation: false, planChat: planChatMode !== "off", planChatMode };
}

const ROLE_KEY = "pt.mock.role";

/**
 * The demo's platform role, kept for the tab like the flags: `?role=support`
 * shows the app as support (Platform → Trainers read-only, feedback answering,
 * no workspace settings), `?role=trainer` as an ordinary trainer, `?role=admin`
 * or `?role=off` back to the default — the demo is the admin, as AUTH_DISABLED is.
 */
export function mockAccess(params: URLSearchParams): SessionAccess {
  const asked = params.get("role");
  let role = asked && asked !== "off" ? asked : "";
  try {
    if (asked) sessionStorage.setItem(ROLE_KEY, role);
    role = sessionStorage.getItem(ROLE_KEY) ?? "";
  } catch {
    // no storage: the URL alone decides
  }
  if (role === "trainer") return { platformRole: null, capabilities: [] };
  return isPlatformRole(role) ? { platformRole: role, capabilities: capabilitiesOf(role) } : {};
}
