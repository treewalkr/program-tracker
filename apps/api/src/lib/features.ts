import { and, eq, inArray } from "drizzle-orm";
import { status } from "elysia";
import { db, trainerFeatures } from "@pt/db";
import {
  FEATURE_DEFAULTS,
  FEATURE_INFO,
  FEATURE_VALUES,
  TRAINER_FEATURES,
  featureGlobals,
  featureKilled,
  featureOn,
  isFeatureValue,
  resolveFeature,
  resolveFeatures,
  type FeatureValue,
  type ResolvedFeatures,
  type TrainerFeature,
} from "@pt/shared";
import { storedFlagValue } from "./flags";

/**
 * Per-trainer features (the list and the resolver live in @pt/shared features.ts):
 * env kill switch → the trainer's override (`trainer_features`) → the global value
 * (the `plan_chat` flag in app_settings, a constant default for the others).
 *
 * Resolved lazily: only routes that declare `{ feature: "…" }` (the macro on
 * trainerContext) and `/auth/me` read it. Reads never write, so a view as a
 * trainer leaves every table as it was. Features follow `trainerId` (the account),
 * so during a view they are the viewed trainer's.
 */

const env = () => process.env as Record<string, string | undefined>;

/** The global value of one feature (the plan chat flag's stored value; the constant for the others). */
const globalOf = async <F extends TrainerFeature>(f: F): Promise<FeatureValue<F>> =>
  (f === "plan_chat" ? await storedFlagValue("plan_chat") : FEATURE_DEFAULTS[f as Exclude<TrainerFeature, "plan_chat">]) as FeatureValue<F>;

/** One trainer's stored overrides, `feature → value` (one query). */
async function overridesOf(trainerId: string): Promise<Record<string, string>> {
  const rows = await db
    .select({ feature: trainerFeatures.feature, value: trainerFeatures.value })
    .from(trainerFeatures)
    .where(eq(trainerFeatures.trainerId, trainerId));
  return Object.fromEntries(rows.map((r) => [r.feature, r.value]));
}

/**
 * Every feature's value for a trainer: one query for their overrides, plus the plan chat flag read.
 * null (no trainer yet, AUTH_DISABLED on an empty database) = the global values.
 */
export async function featuresFor(trainerId: string | null): Promise<ResolvedFeatures> {
  const [overrides, planChat] = await Promise.all([trainerId ? overridesOf(trainerId) : {}, storedFlagValue("plan_chat")]);
  return resolveFeatures({ overrides, globals: featureGlobals(planChat), env: env() });
}

/** One feature's value for a trainer. No query when the env kill switch is set. */
export async function featureFor<F extends TrainerFeature>(trainerId: string, f: F): Promise<FeatureValue<F>> {
  if (featureKilled(f, env())) return "off";
  const [[row], global] = await Promise.all([
    db
      .select({ value: trainerFeatures.value })
      .from(trainerFeatures)
      .where(and(eq(trainerFeatures.trainerId, trainerId), eq(trainerFeatures.feature, f))),
    globalOf(f),
  ]);
  return resolveFeature(f, { killed: false, override: row?.value, global });
}

/** The 404 body of a route whose feature is off for this account. */
export const featureOffBody = (f: TrainerFeature) => ({ error: `${FEATURE_INFO[f].label} is off for this account` });

/**
 * The `feature` macro's beforeHandle: 404 unless `f` is on for the request's
 * trainer (the account; the viewed one during a view). Tagged with the feature
 * so tests can read it off `app.routes`.
 */
export const requireFeature = (f: TrainerFeature) =>
  Object.assign(
    async ({ trainerId }: { trainerId?: string }) => {
      if (trainerId && featureOn(await featureFor(trainerId, f))) return undefined;
      return status(404, featureOffBody(f));
    },
    { feature: f },
  );

/** The feature a compiled route declared with `feature`, or null. */
export function declaredFeature(route: { hooks: unknown }): TrainerFeature | null {
  const hooks = (route.hooks as { beforeHandle?: { fn?: { feature?: TrainerFeature } }[] }).beforeHandle ?? [];
  return hooks.find((h) => h.fn?.feature)?.fn?.feature ?? null;
}

/** One feature for one trainer, as the admin sees it. */
export interface FeatureState {
  feature: TrainerFeature;
  /** What the trainer gets now. */
  value: string;
  /** Their override; null = inherit the global value. */
  override: string | null;
  /** The value everyone without an override gets (the plan chat flag; on for the others). */
  global: string;
  /** The env kill switch (`<NAME>=off`) forces it off, whatever the override says. */
  killed: boolean;
  /** The values an override may take, off first. */
  values: string[];
  updatedAt: string | null;
}

/** Every feature for one trainer, for the admin: one query for the overrides, plus the plan chat flag read. */
export async function featureStates(trainerId: string): Promise<FeatureState[]> {
  const [rows, planChat] = await Promise.all([
    db
      .select({ feature: trainerFeatures.feature, value: trainerFeatures.value, updatedAt: trainerFeatures.updatedAt })
      .from(trainerFeatures)
      .where(eq(trainerFeatures.trainerId, trainerId)),
    storedFlagValue("plan_chat"),
  ]);
  const globals = featureGlobals(planChat);
  const byFeature = new Map(rows.map((r) => [r.feature, r]));
  return TRAINER_FEATURES.map((f) => {
    const row = byFeature.get(f);
    const override = row && isFeatureValue(f, row.value) ? row.value : null;
    const killed = featureKilled(f, env());
    return {
      feature: f,
      value: resolveFeature(f, { killed, override, global: globals[f] }),
      override,
      global: globals[f],
      killed,
      values: [...FEATURE_VALUES[f]],
      updatedAt: override ? row!.updatedAt.toISOString() : null,
    };
  });
}

/** Set (or, with null, clear) one trainer's override of a feature. The caller has checked the value. */
export async function setFeatureOverride(trainerId: string, f: TrainerFeature, value: string | null, by: string | null): Promise<void> {
  if (value === null) {
    await db.delete(trainerFeatures).where(and(eq(trainerFeatures.trainerId, trainerId), eq(trainerFeatures.feature, f)));
    return;
  }
  const now = new Date();
  await db
    .insert(trainerFeatures)
    .values({ trainerId, feature: f, value, updatedBy: by, updatedAt: now })
    .onConflictDoUpdate({ target: [trainerFeatures.trainerId, trainerFeatures.feature], set: { value, updatedBy: by, updatedAt: now } });
}

/** Each listed trainer's valid overrides, `trainerId → { feature: value }`, in one query (the trainer list). */
export async function overridesFor(trainerIds: string[]): Promise<Map<string, Partial<Record<TrainerFeature, string>>>> {
  const out = new Map<string, Partial<Record<TrainerFeature, string>>>();
  if (trainerIds.length === 0) return out;
  const rows = await db
    .select({ trainerId: trainerFeatures.trainerId, feature: trainerFeatures.feature, value: trainerFeatures.value })
    .from(trainerFeatures)
    .where(inArray(trainerFeatures.trainerId, trainerIds));
  for (const r of rows) {
    if (!(TRAINER_FEATURES as readonly string[]).includes(r.feature)) continue;
    const f = r.feature as TrainerFeature;
    if (!isFeatureValue(f, r.value)) continue;
    out.set(r.trainerId, { ...out.get(r.trainerId), [f]: r.value });
  }
  return out;
}
