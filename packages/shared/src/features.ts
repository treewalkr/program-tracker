/**
 * Per-trainer features: what the platform admin switches on or off for one
 * trainer account. A fixed list, no plans or tiers. The API, the web and the
 * demo share this list and the resolver below.
 *
 * Resolution for a trainer, first match wins:
 *  1. the env kill switch `<NAME>=off` (e.g. `AI_DRAFTS=off`) → off, for everyone;
 *  2. that trainer's override (`trainer_features`);
 *  3. the global value: the `plan_chat` flag (app_settings) for plan chat, the
 *     constant default below for the others.
 *
 * Features belong to the account (`trainerId`), not the person: during a view
 * as a trainer the viewer gets the viewed trainer's features.
 */

export const TRAINER_FEATURES = ["plan_chat", "ai_drafts", "imports", "client_portal"] as const;
export type TrainerFeature = (typeof TRAINER_FEATURES)[number];

/** Each feature's values, off first. */
export const FEATURE_VALUES = {
  plan_chat: ["off", "both", "only"],
  ai_drafts: ["off", "on"],
  imports: ["off", "on"],
  client_portal: ["off", "on"],
} as const satisfies Record<TrainerFeature, readonly ["off", string, ...string[]]>;
export type FeatureValue<F extends TrainerFeature = TrainerFeature> = (typeof FEATURE_VALUES)[F][number];

/**
 * The global value of the features that have no global switch: on, as every
 * trainer has them today. (`plan_chat`'s global value is its flag.)
 */
export const FEATURE_DEFAULTS = {
  ai_drafts: "on",
  imports: "on",
  client_portal: "on",
} as const satisfies { [F in Exclude<TrainerFeature, "plan_chat">]: FeatureValue<F> };

/** Every feature's resolved value. */
export type ResolvedFeatures = { [F in TrainerFeature]: FeatureValue<F> };

export const isTrainerFeature = (v: unknown): v is TrainerFeature =>
  typeof v === "string" && (TRAINER_FEATURES as readonly string[]).includes(v);

export const isFeatureValue = <F extends TrainerFeature>(feature: F, v: unknown): v is FeatureValue<F> =>
  typeof v === "string" && (FEATURE_VALUES[feature] as readonly string[]).includes(v);

/** The env variable that kills a feature: `ai_drafts` → `AI_DRAFTS`. */
export const featureEnvName = (feature: TrainerFeature) => feature.toUpperCase();

/** True when `<NAME>=off` is set in `env`. */
export const featureKilled = (feature: TrainerFeature, env: Record<string, string | undefined>): boolean =>
  env[featureEnvName(feature)]?.trim().toLowerCase() === "off";

/** Whether a value means the feature is on (plan chat: both or only). */
export const featureOn = (value: string | null | undefined): boolean => value != null && value !== "off";

export interface FeatureInputs<F extends TrainerFeature> {
  /** The env kill switch is set. */
  killed: boolean;
  /**
   * This trainer's stored override; null/undefined = inherit. An unknown stored value counts as
   * inherit too: the admin route only writes allowed values, so only a direct DB edit can store one.
   * client-auth `portalFeatureOn` reads client_portal in SQL the same way (features.test pins both).
   */
  override?: string | null;
  /** The global value (the flag for plan_chat, FEATURE_DEFAULTS otherwise). */
  global: FeatureValue<F>;
}

/** One feature's value for a trainer: kill → override → global. Pure. */
export function resolveFeature<F extends TrainerFeature>(feature: F, inputs: FeatureInputs<F>): FeatureValue<F> {
  if (inputs.killed) return "off";
  if (isFeatureValue(feature, inputs.override)) return inputs.override;
  return inputs.global;
}

/** The global value of every feature, given the plan_chat flag's stored value. */
export const featureGlobals = (planChat: FeatureValue<"plan_chat">): ResolvedFeatures => ({ plan_chat: planChat, ...FEATURE_DEFAULTS });

/** Every feature's value for a trainer: their overrides over the globals, the env kill on top. Pure. */
export function resolveFeatures(args: {
  overrides: Partial<Record<string, string | null>>;
  globals: ResolvedFeatures;
  env: Record<string, string | undefined>;
}): ResolvedFeatures {
  const one = <F extends TrainerFeature>(f: F) =>
    resolveFeature(f, { killed: featureKilled(f, args.env), override: args.overrides[f], global: args.globals[f] });
  return { plan_chat: one("plan_chat"), ai_drafts: one("ai_drafts"), imports: one("imports"), client_portal: one("client_portal") };
}

/** What each feature is, for the admin's Features panel. */
export const FEATURE_INFO: Record<TrainerFeature, { label: string; description: string }> = {
  plan_chat: { label: "Plan chat", description: "Build programs in the plan chat (beside the old builder, or instead of it)" },
  ai_drafts: {
    label: "AI writing",
    description:
      "Everything the trainer asks AI to write: programs (generate, fill, revise, Draft chat), weekly messages, learned preferences and coaching rules. Paste import is its own switch",
  },
  imports: { label: "Paste import", description: "Read pasted notes into a program or past logs" },
  client_portal: { label: "Client portal", description: "Members sign in to see their week and log sessions" },
};

/** Each value's label for the admin, per feature (the plan chat's off is the old builder). */
export const FEATURE_VALUE_LABELS: { [F in TrainerFeature]: Record<FeatureValue<F>, string> } = {
  plan_chat: { off: "Old builder", both: "Both", only: "Plan chat only" },
  ai_drafts: { off: "Off", on: "On" },
  imports: { off: "Off", on: "On" },
  client_portal: { off: "Off", on: "On" },
};
