import { assertTestDatabaseUrl, prepareTestDatabase } from "../apps/api/src/testing/test-db";
import type { exercises as Exercises } from "../packages/db/src/schema";
import { API_PORT, DATABASE_NAME, DATABASE_URL, TIME_ZONE, WEB_ORIGIN } from "./env";

/**
 * The API for the browser tests, on a database it empties first. Started by playwright.config.ts.
 *
 * It takes nothing from the shell that ran the tests: one with `.env.production` sourced holds the
 * live DATABASE_URL and provider keys. Everything the API reads is set here.
 */
const KEEP = new Set(["PATH", "HOME", "TMPDIR", "TZ"]);
for (const name of Object.keys(process.env)) if (!KEEP.has(name)) delete process.env[name];
Object.assign(process.env, {
  DATABASE_URL,
  API_PORT: String(API_PORT),
  AUTH_DISABLED: "true",
  GOOGLE_CLIENT_ID: "",
  APP_URL: WEB_ORIGIN,
  CORS_ORIGINS: WEB_ORIGIN,
});

const name = assertTestDatabaseUrl(process.env.DATABASE_URL);
if (name !== DATABASE_NAME) throw new Error(`browser tests only run on ${DATABASE_NAME}, not ${name}`);
if (Intl.DateTimeFormat().resolvedOptions().timeZone !== TIME_ZONE) throw new Error(`the API must run with TZ=${TIME_ZONE}`);
if (!(await prepareTestDatabase(DATABASE_URL))) {
  console.error("browser tests need Postgres on localhost:5433: bun run db:up");
  process.exit(1);
}

// Beside the two fixtures of prepareTestDatabase (Back Squat, Bench Press)
const LIBRARY: (typeof Exercises.$inferInsert)[] = [
  { name: "Leg Press", equipment: "machine", primaryMuscleGroup: "quads", movementPatterns: ["knee_dominant"] },
  { name: "Dumbbell Row", equipment: "dumbbell", primaryMuscleGroup: "back", movementPatterns: ["horizontal_pull"] },
  { name: "Pull-Up", equipment: "bodyweight", primaryMuscleGroup: "back", movementPatterns: ["vertical_pull"] },
  { name: "Glute Bridge", equipment: "bodyweight", primaryMuscleGroup: "glutes", movementPatterns: ["hip_dominant"] },
  { name: "Plank", equipment: "bodyweight", primaryMuscleGroup: "core", movementPatterns: ["anti_extension"] },
];
// imported only now: both connect to whatever DATABASE_URL says when they load
const { db, exercises } = await import("../packages/db/src");
await db.insert(exercises).values(LIBRARY);
await import("../apps/api/src/index");
