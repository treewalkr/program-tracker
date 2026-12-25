import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  clients,
  signalSnoozes,
  exercises,
  programs,
  sessionLogs,
  setLogs,
  signalOutbox,
  type ProgramRow,
  type SessionLogRow,
  type SetLogRow,
} from "@pt/db";
import { bySeverity, cardioBehindSignal, cardioTargetEnded, cardioWeekStart, localDateOf, clientLogSignals, clientNoteSignals, FEED_ONLY_KINDS, computeSignals, lowReadinessSignals, painFlagSignals, sessionKeyOf, deloadRulesText, effectiveDeload, timedExerciseIds, timedSlotIds, weekOf } from "@pt/shared";
import { trainerDeloadSettings } from "./deload";
import type { Signal, SignalLog, SignalProgram } from "@pt/shared";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * One rule engine, three trigger paths (docs/notifications.md):
 * read path (GET /v1/notifications), write path (log insert → outbox),
 * clock path (L5 cron). All funnel through computeTrainerSignals so the
 * API returns exactly what the mock dashboard computed client-side.
 */

export function toSignalProgram(p: ProgramRow): SignalProgram {
  return {
    id: p.id,
    clientId: p.clientId,
    name: p.name,
    status: p.status,
    weeks: p.sessions,
    activatedAt: p.activatedAt?.toISOString() ?? null,
    startsOn: p.startsOn ?? null,
    createdAt: p.createdAt.toISOString(),
    phasing: p.phasing ?? null,
  };
}

/** Current block week of a program, anchored like every other block window
 *  (the earlier of activation and the first log) — so weekly generation
 *  targets the same week the signals and the client page show. */
export async function currentBlockWeek(p: ProgramRow, now = Date.now(), q: typeof db | Tx = db): Promise<number> {
  const rows = await q
    .select({ date: sessionLogs.date })
    .from(sessionLogs)
    .where(eq(sessionLogs.programId, p.id));
  return weekOf(toSignalProgram(p), rows.map((r) => ({ programId: p.id, date: r.date, sets: [] })), now);
}

/** The programs these logs belong to (deduped). */
export async function loadLogPrograms(logs: { programId: string }[]): Promise<ProgramRow[]> {
  const ids = [...new Set(logs.map((l) => l.programId))];
  if (ids.length === 0) return [];
  return db.select().from(programs).where(inArray(programs.id, ids));
}

/** Union of timed-hold exercises across these programs — history spans
 *  programs, and logged sets carry no duration of their own. */
export function timedIdsOf(rows: ProgramRow[]): Set<string> {
  return new Set(rows.flatMap((p) => [...timedExerciseIds(toSignalProgram(p))]));
}

/** Timed program-exercise slots across these programs (see timedSlotIds). */
export function timedSlotIdsOf(rows: ProgramRow[]): Set<string> {
  return new Set(rows.flatMap((p) => [...timedSlotIds(toSignalProgram(p))]));
}

/** Log id → the session it did (`sessionKeyOf`), for these logs of these programs: a repeat shares its key. */
export function sessionKeysOf(rows: ProgramRow[], logs: SessionLogRow[]): Map<string, unknown> {
  return new Map(
    rows.flatMap((p) => {
      const mine = logs.filter((l) => l.programId === p.id).map((l) => toSignalLog(l, []));
      const keyOf = sessionKeyOf(toSignalProgram(p), mine);
      return mine.map((l) => [l.id!, keyOf(l)] as const);
    })
  );
}

/** numeric columns come back as strings — convert at this boundary. */
export function toSignalLog(log: SessionLogRow, sets: SetLogRow[]): SignalLog {
  return {
    programId: log.programId,
    date: log.date,
    kind: log.kind,
    cardio: log.cardio ?? null,
    flags: log.flags ?? null,
    perceivedEnergy: log.perceivedEnergy ?? null,
    readiness: log.readiness ?? null,
    notes: log.notes ?? null,
    loggedBy: log.loggedBy,
    id: log.id,
    sessionName: log.prescription?.session.name ?? null,
    programSessionId: log.programSessionId ?? null,
    sets: sets.map((s) => ({
      exerciseId: s.exerciseId,
      programExerciseId: s.programExerciseId,
      type: s.type as SignalLog["sets"][number]["type"],
      weightKg: s.weightKg != null ? Number(s.weightKg) : null,
      reps: s.reps,
      rpe: s.rpe != null ? Number(s.rpe) : null,
      ...(s.asPlanned ? { asPlanned: true } : {}),
    })),
  };
}

export async function computeTrainerSignals(
  trainerId: string,
  onlyClientId?: string
): Promise<Signal[]> {
  const active = await db
    .select()
    .from(programs)
    .where(and(eq(programs.trainerId, trainerId), eq(programs.status, "active")));
  const scoped = active.filter((p) => p.clientId && (!onlyClientId || p.clientId === onlyClientId));

  // Cardio targets are a client attribute: clients without an active program
  // still get the cardio pace check (F18).
  const clientRows = (
    await db
      .select()
      .from(clients)
      .where(onlyClientId ? and(eq(clients.trainerId, trainerId), eq(clients.id, onlyClientId)) : eq(clients.trainerId, trainerId))
  ).filter((c) => c.status !== "archived" && (scoped.some((p) => p.clientId === c.id) || c.cardioTarget));
  if (clientRows.length === 0) return [];

  const clientIds = clientRows.map((c) => c.id);
  const logRows = await db.select().from(sessionLogs).where(inArray(sessionLogs.clientId, clientIds));
  const setRows = logRows.length
    ? await db
        .select()
        .from(setLogs)
        .where(inArray(setLogs.sessionLogId, logRows.map((l) => l.id)))
    : [];

  const exerciseIds = [
    ...new Set([...setRows.map((s) => s.exerciseId), ...logRows.flatMap((l) => (l.flags ?? []).map((f) => f.exerciseId))]),
  ];
  const exerciseRows = exerciseIds.length
    ? await db.select().from(exercises).where(inArray(exercises.id, exerciseIds))
    : [];
  const nameOf = (id: string) => exerciseRows.find((e) => e.id === id)?.name ?? "unknown exercise";

  const setsByLog = new Map<string, SetLogRow[]>();
  for (const s of setRows) {
    const list = setsByLog.get(s.sessionLogId) ?? [];
    list.push(s);
    setsByLog.set(s.sessionLogId, list);
  }

  const signals: Signal[] = [];
  const now = Date.now();
  const myDeload = await trainerDeloadSettings(trainerId);
  for (const client of clientRows) {
    // One active program per client.
    const program = scoped.find((p) => p.clientId === client.id) ?? null;
    const clientLogs = logRows
      .filter((l) => l.clientId === client.id)
      .map((l) => toSignalLog(l, setsByLog.get(l.id) ?? []));
    if (program) {
      signals.push(
        ...computeSignals(
          toSignalProgram(program),
          clientLogs.filter((l) => l.programId === program.id),
          nameOf,
          client.sessionsPerWeek ?? undefined,
          now,
          deloadRulesText(effectiveDeload(myDeload, client.deloadSettings))
        )
      );
    }
    if (client.cardioTarget) {
      const behind = cardioBehindSignal(
        { programId: program?.id ?? null, clientId: client.id },
        client.cardioTarget,
        clientLogs,
        now,
        client.createdAt.toISOString(),
        // the block week of the active program, else Mon–Sun
        cardioWeekStart(program ? toSignalProgram(program) : null, clientLogs, localDateOf(now)),
        // after the block has ended there is no target to be behind on (the portal's rule)
        cardioTargetEnded(program ? toSignalProgram(program) : null, clientLogs, localDateOf(now))
      );
      if (behind) signals.push(behind);
    }
    const owner = { programId: program?.id ?? null, clientId: client.id };
    signals.push(...painFlagSignals(owner, clientLogs, nameOf, now));
    signals.push(
      ...lowReadinessSignals(owner, clientLogs, now),
      ...clientNoteSignals(owner, clientLogs, now),
      ...clientLogSignals(owner, clientLogs, now)
    );
  }
  return signals;
}

/** The trainer's signals minus the snoozed ones (snooze still in the future),
 *  loudest first — what the notifications feed shows and the client roster counts. */
export async function openSignals(trainerId: string, now = Date.now()): Promise<Signal[]> {
  const [signals, snoozed] = await Promise.all([
    computeTrainerSignals(trainerId),
    db.select().from(signalSnoozes).where(eq(signalSnoozes.trainerId, trainerId)),
  ]);
  const hidden = new Set(snoozed.filter((s) => s.snoozedUntil.getTime() > now).map((s) => s.signalId));
  return signals.filter((s) => !hidden.has(s.id)).sort(bySeverity);
}

/** Write path: queue unseen signal ids for the (L5) email dispatcher, minus the
 *  feed-only kinds. Dedupe = PK conflict — signal ids are deterministic. */
export async function queueSignalsForOutbox(trainerId: string, clientId: string): Promise<void> {
  // Feed-only kinds (client-log) are an in-app heads-up, never an email.
  const signals = (await computeTrainerSignals(trainerId, clientId)).filter((s) => !FEED_ONLY_KINDS.has(s.kind));
  if (signals.length === 0) return;
  await db
    .insert(signalOutbox)
    .values(
      signals.map((s) => ({
        signalId: s.id,
        kind: s.kind,
        payload: {
          title: s.title,
          evidence: s.evidence,
          severity: s.severity,
          programId: s.programId,
          clientId: s.clientId,
        },
      }))
    )
    .onConflictDoNothing({ target: signalOutbox.signalId });
}
