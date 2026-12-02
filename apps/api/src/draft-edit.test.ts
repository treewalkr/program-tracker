import { describe, expect, test } from "bun:test";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, aiGenerations, chatMessages, llmBlobs, llmCalls, trainers } from "@pt/db";
import { DRAFT_EDIT_NOTE_PREFIX, parseDraftEditRevision } from "@pt/shared";
import { loadRevisionConversation } from "./lib/revision";
import { HAND_EDIT_RULE } from "./ai/prompt";
import { PHASING_EDIT_MESSAGE } from "./lib/phasing-edit";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { app } from "./app";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select().from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping draft edit tests");
}

const call = async (method: string, path: string, body?: unknown) => {
  const res = await app.handle(
    new Request(`http://local${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};

/** The prompt text a logged LLM call sent (all messages joined). */
async function promptOf(chatMessageId: string): Promise<string> {
  const [row] = await db.select().from(llmCalls).where(eq(llmCalls.chatMessageId, chatMessageId));
  const blobs = await db
    .select()
    .from(llmBlobs)
    .where(inArray(llmBlobs.sha256, row.requestBlobIds.map((b) => b.sha)));
  return blobs.map((b) => b.content).join("\n");
}

describe.skipIf(!dbUp)("draft hand edits (no AI)", () => {
  let clientId = "";
  let genId = "";
  let editedId = "";
  let undo: unknown[] = [];
  let note = "";

  test("setup: client and a validated block draft", async () => {
    const c = await call("POST", "/v1/clients", { name: "Hand Edit Client", email: `edit-${crypto.randomUUID()}@test.dev`, sessionsPerWeek: 2 });
    expect(c.status).toBe(201);
    clientId = c.body.id;
    const g = await call("POST", "/v1/ai/generate", { clientId, providerId: "mock" });
    expect(g.status).toBe(201);
    genId = g.body.id;
    expect(g.body.draft.weeks[0].sessions[0].exercises.length).toBeGreaterThan(1);
  });

  test("an edit saves the next version, replayed on the server, with an edit note in the chat", async () => {
    const parent = (await call("GET", `/v1/ai/generations/${genId}`)).body;
    const moved = parent.draft.weeks[0].sessions[0].exercises[1];
    const res = await call("POST", `/v1/ai/generations/${genId}/edit`, {
      ops: [{ op: "moveTo", refs: [{ day: 1, slot: 2 }], day: 2 }],
    });
    expect(res.status).toBe(201);
    const { generation, message } = res.body;
    expect(res.body.folded).toBe(false);
    expect(res.body.version).toBe(2);
    editedId = generation.id;
    undo = res.body.undo;
    note = message.content;

    expect(generation.parentGenerationId).toBe(genId);
    expect(generation.status).toBe("validated");
    expect(generation.manualEdit).toBe(true);
    expect(generation.revisionMessage).toStartWith("Edited by you: moved ");
    expect(generation.draft.weeks[0].sessions[0].exercises).toHaveLength(parent.draft.weeks[0].sessions[0].exercises.length - 1);
    expect(generation.draft.weeks[0].sessions[1].exercises).toContainEqual(moved);

    expect(message.kind).toBe("edit");
    expect(message.role).toBe("trainer");
    expect(message.generationId).toBe(generation.id);
    expect(note).toBe(`${DRAFT_EDIT_NOTE_PREFIX} (v2): ${generation.revisionMessage.slice("Edited by you: ".length)}.`);
    expect(note).toContain("to Session 2");
  });

  test("only the latest version is editable", async () => {
    const res = await call("POST", `/v1/ai/generations/${genId}/edit`, {
      ops: [{ op: "superset", ref: { day: 1, slot: 1 }, with: "below" }],
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("only the latest version can be edited");
  });

  test("bad ops and no-op edits are refused", async () => {
    const bad = await call("POST", `/v1/ai/generations/${editedId}/edit`, { ops: [{ op: "rename" }] });
    expect(bad.status).toBe(422);
    expect(bad.body.error).toBe("invalid edit");

    const stale = await call("POST", `/v1/ai/generations/${editedId}/edit`, {
      ops: [{ op: "leave", ref: { day: 1, slot: 9 } }],
    });
    expect(stale.status).toBe(422);
    expect(stale.body.error).toBe("no exercise at session 1, slot 9");

    const noop = await call("POST", `/v1/ai/generations/${editedId}/edit`, {
      ops: [{ op: "move", refs: [{ day: 1, slot: 1 }], dir: "up" }],
    });
    expect(noop.status).toBe(422);
    expect(noop.body.error).toBe("the draft is unchanged");

    const missing = await call("POST", `/v1/ai/generations/00000000-0000-0000-0000-000000000000/edit`, { ops: undo });
    expect(missing.status).toBe(404);
  });

  test("the edit note reaches the proposal/build conversation and the system prompt rule", async () => {
    const conversation = await loadRevisionConversation(editedId);
    expect(conversation).toContain(`Trainer: ${note}`);

    // A proposal turn on the edited version: the model gets the note in its conversation.
    const turn = await call("POST", "/v1/ai/chat/turn", { clientId, generationId: editedId, message: "Swap the curls for hammer curls", providerId: "mock" });
    expect(turn.status).toBe(201);
    const [row] = await db.select().from(llmCalls).where(eq(llmCalls.chatMessageId, turn.body.messages[1].id));
    expect((row.context as { conversation: string }).conversation).toContain(note);
    expect((row.context as { parentGenerationId: string }).parentGenerationId).toBe(editedId);
  });

  test("the edit note reaches the chat Q&A prompt, with the rule", async () => {
    const res = await call("POST", "/v1/ai/chat", { clientId, message: "Why is this order better?", providerId: "mock" });
    expect(res.status).toBe(201);
    const prompt = await promptOf(res.body.messages[1].id);
    expect(prompt).toContain(note);
    expect(prompt).toContain(HAND_EDIT_RULE);
  });

  test("a proposal made before a hand edit can't be built over it", async () => {
    const c = await call("POST", "/v1/clients", { name: "Stale Proposal Client", email: `stale-${crypto.randomUUID()}@test.dev`, sessionsPerWeek: 2 });
    const g = await call("POST", "/v1/ai/generate", { clientId: c.body.id, providerId: "mock" });
    const turn = await call("POST", "/v1/ai/chat/turn", { clientId: c.body.id, generationId: g.body.id, message: "Add a core finisher", providerId: "mock" });
    expect(turn.status).toBe(201);
    const edit = await call("POST", `/v1/ai/generations/${g.body.id}/edit`, {
      ops: [{ op: "moveTo", refs: [{ day: 1, slot: 2 }], day: 2 }],
    });
    expect(edit.status).toBe(201);
    const built = await call("POST", `/v1/ai/chat/proposals/${turn.body.messages[1].id}/build`, { providerId: "mock" });
    expect(built.status).toBe(409);
  });

  test("undo restores the previous draft as another new version", async () => {
    const res = await call("POST", `/v1/ai/generations/${editedId}/edit`, { ops: undo });
    expect(res.status).toBe(201);
    const original = (await call("GET", `/v1/ai/generations/${genId}`)).body;
    expect(res.body.generation.parentGenerationId).toBe(editedId);
    expect(res.body.generation.draft.weeks[0].sessions).toEqual(original.draft.weeks[0].sessions);
    expect(res.body.message.content).toStartWith(`${DRAFT_EDIT_NOTE_PREFIX} (v3): Undid: `);
    expect(res.body.message.content).toEndWith("order and supersets put back.");

    const edits = await db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.clientId, clientId), eq(chatMessages.kind, "edit")));
    expect(edits).toHaveLength(2);
  });

  test("drafts that are not validated are refused; week drafts edit like blocks", async () => {
    const [gen] = await db.select().from(aiGenerations).where(eq(aiGenerations.id, genId));
    const [pending] = await db
      .insert(aiGenerations)
      .values({ trainerId: gen.trainerId, clientId, kind: "block", providerId: "mock", model: "mock-draft-v1", status: "pending" })
      .returning();
    const res = await call("POST", `/v1/ai/generations/${pending.id}/edit`, { ops: undo });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("generation is pending, not validated");

    const [week] = await db
      .insert(aiGenerations)
      .values({ trainerId: gen.trainerId, clientId, kind: "week", targetWeek: 2, providerId: "mock", model: "mock-draft-v1", status: "validated", draft: gen.draft })
      .returning();
    const w = await call("POST", `/v1/ai/generations/${week.id}/edit`, { ops: [{ op: "moveTo", refs: [{ day: 1, slot: 2 }], day: 2 }] });
    expect(w.status).toBe(201);
  });
});

describe.skipIf(!dbUp)("trainer order wins after a hand edit", () => {
  const names = (gen: any, day = 1) => gen.draft.weeks[0].sessions[day - 1].exercises.map((e: any) => e.exerciseName as string);
  let clientId = "";
  let genId = "";
  let editedId = "";
  let order: string[] = [];
  let draft: any = null;

  test("moving a Str row above Primary is saved, and the version is trainer-ordered", async () => {
    const c = await call("POST", "/v1/clients", { name: "Trainer Order Client", email: `order-${crypto.randomUUID()}@test.dev`, sessionsPerWeek: 2 });
    clientId = c.body.id;
    const g = await call("POST", "/v1/ai/generate", { clientId, providerId: "mock" });
    genId = g.body.id;
    expect(g.body.trainerOrder).toBe(false);
    const ex = g.body.draft.weeks[0].sessions[0].exercises;
    expect([ex[0].role, ex[1].role]).toEqual(["primary", "strength"]);

    const res = await call("POST", `/v1/ai/generations/${genId}/edit`, { ops: [{ op: "move", refs: [{ day: 1, slot: 2 }], dir: "up" }] });
    expect(res.status).toBe(201);
    editedId = res.body.generation.id;
    order = names(res.body.generation);
    expect(order.slice(0, 2)).toEqual([ex[1].exerciseName, ex[0].exerciseName]);
    expect(res.body.generation.trainerOrder).toBe(true);
  });

  test("a second edit starts from the stored order: Primary can land below an accessory", async () => {
    const res = await call("POST", `/v1/ai/generations/${editedId}/edit`, { ops: [{ op: "moveTo", refs: [{ day: 1, slot: 2 }], day: 2 }] });
    expect(res.status).toBe(200);
    expect(res.body.folded).toBe(true);
    expect(names(res.body.generation)).toEqual([order[0]]);
    const day2 = res.body.generation.draft.weeks[0].sessions[1].exercises;
    expect(day2.at(-1).exerciseName).toBe(order[1]);
    expect(day2.at(-1).role).toBe("primary");
    expect(day2.at(-2).role).toBe("accessory");
    editedId = res.body.generation.id;
  });

  test("a revision child inherits the trainer order", async () => {
    const res = await call("POST", `/v1/ai/generations/${editedId}/revise`, { message: "Keep it as is" });
    expect(res.status).toBe(201);
    expect(res.body.trainerOrder).toBe(true);
    editedId = res.body.id;
    draft = res.body.draft;
    // The mock revision keeps the sessions, so the order is still not role order.
    expect(draft.weeks[0].sessions[1].exercises.at(-1).role).toBe("primary");
  });

  test("approve keeps the trainer order", async () => {
    const res = await call("POST", `/v1/ai/generations/${editedId}/approve`, {});
    expect(res.status).toBe(201);
    const exerciseSessions = draft.weeks[0].sessions.filter((s: any) => s.kind !== "cardio");
    exerciseSessions.forEach((d: any, i: number) => {
      const s = res.body.weeks[0].sessions.find((x: any) => x.kind === "exercises" && x.seq === i + 1);
      expect(s.exercises.map((e: any) => e.exerciseName)).toEqual(d.exercises.map((e: any) => e.exerciseName));
    });
  });
});

describe.skipIf(!dbUp)("consecutive hand edits fold into one version", () => {
  // The mock draft: two exercise sessions of two exercises each.
  const up = (day: number) => ({ ops: [{ op: "move", refs: [{ day, slot: 2 }], dir: "up" }] });
  const edit = (id: string, body: unknown) => call("POST", `/v1/ai/generations/${id}/edit`, body);
  const edits = (clientId: string) =>
    db.select().from(chatMessages).where(and(eq(chatMessages.clientId, clientId), eq(chatMessages.kind, "edit")));
  let clientId = "";
  let rootId = "";
  let v2 = "";
  let undo: unknown[] = [];

  test("a second edit updates the hand-edit version and rewrites its note", async () => {
    const c = await call("POST", "/v1/clients", { name: "Fold Client", email: `fold-${crypto.randomUUID()}@test.dev`, sessionsPerWeek: 2 });
    clientId = c.body.id;
    const g = await call("POST", "/v1/ai/generate", { clientId, providerId: "mock" });
    rootId = g.body.id;
    const first = await edit(rootId, up(1));
    expect(first.status).toBe(201);
    v2 = first.body.generation.id;

    const second = await edit(v2, up(2));
    expect(second.status).toBe(200);
    expect(second.body.folded).toBe(true);
    expect(second.body.version).toBe(2);
    expect(second.body.generation.id).toBe(v2);
    expect(second.body.message.id).toBe(first.body.message.id);
    expect(second.body.changes).toHaveLength(1);
    const [a] = first.body.changes;
    const [b] = second.body.changes;
    expect(second.body.generation.revisionMessage).toBe(`Edited by you: ${a}; ${b}`);
    expect(second.body.message.content).toBe(`${DRAFT_EDIT_NOTE_PREFIX} (v2): ${a}; ${b}.`);

    const gens = await db.select().from(aiGenerations).where(eq(aiGenerations.clientId, clientId));
    expect(gens).toHaveLength(2);
    expect(await edits(clientId)).toHaveLength(1);
    undo = second.body.undo;
  });

  test("after a chat message in between, the fold adds a continued note", async () => {
    const chat = await call("POST", "/v1/ai/chat", { clientId, message: "Looks good?", providerId: "mock" });
    expect(chat.status).toBe(201);
    const res = await edit(v2, { ops: [{ op: "superset", ref: { day: 1, slot: 1 }, with: "below" }] });
    expect(res.status).toBe(200);
    expect(res.body.generation.id).toBe(v2);
    expect(res.body.message.content).toBe(`${DRAFT_EDIT_NOTE_PREFIX} (v2, continued): ${res.body.changes[0]}.`);
    expect(res.body.generation.revisionMessage.split("; ")).toHaveLength(3);
    const notes = await edits(clientId);
    expect(notes).toHaveLength(2);
    expect(notes.every((n) => n.generationId === v2)).toBe(true);
    undo = res.body.undo;
  });

  test("the AI-facing conversation and prompt carry the accumulated changes", async () => {
    const notes = (await edits(clientId)).map((n) => n.content);
    const conversation = await loadRevisionConversation(v2);
    for (const n of notes) expect(conversation).toContain(`Trainer: ${n}`);

    const res = await call("POST", "/v1/ai/chat", { clientId, message: "Why this order?", providerId: "mock" });
    const prompt = await promptOf(res.body.messages[1].id);
    for (const n of notes) expect(prompt).toContain(n);
    expect(prompt).toContain(HAND_EDIT_RULE);
  });

  test("undo folds too; undoing back to the parent keeps the version as 'changes undone'", async () => {
    const back = await edit(v2, { ops: undo });
    expect(back.status).toBe(200);
    expect(back.body.message.content).toEndWith("order and supersets put back.");
    expect(back.body.message.content).toContain("Undid: ");
    expect(back.body.generation.revisionMessage).toEndWith("…and 1 more");

    // Put everything back to v1 in one restore: the inverse of all hand edits.
    const [root] = await db.select().from(aiGenerations).where(eq(aiGenerations.id, rootId));
    const [cur] = await db.select().from(aiGenerations).where(eq(aiGenerations.id, v2));
    const key = (e: any) => e.exerciseName;
    const at = new Map<string, { day: number; slot: number }>();
    cur.draft!.weeks[0].sessions.forEach((s, d) => s.exercises.forEach((e, i) => at.set(key(e), { day: d + 1, slot: i + 1 })));
    const restore = {
      op: "restore",
      sessions: root.draft!.weeks[0].sessions.map((s) =>
        s.exercises.map((e) => ({ from: at.get(key(e))!, group: e.group ?? null, sets: e.prescribedSets.length }))
      ),
    };
    const res = await edit(v2, { ops: [restore] });
    expect(res.status).toBe(200);
    expect(res.body.generation.id).toBe(v2);
    expect(res.body.generation.revisionMessage).toBe("Edited by you: changes undone");
    expect(res.body.message.content).toBe(`${DRAFT_EDIT_NOTE_PREFIX} (v2, continued): changes undone, the draft is back to v1.`);
    const gens = await db.select().from(aiGenerations).where(eq(aiGenerations.clientId, clientId));
    expect(gens).toHaveLength(2);
  });

  test("an AI build after an edit starts a new version, and the next edit makes another", async () => {
    const rev = await call("POST", `/v1/ai/generations/${v2}/revise`, { message: "Keep it as is" });
    expect(rev.status).toBe(201);
    const res = await edit(rev.body.id, up(1));
    expect(res.status).toBe(201);
    expect(res.body.folded).toBe(false);
    expect(res.body.version).toBe(4);
    expect(res.body.generation.parentGenerationId).toBe(rev.body.id);
  });

  test("a block-plan edit is not folded into", async () => {
    const [last] = await db.select().from(aiGenerations).where(eq(aiGenerations.clientId, clientId)).orderBy(desc(aiGenerations.createdAt)).limit(1);
    // What savePhasingEdit saves: a manual child with no edit note.
    const [plan] = await db
      .insert(aiGenerations)
      .values({ ...last, id: undefined, createdAt: undefined, parentGenerationId: last.id, revisionMessage: PHASING_EDIT_MESSAGE, manualEdit: true })
      .returning();
    const res = await edit(plan.id, up(1));
    expect(res.status).toBe(201);
    expect(res.body.folded).toBe(false);
    expect(res.body.generation.parentGenerationId).toBe(plan.id);
  });

  test("an open proposal on the version stops the fold", async () => {
    const [last] = await db.select().from(aiGenerations).where(eq(aiGenerations.clientId, clientId)).orderBy(desc(aiGenerations.createdAt)).limit(1);
    const turn = await call("POST", "/v1/ai/chat/turn", { clientId, generationId: last.id, message: "Add a core finisher", providerId: "mock" });
    expect(turn.status).toBe(201);
    const res = await edit(last.id, up(1));
    expect(res.status).toBe(201);
    expect(res.body.folded).toBe(false);
  });

  test("two quick edits on the same version both land", async () => {
    const [last] = await db.select().from(aiGenerations).where(eq(aiGenerations.clientId, clientId)).orderBy(desc(aiGenerations.createdAt)).limit(1);
    const [x, y] = await Promise.all([
      edit(last.id, up(2)),
      edit(last.id, { ops: [{ op: "superset", ref: { day: 1, slot: 1 }, with: "below" }] }),
    ]);
    expect([x.status, y.status]).toEqual([200, 200]);
    const [after] = await db.select().from(aiGenerations).where(eq(aiGenerations.id, last.id));
    const { changes, more } = parseDraftEditRevision(after.revisionMessage);
    expect(changes.length + more).toBe(3);
    expect(after.draft!.weeks[0].sessions[0].exercises.every((e) => e.group)).toBe(true);
  });
});

describe.skipIf(!dbUp)("draft content edits (sets, exercises, sessions, cardio)", () => {
  let clientId = "";
  let genId = "";
  const edit = (id: string, ops: unknown[]) => call("POST", `/v1/ai/generations/${id}/edit`, { ops });
  const latest = async () =>
    (await db.select().from(aiGenerations).where(eq(aiGenerations.clientId, clientId)).orderBy(desc(aiGenerations.createdAt)).limit(1))[0];
  const set = (n: number) => ({ setNumber: n, type: "working", reps: 6, amrap: false, targetWeightKg: 100, targetRpe: 8 });

  test("setup: client and a validated block draft", async () => {
    const c = await call("POST", "/v1/clients", { name: "Content Edit Client", email: `content-${crypto.randomUUID()}@test.dev`, sessionsPerWeek: 2 });
    expect(c.status).toBe(201);
    clientId = c.body.id;
    const g = await call("POST", "/v1/ai/generate", { clientId, providerId: "mock" });
    expect(g.status).toBe(201);
    genId = g.body.id;
  });

  test("a sets edit is replayed, worded in the chat note, and undone with the returned revert", async () => {
    const res = await edit(genId, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: [set(1), set(2), set(3), set(4)] }]);
    expect(res.status).toBe(201);
    const name = res.body.generation.draft.weeks[0].sessions[0].exercises.find((e: any) => e.prescribedSets.length === 4)?.exerciseName;
    expect(res.body.changes[0]).toContain(`${name}: 4×6 @RPE 8 · 100 kg`);
    expect(res.body.message.content).toStartWith(`${DRAFT_EDIT_NOTE_PREFIX} (v2): ${name}: 4×6`);
    expect(res.body.undo[0].op).toBe("revert");
    const back = await edit(res.body.generation.id, res.body.undo);
    expect(back.status).toBe(200);
    // The undo says it is one, and what it put back, read from the weeks.
    expect(back.body.changes).toHaveLength(1);
    expect(back.body.changes[0]).toStartWith(`Undid: W1 ${name} `);
    expect(back.body.generation.revisionMessage).toBe("Edited by you: changes undone");
  });

  test("an undo made stale by a newer edit is a 409, and can't bring in made-up content", async () => {
    const id = (await latest()).id;
    const first = await edit(id, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: [set(1), set(2)] }]);
    expect([200, 201]).toContain(first.status);
    const second = await edit(first.body.generation.id, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: [set(1), set(2), set(3), set(4), set(5)] }]);
    expect([200, 201]).toContain(second.status);
    // The first edit's undo would wipe the second.
    const stale = await edit(second.body.generation.id, first.body.undo);
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe("This draft changed since that edit; Undo is off");

    // An undo honestly stamped but carrying an exercise the library doesn't have.
    const undo = second.body.undo[0];
    const forged = structuredClone(undo);
    forged.weeks[0].sessions[0].exercises[0] = { ...forged.weeks[0].sessions[0].exercises[0], exerciseId: crypto.randomUUID() };
    const bad = await edit(second.body.generation.id, [forged]);
    expect(bad.status).toBe(422);
    expect(bad.body.error).toStartWith("not in your exercise library");

    // In order, the undo still works.
    const back = await edit(second.body.generation.id, second.body.undo);
    expect(back.status).toBe(200);
  });

  test("swap, add, cue, role, session and a cardio session save as versions", async () => {
    const id = (await latest()).id;
    const res = await edit(id, [
      { op: "swap", ref: { day: 1, slot: 1 }, exerciseName: "Box Squat" },
      { op: "add", day: 1, exercise: { exerciseName: "Copenhagen Plank", prescribedSets: [set(1)] } },
      { op: "cue", ref: { day: 1, slot: 1 }, notes: "Sit back" },
      { op: "role", ref: { day: 1, slot: 1 }, role: "primary" },
      { op: "session", day: 1, name: "Lower A", weekday: 1 },
      { op: "addSession", session: { name: "Zone 2", kind: "cardio", cardio: { modality: "Bike", durationMin: 30 }, exercises: [] } },
    ]);
    expect(res.status).toBe(200);
    const w = res.body.generation.draft.weeks[0];
    expect(w.sessions[0]).toMatchObject({ name: "Lower A", weekday: 1 });
    expect(w.sessions[0].exercises.map((e: any) => e.exerciseName)).toContain("Box Squat");
    expect(w.sessions[0].exercises.map((e: any) => e.exerciseName)).toContain("Copenhagen Plank");
    expect(w.sessions.at(-1)).toMatchObject({ kind: "cardio", name: "Zone 2" });
    const day = w.sessions.length;
    const cardio = await edit(res.body.generation.id, [{ op: "cardio", day, cardio: { modality: "Run", durationMin: 40 } }]);
    expect(cardio.status).toBe(200);
    expect(cardio.body.generation.draft.weeks[0].sessions.at(-1).cardio).toMatchObject({ modality: "Run", durationMin: 40 });
  });

  test("a forward edit reaches the later weeks", async () => {
    const g = await latest();
    const weeks = g.draft!.weeks.length;
    expect(weeks).toBeGreaterThan(1);
    const res = await edit(g.id, [{ op: "session", day: 2, name: "Upper B", week: 1, forward: true }]);
    expect(res.status).toBe(200);
    expect(res.body.generation.draft.weeks.map((w: any) => w.sessions[1].name)).toEqual(Array(weeks).fill("Upper B"));
    expect(res.body.undo[0].weeks).toHaveLength(weeks);
  });

  test("each bad edit is a 422", async () => {
    const g = await latest();
    const exercisesOf1 = g.draft!.weeks[0].sessions[0].exercises.length;
    const cases: [string, unknown[]][] = [
      ["21 sets", [{ op: "sets", ref: { day: 1, slot: 1 }, sets: Array.from({ length: 21 }, (_, i) => set(i + 1)) }]],
      ["swap with no exercise", [{ op: "swap", ref: { day: 1, slot: 1 } }]],
      ["an empty exercise session", [{ op: "addSession", session: { name: "Empty", kind: "exercises", exercises: [] } }]],
      ["cardio on an exercise session", [{ op: "cardio", day: 1, cardio: { modality: "Run" } }]],
      ["a cue over 1000 characters", [{ op: "cue", ref: { day: 1, slot: 1 }, notes: "x".repeat(1001) }]],
      ["a stale ref", [{ op: "remove", ref: { day: 1, slot: 99 } }]],
      ["no week 30", [{ op: "sets", ref: { day: 1, slot: 1 }, sets: [set(1)], week: 30 }]],
      ["an undo mixed with an edit", [{ op: "revert", weeks: [g.draft!.weeks[0]], expect: "x" }, { op: "remove", ref: { day: 1, slot: 1 } }]],
      ["a swap to an id outside the library", [{ op: "swap", ref: { day: 1, slot: 1 }, exerciseId: crypto.randomUUID() }]],
      [
        "removing the last exercise",
        Array.from({ length: exercisesOf1 }, () => ({ op: "remove", ref: { day: 1, slot: 1 } })),
      ],
    ];
    for (const [why, ops] of cases) {
      const res = await edit(g.id, ops);
      expect({ why, status: res.status }).toEqual({ why, status: 422 });
    }
  });

  test("a fill's locked week is refused", async () => {
    const g = await latest();
    const draft = { ...g.draft!, weeks: g.draft!.weeks.map((w, i) => (i === 0 ? { ...w, locked: true } : w)) };
    const [fill] = await db
      .insert(aiGenerations)
      .values({ ...g, id: undefined, createdAt: undefined, kind: "fill", draft, parentGenerationId: g.id })
      .returning();
    const sets = await edit(fill.id, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: [set(1)], week: 1 }]);
    expect(sets.status).toBe(422);
    expect(sets.body.error).toContain("week 1 is yours");
    const revert = await edit(fill.id, [{ op: "revert", weeks: [g.draft!.weeks[0]], expect: "x" }]);
    expect(revert.status).toBe(422);
    // Forward from week 2 never touches the locked week 1, and does change week 2.
    const fwd = await edit(fill.id, [{ op: "session", day: 1, name: "Week two on", week: 2, forward: true }]);
    expect(fwd.status).toBe(201);
    expect(fwd.body.generation.draft.weeks[0].sessions[0].name).toBe(draft.weeks[0].sessions[0].name);
    expect(fwd.body.generation.draft.weeks[1].sessions[0].name).toBe("Week two on");
  });
});
