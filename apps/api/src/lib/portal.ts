import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { assessments, clientHrProfiles, clients, db, exercises, programs, sessionLogs, setLogs, type ProgramRow } from "@pt/db";
import {
  addDays,
  blockPosition,
  blockWeekStart,
  cardioWeekStart,
  lastSetsOf,
  lastWeightsOf,
  loadStep,
  latestLogBySession,
  localDateOf,
  portalLogEntry,
  portalCoachLogEntry,
  portalCardio,
  portalSessions,
  portalWeekLabel,
  portalCardioLog,
  cardioWeekTotals,
  profileOn,
  isSkippedLog,
  sessionDateIn,
  exercisesToName,
  weekSessions,
  type CardioTarget,
  type Equipment,
  type PortalProgressDto,
  type PortalSessionLog,
  type Vo2Protocol,
  type PortalWeek,
  type PortalWeekDto,
} from "@pt/shared";
import { withExerciseNames } from "./exercise-names";
import { findProgramSession } from "./log-service";
import { toSignalProgram } from "./signals-service";

/**
 * What the portal shows: the client's active program, this block week and
 * the next. Drafts and archived programs never reach a client.
 */

/** The client's active program (the latest activated when there are several). */
export async function activeProgramOf(clientId: string): Promise<ProgramRow | null> {
  const [row] = await db
    .select()
    .from(programs)
    .where(and(eq(programs.clientId, clientId), eq(programs.status, "active")))
    .orderBy(desc(programs.activatedAt), desc(programs.createdAt))
    .limit(1);
  return row ?? null;
}

export interface PortalWeekContext {
  program: ProgramRow;
  currentWeek: number;
  /** First and last day of the current block week. */
  startDate: string;
  endDate: string;
  /** False while today is before Week 1's start (a future start date): nothing is loggable yet. */
  started: boolean;
  /** Program session ids planned in the current week. */
  currentSessionIds: Set<string>;
  /** First day of the previous block week (7 days back from `startDate`); null in Week 1. */
  lastWeekStart: string | null;
  /** Program session ids planned in the previous block week: still loggable as a grace window. */
  lastWeekSessionIds: Set<string>;
  /** The block's last day once it has passed (after the last written week); null while it runs. */
  endedOn: string | null;
  /** First day of "this week's cardio": the block week containing today (`cardioWeekStart`). */
  cardioSince: string;
}

/** Block-week math for the active program — the same anchor as signals and the client page. */
export async function portalWeekContext(clientId: string, now = Date.now()): Promise<PortalWeekContext | null> {
  const program = await activeProgramOf(clientId);
  if (!program) return null;
  const logs = await db.select({ date: sessionLogs.date }).from(sessionLogs).where(eq(sessionLogs.programId, program.id));
  const signalLogs = logs.map((l) => ({ programId: program.id, date: l.date, sets: [] }));
  const sp = toSignalProgram(program);
  // Not clamped: after the last written week the current week keeps counting (and is empty).
  const pos = blockPosition(sp, signalLogs, now);
  const currentWeek = pos.week;
  const startDate = blockWeekStart(pos.startsOn, currentWeek);
  return {
    program,
    currentWeek,
    startDate,
    endDate: addDays(startDate, 6),
    started: localDateOf(now) >= startDate,
    currentSessionIds: new Set(weekSessions(program.sessions, currentWeek).map((s) => s.id)),
    lastWeekStart: currentWeek > 1 ? addDays(startDate, -7) : null,
    lastWeekSessionIds: new Set(currentWeek > 1 ? weekSessions(program.sessions, currentWeek - 1).map((s) => s.id) : []),
    endedOn: pos.state === "ended" ? pos.endsOn : null,
    cardioSince: cardioWeekStart(sp, signalLogs, localDateOf(now)),
  };
}

/** `GET /v1/portal/week` — current + next week, projected through the client-safe allow-list.
 *  `nextWeek: false` (the trainer hasn't shared it) leaves next week out; nothing else changes. */
export async function loadPortalWeek(clientId: string, now = Date.now(), opts: { nextWeek?: boolean } = {}): Promise<PortalWeekDto> {
  const ctx = await portalWeekContext(clientId, now);
  if (!ctx) return { program: null, currentWeek: null, weeks: [] };
  const { program, currentWeek, startDate, started, lastWeekStart, endedOn } = ctx;
  const [client] = await db
    .select({ oneRepMaxes: clients.oneRepMaxes, cardioTarget: clients.cardioTarget })
    .from(clients)
    .where(eq(clients.id, clientId));
  const logs = await db
    .select({
      id: sessionLogs.id,
      programSessionId: sessionLogs.programSessionId,
      date: sessionLogs.date,
      loggedBy: sessionLogs.loggedBy,
      createdAt: sessionLogs.createdAt,
    })
    .from(sessionLogs)
    .where(and(eq(sessionLogs.clientId, clientId), eq(sessionLogs.programId, program.id)));
  const done = await withEntries(latestLogBySession(logs), program);
  const hrVersions = await db.select().from(clientHrProfiles).where(eq(clientHrProfiles.clientId, clientId));
  const loads = { ...(await loadContext(clientId, program, startDate)), hrZones: profileOn(hrVersions, localDateOf(now))?.zones ?? null };

  /** Last week's sessions still in the client's hands: no log yet, or their own (to correct); null when none. */
  async function lastWeekCatchUp(): Promise<PortalWeek | null> {
    if (!started || !lastWeekStart) return null;
    const week = currentWeek - 1;
    const doc = program.sessions.find((w) => w.week === week);
    if (!doc) return null;
    const mine = (await withExerciseNames(doc)).sessions.filter((s) => (done.get(s.id)?.loggedBy ?? "client") === "client");
    if (mine.length === 0) return null;
    const start = lastWeekStart;
    return {
      week,
      startDate: start,
      endDate: addDays(start, 6),
      loggable: true,
      weekLabel: portalWeekLabel(program.phasing, week),
      sessions: portalSessions(mine, client?.oneRepMaxes ?? null, (id) => done.get(id) ?? null, {
        ...loads,
        lastSets: loads.lastSetsBefore(start),
        hrZonesFor: (weekday) => profileOn(hrVersions, sessionDateIn(start, weekday))?.zones ?? null,
      }),
    };
  }

  const weeks: PortalWeek[] = [];
  for (const week of opts.nextWeek === false ? [currentWeek] : [currentWeek, currentWeek + 1]) {
    const doc = program.sessions.find((w) => w.week === week);
    // next week shows only once it's planned; the current week always shows (possibly empty)
    if (!doc && week !== currentWeek) continue;
    const named = doc ? await withExerciseNames(doc) : null;
    const start = week === currentWeek ? startDate : addDays(startDate, 7);
    weeks.push({
      week,
      startDate: start,
      endDate: addDays(start, 6),
      loggable: week === currentWeek && started,
      weekLabel: portalWeekLabel(program.phasing, week),
      sessions: named
        ? portalSessions(named.sessions, client?.oneRepMaxes ?? null, (id) => (week === currentWeek ? (done.get(id) ?? null) : null), {
            ...loads,
            // each session's bpm from the profile in effect on its own day, so next week shows next week's zones
            hrZonesFor: (weekday) => profileOn(hrVersions, sessionDateIn(start, weekday))?.zones ?? null,
          })
        : [],
    });
  }
  const lastWeek = await lastWeekCatchUp();
  return {
    program: { id: program.id, name: program.name, startsOn: program.startsOn ?? null },
    currentWeek,
    weeks,
    lastWeek,
    cardio: await cardioThisWeek(clientId, client?.cardioTarget ?? null, now, ctx.cardioSince, endedOn != null),
    endedOn,
  };
}

/** How many recent cardio logs the progress tab lists. */
const RECENT_CARDIO = 12;

/**
 * `GET /v1/portal/progress`: this week's cardio (the block week, else Mon–Sun:
 * totals and the coach's target), the recent cardio logs with the coach's feedback,
 * and one VO₂max trend (the asked protocol, else the newest test's). Any program's
 * cardio counts.
 */
export async function loadPortalProgress(clientId: string, now: number, asked?: Vo2Protocol): Promise<PortalProgressDto> {
  const ctx = await portalWeekContext(clientId, now);
  const weekStart = ctx?.cardioSince ?? cardioWeekStart(null, [], localDateOf(now));
  const [client] = await db.select({ cardioTarget: clients.cardioTarget }).from(clients).where(eq(clients.id, clientId));
  const [weekLogs, recentRows, tests] = await Promise.all([
    db
      .select({ date: sessionLogs.date, kind: sessionLogs.kind, cardio: sessionLogs.cardio })
      .from(sessionLogs)
      .where(and(eq(sessionLogs.clientId, clientId), eq(sessionLogs.kind, "cardio"), gte(sessionLogs.date, weekStart))),
    db
      .select({
        id: sessionLogs.id,
        date: sessionLogs.date,
        cardio: sessionLogs.cardio,
        loggedBy: sessionLogs.loggedBy,
        trainerFeedback: sessionLogs.trainerFeedback,
        reviewedAt: sessionLogs.reviewedAt,
      })
      .from(sessionLogs)
      .where(and(eq(sessionLogs.clientId, clientId), eq(sessionLogs.kind, "cardio")))
      .orderBy(desc(sessionLogs.date), desc(sessionLogs.createdAt))
      .limit(RECENT_CARDIO),
    db
      .select({ protocol: assessments.protocol, testedOn: assessments.testedOn, result: assessments.result })
      .from(assessments)
      .where(eq(assessments.clientId, clientId))
      .orderBy(asc(assessments.testedOn), asc(assessments.createdAt)),
  ]);
  const { minutes, sessions, load, byModality } = cardioWeekTotals(weekLogs, weekStart);
  const protocols = [...new Set([...tests].reverse().map((t) => t.protocol))];
  const protocol = asked && protocols.includes(asked) ? asked : (protocols[0] ?? null);
  return {
    week: { minutes, sessions, load, byModality, since: weekStart },
    target: portalCardio(client?.cardioTarget ?? null, weekLogs, now, weekStart, ctx?.endedOn != null),
    recent: recentRows.map(portalCardioLog),
    vo2: {
      protocols,
      protocol,
      points: tests.filter((t) => t.protocol === protocol).map((t) => ({ testedOn: t.testedOn, value: t.result })),
    },
  };
}

/** This week's cardio (from `since`, the block week) against the coach's target — any program, as the coach's pace check counts it. */
async function cardioThisWeek(clientId: string, target: CardioTarget | null, now: number, since: string, ended: boolean) {
  if (!target) return null;
  const logs = await db
    .select({ date: sessionLogs.date, kind: sessionLogs.kind, cardio: sessionLogs.cardio })
    .from(sessionLogs)
    .where(and(eq(sessionLogs.clientId, clientId), eq(sessionLogs.kind, "cardio"), gte(sessionLogs.date, since)));
  return portalCardio(target, logs, now, since, ended);
}

/**
 * Each log carries what was logged: the client's own logs what they entered (sets, cardio,
 * readiness, flags, notes); a coach's log a read-only summary (figures and feedback only).
 * A log that says the session wasn't done is marked so (`isSkippedLog`, which needs the sets).
 */
async function withEntries(done: Map<string, PortalSessionLog>, program: ProgramRow): Promise<Map<string, PortalSessionLog>> {
  const ids = [...done.values()].map((l) => l.id);
  if (ids.length === 0) return done;
  const [rows, sets] = await Promise.all([
    db.select().from(sessionLogs).where(inArray(sessionLogs.id, ids)),
    db.select().from(setLogs).where(inArray(setLogs.sessionLogId, ids)),
  ]);
  // names only for exercises the session doesn't name itself: usually none, so usually no query
  const unnamed = (sessionId: string, logId: string) =>
    exercisesToName(findProgramSession(program.sessions, sessionId), [...sets.filter((s) => s.sessionLogId === logId), ...(rows.find((r) => r.id === logId)?.flags ?? [])]);
  const exerciseIds = [...new Set([...done].flatMap(([sessionId, log]) => unnamed(sessionId, log.id)))];
  const names = new Map(exerciseIds.length ? (await db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(inArray(exercises.id, exerciseIds))).map((e) => [e.id, e.name]) : []);
  const namesIn = (sessionId: string, logId: string) => Object.fromEntries(unnamed(sessionId, logId).flatMap((id) => (names.has(id) ? [[id, names.get(id)!]] : [])));
  const out = new Map(done);
  for (const [sessionId, log] of done) {
    const row = rows.find((r) => r.id === log.id);
    if (!row) continue;
    const own = sets.filter((s) => s.sessionLogId === log.id);
    const skipped = isSkippedLog({ ...row, sets: own }) ? { skipped: true } : {};
    out.set(sessionId, { ...log, ...skipped, entry: (row.loggedBy === "client" ? portalLogEntry : portalCoachLogEntry)(row, own, namesIn(sessionId, row.id)) });
  }
  return out;
}

/** Which exercises are bodyweight, the client's last kg per exercise and set, and their
 *  sets from before this week for the "Last:" line (any program). */
async function loadContext(clientId: string, program: ProgramRow, weekStart: string) {
  // only catalog ids can be looked up; anything else is simply not bodyweight and has no history
  const ids = [...new Set(program.sessions.flatMap((w) => w.sessions.flatMap((s) => (s.exercises ?? []).map((e) => e.exerciseId))))].filter((id) =>
    UUID.test(id),
  );
  const equipment = ids.length
    ? await db.select({ id: exercises.id, equipment: exercises.equipment }).from(exercises).where(inArray(exercises.id, ids))
    : [];
  // takes no load (bodyweight, band): a set with no kg is complete
  const bodyweight = new Set(equipment.filter((e) => loadStep(e.equipment as Equipment) === null).map((e) => e.id));
  const rows = ids.length
    ? await db
        .select({
          date: sessionLogs.date,
          exerciseId: setLogs.exerciseId,
          setNumber: setLogs.setNumber,
          weightKg: setLogs.weightKg,
          reps: setLogs.reps,
          rpe: setLogs.rpe,
        })
        .from(setLogs)
        .innerJoin(sessionLogs, eq(setLogs.sessionLogId, sessionLogs.id))
        .where(and(eq(sessionLogs.clientId, clientId), inArray(setLogs.exerciseId, ids)))
    : [];
  const logs = rows.map((r) => ({ date: r.date, sets: [r] }));
  return {
    isBodyweight: (id: string) => bodyweight.has(id),
    equipmentOf: (id: string) => equipment.find((e) => e.id === id)?.equipment as Equipment | undefined,
    lastWeights: lastWeightsOf(logs),
    lastSets: lastSetsOf(logs, weekStart),
    lastSetsBefore: (start: string) => lastSetsOf(logs, start),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
