import { normalizeTypeName } from "./sessionTypes";

/**
 * Training goals: what a training block is for. A program carries at most one,
 * picked by the trainer, and the AI plans around it. Same split as session types:
 * - **presets**: the fixed list below. Every trainer has them; names are locked,
 *   they can only be archived and restored. A row carries its `presetKey`.
 * - **custom**: named by the trainer, renamed or deleted by them.
 */
export interface TrainingGoalPreset {
  key: string;
  name: string;
}

/** The built-in goals, in display order. Seeded for every trainer. */
export const TRAINING_GOAL_PRESETS: readonly TrainingGoalPreset[] = [
  { key: "hypertrophy", name: "Hypertrophy" },
  { key: "max_strength", name: "Max strength" },
  { key: "muscular_endurance", name: "Muscular endurance" },
  { key: "power", name: "Power" },
  { key: "fat_loss", name: "Fat loss" },
  { key: "aerobic_base", name: "Aerobic base" },
  { key: "balance", name: "Balance" },
  { key: "functional_movement", name: "Functional movement" },
  { key: "sport_performance", name: "Sport performance" },
];

export const TRAINING_GOAL_NAME_MAX = 40;

const PRESET_BY_KEY = new Map(TRAINING_GOAL_PRESETS.map((p) => [p.key, p]));

export const isGoalPresetKey = (key: string | null | undefined): key is string => !!key && PRESET_BY_KEY.has(key);

export const goalPresetByKey = (key: string | null | undefined): TrainingGoalPreset | null => (key && PRESET_BY_KEY.get(key)) || null;

/** Line and tab controls, U+0085 (next line) included: a gap between words. */
const BREAKS = /[\t-\r\u0085]/g;
/**
 * Characters nobody sees: the other controls (NUL, escape…), and format characters (zero-width
 * space, bidi overrides, tags). U+200C and U+200D stay: emoji and some scripts join with them.
 */
const INVISIBLE = /(?![\u200C\u200D])[\p{Cc}\p{Cf}]/gu;

/**
 * The form goal names are stored and compared in: trimmed, inner whitespace collapsed (as session
 * types do), and no invisible characters, since the name goes into the AI prompt as one line.
 */
export const normalizeGoalName = (name: string): string => {
  const clean = normalizeTypeName(name.replace(BREAKS, " ").replace(INVISIBLE, ""));
  // nothing but joiners left: an empty-looking name
  return /^[\u200C\u200D\s]*$/.test(clean) ? "" : clean;
};

/** The block's training goal as a prompt line, or nothing without one (a prompt with no goal is unchanged). The web's preview shows the same line. */
export const trainingGoalLine = (goal: string | null | undefined): string[] =>
  goal ? [`TRAINING GOAL (this block, trainer's choice; the phase plan sits under it): ${goal}`] : [];
