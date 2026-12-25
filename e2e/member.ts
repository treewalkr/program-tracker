import { randomUUID } from "node:crypto";
import { expect, test as base, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { PrescribedSet, ProgramWeek } from "../packages/shared/src";
import { API_ORIGIN, TIME_ZONE } from "./env";

type Session = ProgramWeek["sessions"][number];

/** A saved log as the coach reads it (GET /v1/logs/sessions): the fields these tests look at. */
export interface SavedLog {
  id: string;
  programSessionId: string;
  date: string;
  notes: string | null;
  durationMin: number | null;
  loggedBy: "client" | "trainer";
  cardio: { durationSec?: number } | null;
  flags: { kind: string }[] | null;
  sets: { id: string; programExerciseId: string; exerciseId: string; setNumber: number; type: string; weightKg: number | null; reps: number; rpe: number | null; asPlanned: boolean }[];
}

export type SessionName = "Lower day" | "Upper day" | "Holds" | "Easy run";

/** Calendar days from an ISO date. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Today's date where the member is ("sv-SE" writes a date as YYYY-MM-DD). */
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE }).format(new Date());

const sets = (n: number, set: Partial<PrescribedSet>): PrescribedSet[] =>
  Array.from({ length: n }, (_, i) => ({ setNumber: i + 1, type: "working", reps: 8, amrap: false, ...set }));

/** One week's sessions, none on a fixed weekday, so the tests read the same on any day. */
function weekOf(week: number, exerciseId: (name: string) => string): ProgramWeek {
  const exercise = (name: string, order: number, prescribedSets: PrescribedSet[], more: { block?: "prep" } = {}) =>
    ({ id: randomUUID(), exerciseId: exerciseId(name), order, prescribedSets, ...more }) as Session["exercises"][number];
  const session = (name: SessionName, seq: number, more: Partial<Session>) =>
    ({ id: randomUUID(), name, seq, order: 0, kind: "exercises", weekday: null, exercises: [], ...more }) as Session;
  return {
    week,
    sessions: [
      session("Lower day", 1, { exercises: [exercise("Back Squat", 0, sets(3, { repsMin: 6, targetWeightKg: 60 })), exercise("Pull-Up", 1, sets(2, { reps: 5 }))] }),
      session("Upper day", 2, {
        exercises: [
          exercise("Dumbbell Row", 0, sets(2, { targetWeightKg: 22.5 })),
          // the last set is "to failure": no reps to prefill
          exercise("Bench Press", 1, [...sets(2, { targetWeightKg: 40 }), { setNumber: 3, type: "working", reps: 0, amrap: true, targetWeightKg: 40 }]),
          exercise("Pull-Up", 2, sets(2, { reps: 5 })),
        ],
      }),
      session("Holds", 3, { exercises: [exercise("Glute Bridge", 0, sets(1, { reps: 10 }), { block: "prep" }), exercise("Plank", 1, sets(2, { reps: 0, durationSeconds: 300 }))] }),
      session("Easy run", 4, { kind: "cardio", cardio: { modality: "Running", durationMin: 30, targetRpe: 4 } as Session["cardio"] }),
    ],
  };
}

/** What the coach does, through the API as the trainer app calls it. */
export class Coach {
  constructor(private readonly request: APIRequestContext) {}

  async call<T>(method: "GET" | "POST" | "PUT" | "PATCH", path: string, data?: unknown): Promise<T> {
    const res = await this.request.fetch(`${API_ORIGIN}/v1${path}`, { method, data });
    if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
    return (await res.json()) as T;
  }

  /** Exercise ids by exact name: a search's first hit may be another exercise. */
  async exerciseIds(): Promise<(name: string) => string> {
    const all = await this.call<{ id: string; name: string }[]>("GET", "/exercises");
    return (name) => {
      const found = all.find((e) => e.name === name);
      if (!found) throw new Error(`no exercise called ${name}`);
      return found.id;
    };
  }
}

/** One member of the coach's, with a program that is in its second week, on their phone. */
export class Member {
  constructor(
    readonly page: Page,
    readonly coach: Coach,
    readonly clientId: string,
    readonly programId: string,
    /** The program's first day; today is ten days on, so there is a whole last week behind it. */
    readonly startsOn: string,
    private readonly weeks: ProgramWeek[],
  ) {}

  static async create(page: Page, coach: Coach): Promise<Member> {
    const exerciseId = await coach.exerciseIds();
    const client = await coach.call<{ id: string }>("POST", "/clients", { name: "Nok Test", email: `${randomUUID()}@test.dev` });
    const weeks = [1, 2, 3, 4].map((n) => weekOf(n, exerciseId));
    const program = await coach.call<{ id: string }>("POST", "/programs", { name: "Test block", clientId: client.id, weeks });
    const startsOn = addDays(today(), -10);
    await coach.call("PATCH", `/programs/${program.id}/status`, { status: "active", startsOn });
    const { link } = await coach.call<{ link: string }>("POST", `/clients/${client.id}/portal`);

    // sign in as a member does: the coach's link, then the button (the link alone only checks it)
    await page.goto(link);
    await page.getByRole("button", { name: "Open my program" }).tap();
    await expect(page.getByRole("heading", { name: "Hi Nok" })).toBeVisible();
    return new Member(page, coach, client.id, program.id, startsOn, weeks);
  }

  sessionId(name: SessionName, when: "this week" | "last week" = "this week"): string {
    return this.weeks[when === "this week" ? 1 : 0].sessions.find((s) => s.name === name)!.id;
  }

  async open(name: SessionName, { when, lang = "en" }: { when?: "this week" | "last week"; lang?: "en" | "th" } = {}): Promise<void> {
    await this.page.goto(`/${lang}/me/log/${this.sessionId(name, when)}`);
    await this.expectForm(name);
  }

  /** The session's form is on screen, not the loading skeleton. */
  async expectForm(name: SessionName): Promise<void> {
    await expect(this.page.getByRole("heading", { name, level: 1 }), `the ${name} form opens`).toBeVisible();
  }

  /** A set's cell, by the words a screen reader says: "Bench Press Set 3, Reps". */
  cell(label: string): Locator {
    return this.page.getByRole("spinbutton", { name: label, exact: true });
  }

  button(name: string): Locator {
    return this.page.getByRole("button", { name, exact: true });
  }

  heading(name: string): Locator {
    return this.page.getByRole("heading", { name, exact: true });
  }

  get note(): Locator {
    return this.page.getByRole("textbox", { name: "Note for your coach" });
  }

  /** Move the session's start back in the draft the phone keeps, and reload: the page times a session from there. */
  async startedAgo(name: SessionName, minutes: number): Promise<void> {
    const startedAt = new Date(Date.now() - minutes * 60_000).toISOString();
    const draftStart = (set?: string) =>
      this.page.evaluate(
        ([sessionId, start]) => {
          const key = Object.keys(localStorage).find((k) => k.startsWith("pt:portal-log-draft:") && k.endsWith(sessionId!));
          const draft = key && JSON.parse(localStorage.getItem(key)!);
          if (key && draft && start) localStorage.setItem(key, JSON.stringify({ ...draft, startedAt: start }));
          return draft?.startedAt ?? null;
        },
        [this.sessionId(name), set],
      );
    // an edit still waiting to be written goes over ours on the way out, so check it held
    await expect(async () => {
      expect(await draftStart(), "the draft is on the phone").not.toBeNull();
      await draftStart(startedAt);
      await this.page.reload();
      await this.expectForm(name);
      expect(await draftStart(), "the draft has the earlier start").toBe(startedAt);
    }).toPass({ timeout: 15_000 });
  }

  /** Save, and wait for the confirmation. A refused save fails with the message the member got. */
  async save(): Promise<void> {
    await this.page.getByRole("button", { name: /^Save/ }).tap();
    const confirmed = this.heading("Saved. Nice work.");
    const refused = this.page.getByRole("alert").filter({ hasText: /\S/ });
    await expect(confirmed.or(refused), "the save gets an answer").toBeVisible();
    expect(await refused.allInnerTexts(), "the save isn't refused").toEqual([]);
  }

  async logs(name: SessionName, when?: "this week" | "last week"): Promise<SavedLog[]> {
    const all = await this.coach.call<SavedLog[]>("GET", `/logs/sessions?clientId=${this.clientId}&limit=100`);
    return all.filter((l) => l.programSessionId === this.sessionId(name, when));
  }

  /** The session's one log. */
  async log(name: SessionName, when?: "this week" | "last week"): Promise<SavedLog> {
    const found = await this.logs(name, when);
    expect(found, `${name} has one log`).toHaveLength(1);
    return found[0];
  }
}

/** `member` is new for each test, so tests run side by side. Any crash on the page or 5xx fails the test. */
export const test = base.extend<{ coach: Coach; member: Member; noCrashes: void }>({
  noCrashes: [
    async ({ page }, use) => {
      const crashes: string[] = [];
      page.on("pageerror", (e) => crashes.push(`page error: ${e.message}`));
      page.on("response", (r) => {
        const { pathname } = new URL(r.url());
        if (r.status() >= 500 && pathname.startsWith("/v1/")) crashes.push(`${r.request().method()} ${pathname}: ${r.status()}`);
      });
      await use();
      expect(crashes, "no page errors and no server errors").toEqual([]);
    },
    { auto: true },
  ],
  coach: async ({ request }, use) => use(new Coach(request)),
  member: async ({ page, coach }, use) => use(await Member.create(page, coach)),
});

export { expect };
