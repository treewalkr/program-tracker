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
  nowOfDate,
  portalLogEntry,
  portalCoachLogEntry,
  portalToday,
  portalCardio,
  portalSessions,
  portalWeekLabel,
  profileOn,
  sessionDateIn,
  swappedSince,
  exercisesToName,
  DisplayUnits,
  displayUnitsOf,
  cardioWeekTotals,
  portalCardioLog,
  PortalProgressDto,
  type Vo2Protocol,
  weekSessions,
  type Equipment,
  type PortalWeek,
  type PortalWeekDto,
  type ProgramSession,
  normalizeKind,
  carriedReview,
  PORTAL_REFUSED,
  type PortalPermission,
} from "@pt/shared";
import { uuid } from "$lib/uuid";
import { mockExerciseName, mockLogPrescription, mockPrepDone, mockRepsCheck, mockSkipCheck, mockState } from "./api";
import { exercises } from "./data";
import { nokClient, trainerClient } from "./data";
import { withKindAlias } from "./kindAlias";
import { mockPortalPermissions, mockStoredPermissions } from "./portalPermissions";
import { networkFailure } from "../../portal/saveRetry";
import { PortalDuplicateError, type PortalApi, type PortalLogInput, type PortalSavedLog } from "../portalTypes";

/**
 * Mock client portal: the demo client (Nattapong) over the trainer mock's own
 * state — the same rules as `/v1/portal/*`, the same client-safe projection
 * (`portalSessions` from @pt/shared). No sign-in, so it works as a sales demo.
 */

export const MOCK_TRAINER_NAME = "Coach Ploy";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Demo states for browser checks, picked with `?mock=` on any portal URL and
 * kept for the tab: `empty` (no program yet), `midweek` (the block week
 * started 3 days ago, so earlier days are open), `lastweek` (Week 2 began yesterday: Week 1's
 * sessions sit in "Last week"), `cardio` (Nok, the cardio
 * member: intervals with bpm targets, coach feedback, VO₂max tests), `ended` (the
 * block's last written week ended two days ago: "finished", last week's leftovers
 * still loggable), `off` clears it. Link token `expired` (`/me/link/expired`) is always the dead-link page;
 * `again` is a link this browser already opened (straight to the week). Any other
 * token shows "Open my program", as in a browser that isn't signed in yet.
 */
export type MockPortalScenario = "empty" | "midweek" | "lastweek" | "cardio" | "ended" | null;
const SCENARIOS = ["empty", "midweek", "lastweek", "cardio", "ended"] as const;
const isScenario = (v: string | null): v is Exclude<MockPortalScenario, null> => (SCENARIOS as readonly (string | null)[]).includes(v);
const SCENARIO_KEY = "pt.mock.portal";
export const EXPIRED_TOKEN = "expired";
export const SIGNED_IN_TOKEN = "again";

export function mockScenario(): MockPortalScenario {
  if (typeof location === "undefined") return null;
  const asked = new URLSearchParams(location.search).get("mock");
  try {
    if (asked) sessionStorage.setItem(SCENARIO_KEY, asked === "off" ? "" : asked);
    const v = sessionStorage.getItem(SCENARIO_KEY);
    return isScenario(v) ? v : null;
  } catch {
    return isScenario(asked) ? asked : null;
  }
}

/** The demo member: Nattapong, or Nok in the `cardio` scenario. */
const demoClient = (scenario = mockScenario()) => (scenario === "cardio" ? nokClient : trainerClient);
const clientIdOf = (scenario = mockScenario()) => demoClient(scenario).id;

/**
 * Stable session ids for the demo: the trainer mock mints fresh uuids on every
 * load, so `/me/log/<id>` would die on reload. This week's sessions read
 * `ps-nat-<n>` (n = 1… in the week's session order; `ps-nok-<n>` for Nok), next
 * week's `ps-nat-next-<n>`; a save maps back.
 */
const realIdOf = new Map<string, string>();
const aliasOf = (real: string, n: number, which: "this" | "next" | "last", clientId: string) => {
  const who = clientId.replace(/^cl-/, "");
  const alias = which === "this" ? `ps-${who}-${n}` : `ps-${who}-${which}-${n}`;
  realIdOf.set(alias, real);
  return alias;
};
const realId = (id: string) => realIdOf.get(id) ?? id;

function activeProgram(clientId: string) {
  return (
    mockState.programs
      .filter((p) => p.clientId === clientId && p.status === "active")
      .sort((a, b) => (b.activatedAt ?? "").localeCompare(a.activatedAt ?? ""))[0] ?? null
  );
}

function context(now = Date.now(), scenario = mockScenario()) {
  if (scenario === "empty") return null;
  const program = activeProgram(clientIdOf(scenario));
  if (!program) return null;
  const logs = mockState.logs.filter((l) => l.programId === program.id).map((l) => ({ programId: l.programId, date: l.date, sets: [] }));
  const lastweek = scenario === "lastweek";
  const ended = scenario === "ended";
  // like the API: not clamped, so after the last written week the current week is empty
  const pos = blockPosition(program, logs, now);
  const currentWeek = lastweek ? 2 : ended ? program.weeks.length + 1 : pos.week;
  const anchored = blockWeekStart(pos.startsOn, currentWeek);
  const today = localDateOf(now);
  const startDate = scenario === "midweek" ? addDays(today, -3) : lastweek || ended ? addDays(today, -1) : anchored;
  // before Week 1's start date nothing is loggable, like the API
  return {
    /** The block's last day once it has passed; null while it runs. */
    endedOn: ended ? addDays(today, -2) : lastweek || scenario === "midweek" ? null : pos.state === "ended" ? pos.endsOn : null,
    program,
    currentWeek,
    startDate,
    started: localDateOf(now) >= startDate,
    // last week is a grace window for logging: 7 days back from this week's start, none in Week 1
    lastWeekStart: currentWeek > 1 ? addDays(startDate, -7) : null,
  };
}

const sessionOf = (program: { weeks: { sessions: ProgramSession[] }[] }, id: string) => program.weeks.flatMap((w) => w.sessions).find((s) => s.id === id);

const named = (sessions: ProgramSession[]): ProgramSession[] =>
  sessions.map((s) => ({
    ...s,
    exercises: (s.exercises ?? []).map((e) => ({ ...e, exerciseName: e.exerciseName ?? mockExerciseName(e.exerciseId) })),
  }));

/** Same shape and rules as `GET /v1/portal/week` (next week left out when the trainer hasn't shared it). */
export function mockPortalWeek(now = Date.now(), scenario = mockScenario()): PortalWeekDto {
  const ctx = context(now, scenario);
  if (!ctx) return { program: null, currentWeek: null, weeks: [] };
  const { program, currentWeek, startDate, started } = ctx;
  const CLIENT_ID = clientIdOf(scenario);
  const showNext = mockPortalPermissions(CLIENT_ID).nextWeek;
  const maxes = mockState.clients.find((c) => c.id === CLIENT_ID)?.oneRepMaxes ?? null;
  const mine = mockState.logs.filter((l) => l.clientId === CLIENT_ID && l.programId === program.id);
  const done = latestLogBySession(
    mine.map((l) => ({ id: l.sessionLogId, programSessionId: l.programSessionId ?? null, date: l.date, loggedBy: l.loggedBy ?? "trainer", kind: l.kind, cardio: l.cardio ?? null, flags: l.flags ?? null, sets: l.sets })),
  );
  // like the API: the client's own log carries what they entered; a coach's log, a read-only summary
  const namesIn = (sid: string, logged: Parameters<typeof exercisesToName>[1]) => Object.fromEntries(exercisesToName(sessionOf(program, sid), logged).map((id) => [id, mockExerciseName(id)]));
  for (const [sid, log] of done) {
    const row = mine.find((l) => l.sessionLogId === log.id);
    if (row) done.set(sid, { ...log, entry: (log.loggedBy === "client" ? portalLogEntry : portalCoachLogEntry)(row, row.sets, namesIn(sid, [...row.sets, ...(row.flags ?? [])])) });
  }
  const loads = {
    isBodyweight: (id: string) => loadStep(exercises.find((e) => e.id === id)?.equipment as Equipment | undefined) === null,
    equipmentOf: (id: string) => exercises.find((e) => e.id === id)?.equipment as Equipment | undefined,
    lastWeights: lastWeightsOf(mockState.logs.filter((l) => l.clientId === CLIENT_ID)),
    lastSets: lastSetsOf(mockState.logs.filter((l) => l.clientId === CLIENT_ID), startDate),
    // the zones in effect today, so a zone target shows as bpm like the API
    hrZones: profileOn(mockState.hrProfiles.filter((p) => p.clientId === CLIENT_ID), localDateOf(now))?.zones ?? null,
  };
  /** Last week's sessions without a log, or with the client's own, like the API (null when none). */
  const lastWeek = ((): PortalWeek | null => {
    if (!started || !ctx.lastWeekStart) return null;
    const week = currentWeek - 1;
    const doc = program.weeks.find((w) => w.week === week);
    const start = ctx.lastWeekStart;
    const own = doc ? named(doc.sessions).filter((s) => (done.get(s.id)?.loggedBy ?? "client") === "client") : [];
    if (own.length === 0) return null;
    return {
      week,
      startDate: start,
      endDate: addDays(start, 6),
      loggable: true,
      weekLabel: portalWeekLabel(program.phasing, week),
      sessions: portalSessions(own, maxes, (id) => done.get(id) ?? null, {
        ...loads,
        lastSets: lastSetsOf(mockState.logs.filter((l) => l.clientId === CLIENT_ID), start),
        hrZonesFor: (weekday) => profileOn(mockState.hrProfiles.filter((p) => p.clientId === CLIENT_ID), sessionDateIn(start, weekday))?.zones ?? null,
      }).map((s, i) => ({ ...s, id: aliasOf(s.id, i + 1, "last", CLIENT_ID) })),
    };
  })();

  const weeks: PortalWeek[] = [];
  for (const week of showNext ? [currentWeek, currentWeek + 1] : [currentWeek]) {
    const doc = program.weeks.find((w) => w.week === week);
    if (!doc && week !== currentWeek) continue;
    const start = week === currentWeek ? startDate : addDays(startDate, 7);
    weeks.push({
      week,
      startDate: start,
      endDate: addDays(start, 6),
      loggable: week === currentWeek && started,
      weekLabel: portalWeekLabel(program.phasing, week),
      sessions: doc
        ? portalSessions(named(doc.sessions), maxes, (id) => (week === currentWeek ? (done.get(id) ?? null) : null), {
            ...loads,
            hrZonesFor: (weekday) => profileOn(mockState.hrProfiles.filter((p) => p.clientId === CLIENT_ID), sessionDateIn(start, weekday))?.zones ?? null,
          }).map((s, i) => ({
            ...s,
            id: aliasOf(s.id, i + 1, week === currentWeek ? "this" : "next", CLIENT_ID),
          }))
        : [],
    });
  }
  const target = mockState.clients.find((c) => c.id === CLIENT_ID)?.cardioTarget ?? null;
  const cardio = portalCardio(
    target,
    mockState.logs.filter((l) => l.clientId === CLIENT_ID).map((l) => ({ date: l.date, kind: l.kind, cardio: l.cardio ?? null })),
    now,
    mockCardioSince(CLIENT_ID, now),
    ctx.endedOn != null,
  );
  return { program: { id: program.id, name: program.name, startsOn: program.startsOn ?? null }, currentWeek, weeks, lastWeek, cardio, endedOn: ctx.endedOn };
}

/** First day of "this week's cardio", like the API: the active block's week, else Monday. */
export function mockCardioSince(clientId: string, now = Date.now()): string {
  const program = activeProgram(clientId);
  const logs = program ? mockState.logs.filter((l) => l.programId === program.id).map((l) => ({ programId: l.programId, date: l.date, sets: [] })) : [];
  return cardioWeekStart(program, logs, localDateOf(now));
}

/** Same shape and rules as `GET /v1/portal/progress`: this week, the recent cardio, one VO₂max trend. */
export function mockPortalProgress(now = Date.now(), asked?: Vo2Protocol | null, scenario = mockScenario()): PortalProgressDto {
  const client = demoClient(scenario);
  const weekStart = mockCardioSince(client.id, now);
  const cardio = mockState.logs.filter((l) => l.clientId === client.id && l.kind === "cardio");
  const thisWeek = cardio.filter((l) => l.date >= weekStart).map((l) => ({ date: l.date, kind: l.kind, cardio: l.cardio ?? null }));
  const { minutes, sessions, load, byModality } = cardioWeekTotals(thisWeek, weekStart);
  const recent = [...cardio]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, RECENT_CARDIO)
    .map((l) =>
      portalCardioLog({
        id: l.sessionLogId,
        date: l.date,
        cardio: l.cardio ?? null,
        loggedBy: l.loggedBy ?? "trainer",
        trainerFeedback: l.trainerFeedback ?? null,
        reviewedAt: l.reviewedAt ?? null,
      }),
    );
  const tests = mockState.assessments.filter((a) => a.clientId === client.id).sort((a, b) => a.testedOn.localeCompare(b.testedOn));
  const protocols = [...new Set([...tests].reverse().map((a) => a.protocol))];
  const protocol = asked && protocols.includes(asked) ? asked : (protocols[0] ?? null);
  return PortalProgressDto.parse({
    week: { minutes, sessions, load, byModality, since: weekStart },
    target: portalCardio(client.cardioTarget ?? null, thisWeek, now, weekStart, context(now, scenario)?.endedOn != null),
    recent,
    vo2: { protocols, protocol, points: tests.filter((a) => a.protocol === protocol).map((a) => ({ testedOn: a.testedOn, value: a.result })) },
  });
}

/** The demo members' display units, kept for the tab like the API keeps them per client. */
const UNITS_KEY = "pt.mock.portalUnits";
function storedUnits(): Record<string, DisplayUnits> {
  try {
    return JSON.parse(sessionStorage.getItem(UNITS_KEY) ?? "{}") as Record<string, DisplayUnits>;
  } catch {
    return {};
  }
}

/** As many recent cardio logs as the API sends. */
const RECENT_CARDIO = 12;

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

/** Like the API's `portal` macro: 403 with the same plain words when the trainer has turned it off. */
function allow(perm: PortalPermission) {
  if (!mockPortalPermissions(clientIdOf())[perm]) throw fail(403, PORTAL_REFUSED[perm]);
}

const rawMockPortalApi: PortalApi = {
  async session() {
    const c = demoClient();
    // like the API: permissions only once the trainer has set any
    const permissions = mockStoredPermissions(c.id) ? mockPortalPermissions(c.id) : null;
    return { kind: "signedIn", me: { client: { id: c.id, name: c.name }, trainer: { name: MOCK_TRAINER_NAME }, ...(permissions ? { permissions } : {}) } };
  },
  async week() {
    await delay(250);
    return mockPortalWeek();
  },
  async settings() {
    await delay(150);
    return { units: displayUnitsOf(storedUnits()[clientIdOf()]) };
  },
  async saveSettings(units) {
    await delay(250);
    const parsed = DisplayUnits.safeParse(units);
    if (!parsed.success) throw fail(422, "invalid units");
    try {
      sessionStorage.setItem(UNITS_KEY, JSON.stringify({ ...storedUnits(), [clientIdOf()]: parsed.data }));
    } catch {
      // no storage: the choice lasts until reload
    }
    return { units: parsed.data };
  },
  async progress(protocol) {
    await delay(250);
    allow("history");
    return mockPortalProgress(Date.now(), protocol);
  },
  async log(asked: PortalLogInput): Promise<PortalSavedLog> {
    await delay(450);
    allow("log");
    const alias = asked.programSessionId;
    const input = { ...asked, programSessionId: realId(alias) };
    const CLIENT_ID = clientIdOf();
    // same rules as the API: the phone's date within a day of ours, nothing before the week
    const today = portalToday(input.today ?? localDateOf(Date.now()), Date.now());
    if (!today) throw fail(422, "check the date on your phone");
    const ctx = context(nowOfDate(today));
    if (!ctx) throw fail(422, "no active program");
    if (!ctx.started) throw fail(422, `your program starts on ${ctx.startDate}`);
    // this week's sessions, plus last week's as a grace window
    const lastWeek = ctx.lastWeekStart != null && weekSessions(ctx.program.weeks, ctx.currentWeek - 1).some((s) => s.id === input.programSessionId);
    if (!lastWeek && !weekSessions(ctx.program.weeks, ctx.currentWeek).some((s) => s.id === input.programSessionId)) {
      if (!ctx.program.weeks.some((w) => w.sessions.some((s) => s.id === input.programSessionId))) throw fail(422, "this session isn't in your program any more");
      throw fail(422, "only this week's and last week's sessions can be logged");
    }
    if (input.date > today) throw fail(422, "date is in the future");
    const earliest = lastWeek ? ctx.lastWeekStart! : ctx.startDate;
    if (input.date < earliest) throw fail(422, lastWeek ? "date is before last week" : "date is before this week");
    mockSkipCheck(ctx.program.id, input);
    const prepDone = mockPrepDone(ctx.program.id, input.programSessionId, input.sets, input.prepDone);
    const overPlan = mockRepsCheck(ctx.program.id, input.programSessionId, input.sets);
    const dupes = mockState.logs.filter(
      (l) => l.clientId === CLIENT_ID && l.programId === ctx.program.id && l.programSessionId === input.programSessionId,
    );
    const theirs = dupes.find((l) => (l.loggedBy ?? "trainer") !== "client");
    // like the API: a replace that names a log no longer there (a stale save landing late) is a 409
    const stale = input.onDuplicate === "replace" && !!input.expectedLogId && dupes.length > 0 && !dupes.some((l) => l.sessionLogId === input.expectedLogId);
    if (theirs || stale || (dupes.length > 0 && (input.onDuplicate ?? "reject") === "reject")) {
      const latest = theirs ?? dupes[0];
      throw new PortalDuplicateError({ id: latest.sessionLogId, date: latest.date, loggedBy: latest.loggedBy ?? "trainer" });
    }
    const replaced = dupes.filter((l) => !input.expectedLogId || l.sessionLogId === input.expectedLogId);
    if (replaced.length > 0) mockState.logs = mockState.logs.filter((l) => !replaced.includes(l));
    // Same as the API: the coach's note survives the edit; the reviewed mark follows D5.
    const removed = [...replaced].sort((a, b) => b.date.localeCompare(a.date));
    const review = carriedReview(removed, "client");
    const id = uuid();
    mockState.logs.push({
      sessionLogId: id,
      loggedBy: "client",
      clientId: CLIENT_ID,
      programId: ctx.program.id,
      programSessionId: input.programSessionId,
      // the session as prescribed, kept with the log like the API
      // (sets kept under an exercise swapped out or removed since, or in a changed slot's seconds, keep the one they were measured against)
      prescription: ((overPlan || swappedSince(sessionOf(ctx.program, input.programSessionId), input.sets).length > 0) && removed[0]?.prescription) || mockLogPrescription(ctx.program.id, input.programSessionId, CLIENT_ID, input.date),
      date: input.date,
      kind: normalizeKind(input.kind ?? "exercises"),
      cardio: input.cardio ?? null,
      perceivedEnergy: input.perceivedEnergy,
      readiness: input.readiness && Object.keys(input.readiness).length > 0 ? { ...input.readiness } : null,
      flags: input.flags?.length ? input.flags.map((f) => ({ ...f })) : null,
      notes: input.notes,
      // and so does how long the session took, unless this save says
      durationMin: input.durationMin ?? removed.find((l) => l.durationMin != null)?.durationMin ?? null,
      prepDone,
      ...review,
      sets: input.sets.map((s) => ({ ...s, type: s.type ?? "working" })),
    });
    return { id, programSessionId: alias, date: input.date, loggedBy: "client" };
  },
  async deleteLog(id) {
    await delay(200);
    allow("log");
    const CLIENT_ID = clientIdOf();
    // like the API: only a log whose session is in this week or last week's grace window
    const own = mockState.logs.find((l) => l.sessionLogId === id && l.clientId === CLIENT_ID && l.loggedBy === "client");
    const ctx = context();
    const open = (week: number) => !!ctx && weekSessions(ctx.program.weeks, week).some((s) => s.id === own?.programSessionId);
    if (own && !(ctx && (open(ctx.currentWeek) || (ctx.lastWeekStart != null && open(ctx.currentWeek - 1))))) {
      throw fail(409, "only this week's and last week's logs can be removed");
    }
    const before = mockState.logs.length;
    mockState.logs = mockState.logs.filter((l) => !(l.sessionLogId === id && l.clientId === CLIENT_ID && l.loggedBy === "client"));
    if (mockState.logs.length === before) throw fail(404, "log not found");
  },
  async linkInfo(token) {
    await delay(150);
    if (token === EXPIRED_TOKEN) return null;
    return { clientFirstName: demoClient().name.split(/\s+/)[0], trainerName: MOCK_TRAINER_NAME, signedIn: token === SIGNED_IN_TOKEN };
  },
  async openLink() {
    await delay(200);
  },
  async signOut() {},
  googleHref: (returnTo) => returnTo,
};

/** Like the live API with no signal: every call fails as Eden's failed fetch does, so offline is testable in mock mode. */
function offlineLikeLive(api: PortalApi): PortalApi {
  const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
  return Object.fromEntries(
    Object.entries(api).map(([k, fn]) => [
      k,
      typeof fn === "function" && k !== "googleHref"
        ? async (...args: unknown[]) => {
            if (offline()) {
              await delay(100);
              throw networkFailure();
            }
            return (fn as (...a: unknown[]) => unknown)(...args);
          }
        : fn,
    ]),
  ) as unknown as PortalApi;
}

export const mockPortalApi: PortalApi = offlineLikeLive(withKindAlias(rawMockPortalApi));
