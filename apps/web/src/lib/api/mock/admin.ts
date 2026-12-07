import type { PlatformRole } from "@pt/shared";
import type { TrainerAccount } from "../admin";

/**
 * The demo's trainer accounts (Platform → Trainers), in memory for the tab: the
 * same calls as `adminApi`'s trainer ones, with the API's refusals, so the
 * console — roles included — can be tried without a server. "You" are the
 * env admin row (always admin, access always on).
 */
const day = 86_400_000;
const at = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString();

const seed = (): TrainerAccount[] => [
  { id: "mock-t-you", name: "You (demo)", email: "you@demo.test", avatarUrl: null, access: "active", isAdmin: true, platformRole: "admin", clientCount: 3, createdAt: at(400), lastSignInAt: at(0), disabledAt: null },
  { id: "mock-t-sue", name: "Sue Park", email: "sue@demo.test", avatarUrl: null, access: "active", isAdmin: false, platformRole: "support", clientCount: 0, createdAt: at(90), lastSignInAt: at(2), disabledAt: null },
  { id: "mock-t-kai", name: "Kai Tan", email: "kai@demo.test", avatarUrl: null, access: "active", isAdmin: false, platformRole: null, clientCount: 12, createdAt: at(200), lastSignInAt: at(1), disabledAt: null },
  { id: "mock-t-mo", name: "Mo Reyes", email: "mo@demo.test", avatarUrl: null, access: "invited", isAdmin: false, platformRole: null, clientCount: 0, createdAt: at(5), lastSignInAt: null, disabledAt: null },
];

let rows = seed();

/** Tests: back to the seed list. */
export const resetMockTrainers = () => {
  rows = seed();
};

const find = (id: string) => {
  const row = rows.find((r) => r.id === id);
  if (!row) throw new Error("trainer not found");
  return row;
};
const put = (next: TrainerAccount) => {
  rows = rows.map((r) => (r.id === next.id ? next : r));
  return { ...next };
};

export const mockAdminApi = {
  async trainers(): Promise<TrainerAccount[]> {
    return rows.map((r) => ({ ...r }));
  },
  async addTrainer(body: { name: string; email: string }): Promise<TrainerAccount> {
    const email = body.email.trim().toLowerCase();
    if (rows.some((r) => r.email === email)) throw new Error(`${email} already has an account`);
    const row: TrainerAccount = {
      id: `mock-t-${crypto.randomUUID()}`,
      name: body.name.trim(),
      email,
      avatarUrl: null,
      access: "invited",
      isAdmin: false,
      platformRole: null,
      clientCount: 0,
      createdAt: new Date().toISOString(),
      lastSignInAt: null,
      disabledAt: null,
    };
    rows = [...rows, row];
    return { ...row };
  },
  async updateTrainer(id: string, body: { name?: string; disabled?: boolean }): Promise<TrainerAccount> {
    const row = find(id);
    if (body.disabled && row.isAdmin) throw new Error("the admin account can't be disabled");
    const disabledAt = body.disabled === undefined ? row.disabledAt : body.disabled ? (row.disabledAt ?? new Date().toISOString()) : null;
    return put({
      ...row,
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      disabledAt,
      access: disabledAt ? "disabled" : row.lastSignInAt ? "active" : "invited",
    });
  },
  async removeTrainer(id: string): Promise<void> {
    const row = find(id);
    if (row.access !== "invited" || row.isAdmin) throw new Error("this trainer has signed in — disable them instead");
    rows = rows.filter((r) => r.id !== id);
  },
  async setRole(id: string, role: PlatformRole | null): Promise<TrainerAccount> {
    const row = find(id);
    if (row.isAdmin) throw new Error("the admin account's role can't be changed");
    return put({ ...row, platformRole: role });
  },
};
