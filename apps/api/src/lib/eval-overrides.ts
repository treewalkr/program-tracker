import { createHash } from "node:crypto";
import type { SessionLogRow, SetLogRow } from "@pt/db";
import { KINETIC_CHAIN_DEFAULTS, chainBalanceText, chainSetCounts, type SessionFlag, type SkipReason } from "@pt/shared";
import { catalogFor, EvalFixture, fakeId, type EvalCatalogEntry, type EvalChain } from "./eval-fixture";
import { buildHistory, renderTrainingLog } from "./history";

/**
 * Hand-written changes eval:freeze makes after the scrub (owner's read of the
 * frozen cases), kept in `apps/api/evals/block/overrides.ts` so a re-freeze
 * gives the same files. Per invented client: replacement client text, text
 * rewrites over the whole case, and an invented training log that replaces
 * the frozen one — rendered by the same code loadContext uses
 * (renderTrainingLog, buildHistory, chain counts on the case trainer's chains
 * from catalog.json, else the defaults).
 */

/** One logged set: [exercise name, kg (null = bodyweight), reps, RPE (null = none)]. */
export type RawSet = [exercise: string, kg: number | null, reps: number, rpe: number | null];

export interface RawLogSession {
  date: string;
  /** "Session 1 (Full Body — Squat Focus)", as sessionLabelsFor writes it. */
  session: string;
  energy?: number;
  sets: RawSet[];
  flags?: { exercise: string; kind: SessionFlag["kind"]; reason?: SkipReason; note?: string }[];
}

export interface ClientOverride {
  /**
   * Pins the override to its real client: the first 12 hex of sha256(real client id) — not reversible, and
   * eval:freeze refuses to apply it to anyone else (invented names follow log-count order, which can change).
   */
  source: string;
  /** Client fields set as given (goals, limitations, …). */
  client?: Record<string, string | number | null>;
  /** Rewrites over every string of the case; a match starting upper case gets `to` capitalised. */
  replace?: { pattern: string; flags?: string; to: string }[];
  /** Replaces the frozen log: trainingLog, history and chainBalance are recomputed from it. */
  log?: RawLogSession[];
  /** Exercises of `log` whose reps are seconds (timed holds), as the program prescribes them. Required with `log`. */
  timed?: string[];
  /**
   * The periodization line to show with `log` (null = none). The frozen one was derived from the real log, so it
   * must be set to match the invented one. Required with `log`.
   */
  periodization?: string | null;
}

export interface EvalOverrides {
  /** By invented client name (INVENTED_NAMES). */
  byClient: Record<string, ClientOverride>;
}

const capitalise = (to: string, match: string) => (match[0] && match[0] === match[0].toUpperCase() && match[0] !== match[0].toLowerCase() ? to[0].toUpperCase() + to.slice(1) : to);

function rewrite<T>(value: T, rules: NonNullable<ClientOverride["replace"]>): T {
  const res = rules.map((r) => ({ re: new RegExp(r.pattern, r.flags ?? "g"), to: r.to }));
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return res.reduce((s, { re, to }) => s.replace(re, (m) => capitalise(to, m)), v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

/** A `source` not filled in yet: eval:freeze refuses and prints the value to set. */
export const UNPINNED = "unpinned";

/** sha256(real client id), first 12 hex: what `ClientOverride.source` holds. */
export const sourcePin = (realClientId: string) => createHash("sha256").update(realClientId.toLowerCase()).digest("hex").slice(0, 12);

/** Each case client with an override, checked against its pin: an error line per mismatch (empty = fine). */
export function overridePinErrors(overrides: EvalOverrides, cases: { invented: string; realId: string }[]): string[] {
  return cases.flatMap(({ invented, realId }) => {
    const o = overrides.byClient[invented];
    const want = sourcePin(realId);
    if (!o || o.source === want) return [];
    if (o.source === UNPINNED) return [`overrides for "${invented}" are not pinned yet: set source: "${want}" in overrides.ts`];
    return [`overrides for "${invented}" are pinned to source ${o.source}, but this freeze gives that name to source ${want} — the clients swapped places; fix the pins (or the overrides) before freezing`];
  });
}

/** An invented log as loadContext would render it: the dated log, the per-exercise history and the chain counts. */
export function renderRawLog(
  log: RawLogSession[],
  catalog: readonly EvalCatalogEntry[],
  opts: { chains?: readonly EvalChain[]; timed?: readonly string[] } = {},
) {
  const byName = new Map(catalog.map((e) => [e.name.toLowerCase(), e]));
  const idOf = (name: string) => {
    const e = byName.get(name.toLowerCase());
    if (!e) throw new Error(`override log: "${name}" is not in this case's catalog`);
    return e.id;
  };
  const logs = log.map((s, i) => ({
    id: fakeId(900_000 + i),
    date: s.date,
    kind: "exercises",
    cardio: null,
    programSessionId: s.session,
    perceivedEnergy: s.energy ?? null,
    readiness: null,
    flags: (s.flags ?? []).map((f) => ({ programExerciseId: null, exerciseId: idOf(f.exercise), kind: f.kind, ...(f.reason ? { reason: f.reason } : {}), ...(f.note ? { note: f.note } : {}) })),
  })) as unknown as SessionLogRow[];
  const sets = log.flatMap((s, i) => {
    const n = new Map<string, number>();
    return s.sets.map(([name, kg, reps, rpe]) => {
      const exerciseId = idOf(name);
      n.set(exerciseId, (n.get(exerciseId) ?? 0) + 1);
      return { sessionLogId: logs[i].id, exerciseId, programExerciseId: null, setNumber: n.get(exerciseId)!, type: "working", weightKg: kg == null ? null : String(kg), reps, rpe: rpe == null ? null : String(rpe) };
    });
  }) as unknown as SetLogRow[];
  const names = catalog.map((e) => ({ id: e.id, name: e.name }));
  const sessionLabels = new Map(log.map((s) => [s.session, s.session]));
  const chains = (opts.chains ?? KINETIC_CHAIN_DEFAULTS).map((c) => ({ id: c.name, name: c.name, muscleGroups: [...c.muscleGroups] }));
  const timedExerciseIds = new Set((opts.timed ?? []).map(idOf));
  const since = [...log.map((s) => s.date)].sort()[0] ?? "";
  const counts = chainSetCounts(
    chains,
    logs.map((l) => ({ date: l.date, sets: sets.filter((s) => s.sessionLogId === l.id).map((s) => ({ exerciseId: s.exerciseId, type: s.type })) })),
    catalog.map((e) => ({ id: e.id, primaryMuscleGroup: e.primaryMuscleGroup, secondaryMuscleGroups: e.secondaryMuscleGroups ?? [] })),
    since,
  );
  return {
    trainingLog: renderTrainingLog({ logs, sets, catalog: names, sessionLabels, timedExerciseIds }),
    history: buildHistory({ logs, sets, catalog: names, timedExerciseIds }),
    chainBalance: sets.length ? chainBalanceText(chains, counts) : null,
  };
}

/** The case with its client's overrides applied (none = unchanged). Idempotent. `chains`: catalog.json's, by trainer key. */
export function applyOverrides(
  f: EvalFixture,
  catalog: readonly EvalCatalogEntry[],
  overrides: EvalOverrides,
  chains?: Record<string, readonly EvalChain[]>,
): EvalFixture {
  const o = overrides.byClient[f.context.client.name];
  if (!o) return f;
  let out: EvalFixture = structuredClone(f);
  if (o.client) out.context.client = { ...out.context.client, ...o.client } as EvalFixture["context"]["client"];
  if (o.log) {
    if (o.timed === undefined || o.periodization === undefined) throw new Error(`override log for "${f.context.client.name}": set timed and periodization too`);
    const rendered = renderRawLog(o.log, catalogFor(f, catalog), { chains: f.owner ? chains?.[f.owner] : undefined, timed: o.timed });
    out.context = { ...out.context, ...rendered, periodization: o.periodization } as EvalFixture["context"];
    out.about = out.about.replace(/\d+ logs( \(invented\))?/, `${o.log.length} logs (invented)`);
  }
  if (o.replace?.length) out = rewrite(out, o.replace);
  return EvalFixture.parse(out);
}
