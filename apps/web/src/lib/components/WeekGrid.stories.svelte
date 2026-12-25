<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { dayIntensityLevels } from '@pt/shared';
  import WeekGrid, { type ClientStrip, type StripDay, type StripSession } from './WeekGrid.svelte';
  import Panel from '$lib/ui/Panel.svelte';
  import { GRACE_DAYS, addDays, exceptionOrder, isPartial, stripWeeks, weekCounter } from '$lib/overview';
  import type { ClientDto } from '$lib/api/types';

  const { Story } = defineMeta({
    title: 'Domain/WeekGrid',
    component: WeekGrid,
    parameters: {
      docs: {
        description: {
          component:
            'Contributions grid: five past weeks as squares shaded by logged volume vs the client\'s usual day (done-1 → done-4; red edge = missed, amber = not logged yet, hairline = planned; a ramp fill with a red or amber edge = partly done), then this week as fixed-height labelled cells, loudest first: red fill + 2px red edge = missed, amber edge = not logged yet (within two days), blue ring = due today, grey = upcoming, soft green tint = done; extra sessions on a day are marks under the tag (square = exercises, disc = cardio), "+n" past three. Rows sort missed → not logged → due today → on track, looking back to the start of the previous block week (Mon–Sun without a program; the counter adds the days before this week as "from last week"); past eight active rows, on-track clients fold into one line ("Show all N"); clients with nothing this week collapse into one line with a reason label. The counter is one Label per part, coloured per part. Hover/focus a day for its sessions; click (tap) pins it, with Log links for due sessions.',
        },
      },
    },
  });

  // Week of Mon 2026-10-12 … Sun 2026-10-18, today Thursday; history from Sep 7.
  const today = '2026-10-15';
  const CARDIO = /bike|run|ride|zone|interval|conditioning/i;
  /** The calendar a story is drawn on: today and the six weeks ending with its week. */
  interface At { today: string; weeks: string[][] }
  const thursday: At = { today, weeks: stripWeeks(new Date(2026, 9, 15, 9)) };
  /** The Monday after: last Fri–Sun are history now, but still inside the look-back. */
  const monday: At = { today: '2026-10-19', weeks: stripWeeks(new Date(2026, 9, 19, 9)) };

  /** Deterministic noise so stories don't shift between renders. */
  function rng(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  interface Spec {
    id: string;
    name: string;
    /** weekday (1=Mon) → session names placed that day */
    plan?: Record<number, string[]>;
    program?: string | null;
    /** 0–1 chance a past session was skipped */
    skip?: number;
    /** Exactly these dates were skipped (overrides `skip`). */
    skipped?: string[];
    /** Cardio the client marked "not done" on these dates (a neutral skip, never logged). */
    notDone?: string[];
    /** Every past session logged, or none (missed — or not logged yet inside the grace period). */
    all?: 'logged' | 'missed';
    cardio?: ClientStrip['cardio'];
    unscheduled?: number;
    status?: ClientDto['status'];
    seed?: number;
  }

  function strip(spec: Spec, { today, weeks }: At = thursday): ClientStrip {
    const r = rng(spec.seed ?? spec.id.length * 7919);
    /** Past sessions on or after this date are still in the grace period. */
    const graceFrom = addDays(today, -GRACE_DAYS);
    /** No program anchor here: the look-back is last Mon–Sun plus this week's past days. */
    const lookFrom = addDays(weeks[weeks.length - 1][0], -7);
    const plan = spec.plan ?? {};
    const days: StripDay[][] = weeks.map((w) =>
      w.map((date, i): StripDay => {
        const names = plan[i + 1] ?? [];
        const sessions: StripSession[] = names.map((name, k) => {
          const id = `${spec.id}-${i + 1}-${k}`;
          const skipped = spec.all ? spec.all === 'missed' : spec.skipped ? spec.skipped.includes(date) : r() < (spec.skip ?? 0.15);
          const notDone = CARDIO.test(name) && !!spec.notDone?.includes(date);
          if (notDone) return { id, name, status: 'skipped', planned: true, kind: 'cardio', skipReasons: ['time'] };
          const status: StripSession['status'] =
            date > today
              ? 'upcoming'
              : date === today
                ? 'today'
                : skipped
                  ? date >= graceFrom
                    ? 'unlogged'
                    : 'missed'
                  : 'logged';
          return { id, name, status, planned: true, kind: CARDIO.test(name) ? 'cardio' : 'exercises' };
        });
        const logged = sessions.some((s) => s.status === 'logged');
        const worst = (['missed', 'unlogged', 'today', 'upcoming', 'skipped', 'logged'] as const).find((st) => sessions.some((s) => s.status === st));
        return {
          date,
          weekday: i + 1,
          status: worst ?? 'rest',
          sessions,
          volume: logged ? { basis: 'tonnage' as const, amount: Math.round(2500 + r() * 4000) } : null,
          level: 0,
          partial: isPartial(sessions),
          openSessionId: sessions.find((s) => s.status !== 'logged' && s.status !== 'skipped')?.id ?? undefined,
        };
      })
    );
    const flat = days.flat();
    dayIntensityLevels(flat.map((d) => d.volume)).forEach((l, i) => (flat[i].level = l));
    for (const d of flat) if (d.partial && d.level === 0) d.level = 1;
    const now = days[days.length - 1];
    const recent = flat.filter((d) => d.date >= lookFrom && d.date < today);
    const exception: ClientStrip['exception'] = recent.some((d) => d.status === 'missed')
      ? 'missed'
      : recent.some((d) => d.status === 'unlogged')
        ? 'unlogged'
        : now.some((d) => d.status === 'today')
        ? 'today'
        : now.some((d) => d.sessions.length) || spec.unscheduled
          ? 'on-track'
          : 'none';
    const client: ClientDto = {
      id: spec.id,
      name: spec.name,
      email: `${spec.id}@example.com`,
      status: spec.status ?? 'active',
      goals: null,
      limitations: null,
      sessionsPerWeek: Object.values(plan).flat().length || null,
      trainingDays: Object.keys(plan).map(Number),
    };
    return {
      client,
      program: spec.program === undefined ? 'Strength Base B' : spec.program,
      weeks: days,
      unscheduled: spec.unscheduled ?? 0,
      cardio: spec.cardio ?? null,
      exception,
      carriedFrom: lookFrom,
    };
  }

  const three = exceptionOrder([
    strip({ id: 'maya', name: 'Maya Chen', plan: { 1: ['Upper'], 2: ['Lower'], 4: ['Full body', 'Zone 2 bike'] }, unscheduled: 1, cardio: { done: 40, target: 120, unitLabel: 'min', since: '2026-10-12', sessions: 1, minutes: 40 } }),
    strip({ id: 'jonas', name: 'Jonas Berg', program: 'Hypertrophy Wave', plan: { 1: ['Push'], 3: ['Pull'], 5: ['Legs'], 6: ['Conditioning'] }, all: undefined, skip: 0.3, seed: 3 }),
    strip({ id: 'priya', name: 'Priya Nair', program: null, status: 'paused' }),
  ]);

  const NAMES = [
    'Ava Lindqvist', 'Ben Okafor', 'Chloé Martin', 'Dev Patel', 'Elif Kaya', 'Femi Adeyemi', 'Grace Liu', 'Hugo Moreau',
    'Isla Murphy', 'Jae-won Park', 'Kofi Mensah', 'Lena Fischer', 'Mateo Rossi', 'Nora Haddad', 'Omar Siddiqui', 'Pia Nyström',
    'Quinn Taylor', 'Rosa Jiménez', 'Sven Holm', 'Tara Singh', 'Umar Farouk', 'Vera Novak', 'Wen Zhao', 'Ximena Ruiz', 'Yusuf Demir',
  ];
  const PLANS: Record<number, string[]>[] = [
    { 1: ['Upper'], 3: ['Lower'], 5: ['Full body'] },
    { 2: ['Push'], 5: ['Pull'], 6: ['Legs'] },
    { 1: ['Lower — squat'], 3: ['Upper — press'] },
    { 1: ['Strength A'], 2: ['Zone 2 run'], 4: ['Strength B'], 7: ['Long ride'] },
  ];
  const many = exceptionOrder(
    NAMES.map((name, i) =>
      i % 9 === 8
        ? strip({ id: `c${i}`, name, program: null })
        : strip({ id: `c${i}`, name, plan: PLANS[i % PLANS.length], skip: (i % 5) * 0.08, seed: i + 1 })
    )
  );

  /** One idle client per reason: paused, no program, nothing planned this week. */
  const idleReasons = exceptionOrder([
    strip({ id: 'maya', name: 'Maya Chen', plan: { 1: ['Upper'], 3: ['Lower'], 5: ['Full body'] }, skip: 0 }),
    strip({ id: 'priya', name: 'Priya Nair', program: null, status: 'paused' }),
    strip({ id: 'sam', name: 'Sam Ortiz', program: null }),
    strip({ id: 'lea', name: 'Léa Dubois', program: 'Return to Run' }),
  ]);

  /** Today Thu: Monday is past the grace period (missed), Tue/Wed are still to log. */
  const grace = exceptionOrder([
    strip({ id: 'jonas', name: 'Jonas Berg', plan: { 1: ['Push'], 2: ['Pull'], 3: ['Legs'], 5: ['Conditioning'] }, skip: 1 }),
    strip({ id: 'maya', name: 'Maya Chen', plan: { 1: ['Upper'], 3: ['Lower'], 4: ['Full body', 'Zone 2 bike'] }, skip: 0.5, seed: 9 }),
    strip({ id: 'ada', name: 'Ada Okoye', plan: { 2: ['Strength A'], 4: ['Strength B'] }, skip: 0, seed: 4 }),
  ]);

  /** Only logging is behind: the counter shows amber Labels only, no red. */
  const behind = exceptionOrder([
    strip({ id: 'maya', name: 'Maya Chen', plan: { 3: ['Lower'], 6: ['Upper'] }, skip: 1 }),
    strip({ id: 'ada', name: 'Ada Okoye', plan: { 1: ['Strength A'], 2: ['Zone 2 run'], 4: ['Strength B'] }, skip: 0, seed: 4 }),
  ]);

  const allLogged = exceptionOrder([
    strip({ id: 'maya', name: 'Maya Chen', plan: { 1: ['Upper'], 2: ['Lower'], 4: ['Full body'] }, all: 'logged' }),
    strip({ id: 'jonas', name: 'Jonas Berg', plan: { 1: ['Push'], 3: ['Pull'], 5: ['Legs'] }, all: 'logged', seed: 11 }),
  ]);

  const allMissed = exceptionOrder([
    strip({ id: 'maya', name: 'Maya Chen', plan: { 1: ['Upper'], 2: ['Lower'], 4: ['Full body'] }, all: 'missed' }),
    strip({ id: 'jonas', name: 'Jonas Berg', plan: { 1: ['Push'], 3: ['Pull'], 5: ['Legs'] }, all: 'missed', seed: 11 }),
  ]);

  /** Today Mon: last week's tail is history now but still inside the look-back — Jonas skipped Fri
   *  (missed) and hasn't reported Sun, Maya hasn't reported Sat — so they sort first and the counter
   *  reads "3 from last week". */
  const carryOver = exceptionOrder([
    strip({ id: 'ada', name: 'Ada Okoye', plan: { 1: ['Strength A'], 4: ['Strength B'] }, skip: 0, seed: 4 }, monday),
    strip({ id: 'jonas', name: 'Jonas Berg', plan: { 1: ['Push'], 5: ['Pull'], 6: ['Legs'], 7: ['Long ride'] }, skipped: ['2026-10-16', '2026-10-18'], seed: 3 }, monday),
    strip({ id: 'maya', name: 'Maya Chen', plan: { 1: ['Upper'], 3: ['Lower'], 6: ['Full body'], 7: ['Zone 2 bike'] }, skipped: ['2026-10-17'], seed: 9 }, monday),
  ]);

  const multi = exceptionOrder([
    strip({ id: 'nat', name: 'Nattapong W.', plan: { 1: ['Back / Biceps', 'Zone 2 run'], 2: ['Core / VO2max', 'Mobility'], 4: ['Chest / Triceps', 'Intervals', 'Stretch'] }, cardio: { done: 35, target: 180, unitLabel: 'min', since: '2026-10-15', sessions: 1, minutes: 35 } }),
    strip({ id: 'maya', name: 'Maya Chen', plan: { 3: ['Full body', 'Zone 2 bike'], 5: ['Upper', 'Lower'] }, seed: 5 }),
    strip({ id: 'kofi', name: 'Kofi Mensah', plan: { 2: ['Long ride', 'Strength A', 'Intervals', 'Core', 'Mobility'], 6: ['Zone 2 run', 'Zone 2 bike'] }, seed: 2, cardio: { done: 2, target: 4, unitLabel: 'sessions', since: '2026-10-12', sessions: 2, minutes: 75 } }),
  ]);

  /** Cardio the client skipped ("not done · No time"): a neutral dashed cell, never "done". */
  const cardioSkipped = exceptionOrder([
    strip({ id: 'nok', name: 'Nok Siriporn', plan: { 1: ['Zone 2 run'], 3: ['Easy bike'], 6: ['Intervals'] }, notDone: ['2026-10-14', '2026-10-07'], skip: 0, seed: 6 }),
    strip({ id: 'maya', name: 'Maya Chen', plan: { 1: ['Upper'], 2: ['Zone 2 bike', 'Lower'] }, notDone: ['2026-10-13'], skip: 0, seed: 5 }),
  ]);
</script>

{#snippet template(args: { strips: ClientStrip[]; today: string; showOnTrack?: boolean })}
  {@const count = weekCounter(args.strips, args.today)}
  <div style="max-width: 1140px;">
    <Panel title="Training week" {count}>
      <WeekGrid {...args} />
    </Panel>
  </div>
{/snippet}

{#snippet narrow(args: { strips: ClientStrip[]; today: string })}
  {@const count = weekCounter(args.strips, args.today)}
  <div style="max-width: 360px;">
    <Panel title="Training week" {count}>
      <WeekGrid {...args} />
    </Panel>
  </div>
{/snippet}

<Story name="Three clients" {template} args={{ strips: three, today }} />

<!-- Past eight active rows, on-track clients fold into one line (collapsed here whatever was saved). -->
<Story name="25 clients" exportName="TwentyFiveClients" {template} args={{ strips: many, today, showOnTrack: false }} />

<Story name="On-track expanded" {template} args={{ strips: many, today, showOnTrack: true }} />

<Story name="Idle clients" {template} args={{ strips: idleReasons, today }} />

<Story name="Grace period" {template} args={{ strips: grace, today }} />

<Story name="Behind on logging" {template} args={{ strips: behind, today }} />

<Story name="Cardio skipped" {template} args={{ strips: cardioSkipped, today }} />

<Story name="All logged" {template} args={{ strips: allLogged, today }} />

<!-- Nothing logged: past days are missed, the last two still to log, today due. -->
<Story name="All missed" {template} args={{ strips: allMissed, today }} />

<Story name="Monday carry-over" {template} args={{ strips: carryOver, today: monday.today }} />

<Story name="Multi-session days" {template} args={{ strips: multi, today }} />

<Story name="Narrow" template={narrow} args={{ strips: three, today }} />
