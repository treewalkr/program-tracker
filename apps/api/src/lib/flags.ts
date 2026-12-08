import { eq, inArray } from "drizzle-orm";
import { appSettings, db } from "@pt/db";

/**
 * Feature flags: platform-wide switches the admin sets in Settings → Admin →
 * Features. Each is an `app_settings` row keyed `flag:<name>`; no row means off.
 *
 * Most flags are on/off. `plan_chat` is a three-way mode: `off` (old builder
 * only), `both` (plan chat beside the old builder) and `only` (plan chat
 * replaces the old program-building screens). Stored as jsonb: `true` is the
 * first "on" value (`on`, or `both` for plan_chat — what a plain on meant before
 * the mode existed), `false` or no row is `off`, any other value is its string
 * (`"only"`). So rows written before the mode keep their meaning, and no
 * migration is needed.
 *
 * An env kill switch beats the stored value: `<NAME>=off` (e.g.
 * `IMPERSONATION=off`, `PLAN_CHAT=off`) turns a flag off without touching
 * the DB, for an incident. Reads are not cached: callers ask once per request at most.
 */

export const FLAGS = ["impersonation", "plan_chat", "teams"] as const;
export type FlagName = (typeof FLAGS)[number];

/** Each flag's values, off first, then the value a stored `true` means. */
export const FLAG_VALUES = {
  impersonation: ["off", "on"],
  plan_chat: ["off", "both", "only"],
  /** Teams of trainers: members work inside an owner's account (docs/teams-plan.md). Kill: TEAMS=off. */
  teams: ["off", "on"],
} as const satisfies Record<FlagName, readonly ["off", string, ...string[]]>;
export type FlagValue<N extends FlagName = FlagName> = (typeof FLAG_VALUES)[N][number];
/** The plan chat's mode: old builder only, both side by side, or plan chat only. */
export type PlanChatMode = FlagValue<"plan_chat">;
/** Every value any flag takes, for the PUT body. */
export const ALL_FLAG_VALUES = ["off", "on", "both", "only"] as const satisfies readonly FlagValue[];

export const isFlagName = (name: string): name is FlagName => (FLAGS as readonly string[]).includes(name);
export const isFlagValue = <N extends FlagName>(name: N, value: string): value is FlagValue<N> =>
  (FLAG_VALUES[name] as readonly string[]).includes(value);

const keyOf = (name: FlagName) => `flag:${name}`;
/** The value a stored `true` (and a plain `on: true` from the API) means. */
const onValue = <N extends FlagName>(name: N) => FLAG_VALUES[name][1] as FlagValue<N>;

/** A stored jsonb value as the flag's value: `true` = its "on", a known string as is, anything else off. */
export function decodeFlag<N extends FlagName>(name: N, raw: unknown): FlagValue<N> {
  if (raw === true) return onValue(name);
  if (typeof raw === "string" && isFlagValue(name, raw)) return raw;
  return "off";
}

/** What goes in the jsonb: `false` for off, `true` for the "on" value (what older code reads), else the string. */
export function encodeFlag<N extends FlagName>(name: N, value: FlagValue<N>): boolean | string {
  if (value === "off") return false;
  return value === onValue(name) ? true : value;
}

/** True when the env kill switch (`<NAME>=off`) forces the flag off. */
export const flagKilled = (name: FlagName, env: Record<string, string | undefined> = process.env) =>
  env[name.toUpperCase()]?.trim().toLowerCase() === "off";

interface FlagStateOf<N extends FlagName> {
  name: N;
  /** The stored choice, whatever the env says. */
  value: FlagValue<N>;
  /** What the app acts on: stored as anything but off, and not killed by env. */
  enabled: boolean;
  /** Stored as anything but off, whatever the env says (the pre-mode field, kept for older web builds). */
  stored: boolean;
  /** The env kill switch is set, so the stored value is ignored. */
  killed: boolean;
  updatedAt: string | null;
}
export type FlagState = { [N in FlagName]: FlagStateOf<N> }[FlagName];

function stateOf<N extends FlagName>(name: N, value: FlagValue<N>, updatedAt: string | null): FlagStateOf<N> {
  const killed = flagKilled(name);
  const stored = value !== "off";
  return { name, value, enabled: stored && !killed, stored, killed, updatedAt };
}

/** Every known flag's state, in FLAGS order. */
export async function listFlags(): Promise<FlagState[]> {
  const rows = await db
    .select({ key: appSettings.key, value: appSettings.value, updatedAt: appSettings.updatedAt })
    .from(appSettings)
    .where(inArray(appSettings.key, FLAGS.map(keyOf)));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return FLAGS.map((name) => {
    const row = byKey.get(keyOf(name));
    return stateOf(name, decodeFlag(name, row?.value), row?.updatedAt.toISOString() ?? null) as FlagState;
  });
}

/** A flag's value right now. Off when unset, killed by env, or the DB is unreachable. */
export async function flagValue<N extends FlagName>(name: N): Promise<FlagValue<N>> {
  if (flagKilled(name)) return "off";
  return storedFlagValue(name);
}

/** A flag's stored value, whatever the env kill switch says (per-trainer features apply the kill themselves). Off when unset or the DB is unreachable. */
export async function storedFlagValue<N extends FlagName>(name: N): Promise<FlagValue<N>> {
  try {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, keyOf(name)));
    return decodeFlag(name, row?.value);
  } catch (err) {
    console.warn(`flag ${name}: treating as off`, err);
    return "off";
  }
}

/** Whether a flag is on right now (for plan_chat: both or only). Off when unset, killed by env, or the DB is unreachable. */
export async function flagEnabled(name: FlagName): Promise<boolean> {
  return (await flagValue(name)) !== "off";
}

/** Store a flag's value (`true`/`false` = its on/off); `by` is the admin who set it. */
export async function setFlag<N extends FlagName>(name: N, value: FlagValue<N> | boolean, by: string | null): Promise<FlagState> {
  const next: FlagValue<N> = value === true ? onValue(name) : value === false ? "off" : value;
  const raw = encodeFlag(name, next);
  const now = new Date();
  await db
    .insert(appSettings)
    .values({ key: keyOf(name), value: raw, updatedAt: now, updatedBy: by })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: raw, updatedAt: now, updatedBy: by } });
  return stateOf(name, next, now.toISOString()) as FlagState;
}
