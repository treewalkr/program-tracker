import { describe, expect, mock, test } from "bun:test";
import { unpinnedContext } from "@pt/shared";

/** Every request body the client was given to send. */
const sent: unknown[] = [];
/** Any Eden path: `client.v1.feedback({ id }).comments.post(body)`; a verb records its body and answers one ticket. */
const eden = (): unknown =>
  new Proxy(() => {}, {
    get: (_t, key) =>
      ["post", "put", "patch"].includes(String(key))
        ? async (body: unknown) => {
            sent.push(body);
            return { data: { id: "f1", thread: [], editedAt: null, aiMeta: null }, error: null };
          }
        : eden(),
    apply: () => eden(),
  });
mock.module("$app/environment", () => ({ browser: false }));
mock.module("$env/static/public", () => ({ PUBLIC_API_MODE: "mock", PUBLIC_API_URL: "" }));
mock.module("$lib/api/treaty", () => ({ client: eden() }));
// under its own name: other tests stub "./client" for the whole run
const real = "./client.ts?real";
const { feedbackApi } = (await import(real)) as typeof import("./client");

describe("feedbackApi", () => {
  test("a portal access link the reporter typed never leaves the browser whole", async () => {
    const secret = "UixGzZJ-dQ3qKi7ybRVaYht1YR4kwpjm_8lCL00MZQs";
    const link = `https://pt.example.com/me/link/${secret}`;
    const context = unpinnedContext(`/me/link/${secret}`, { viewport: { width: 1, height: 1, dpr: 1 }, userAgent: "t", appVersion: "t" });
    const png = new File(["x"], "shot.png", { type: "image/png" });
    await feedbackApi.submit({ comment: `Look: ${link}`, kind: "bug", context });
    await feedbackApi.submit({ comment: `Look: ${link}`, kind: "bug", context, uploads: [png] });
    await feedbackApi.editContent("f1", { comment: link, report: { expected: link }, version: "v", layout: [], images: [] });
    await feedbackApi.reply("f1", `Try ${link}`);
    await feedbackApi.rateAnswer("f1", "c1", { score: -1, comment: link });
    await feedbackApi.rateFix("f1", "c1", { score: -1, comment: link });

    expect(sent).toHaveLength(6);
    for (const body of sent) {
      expect(JSON.stringify(body)).not.toContain(secret);
      expect(JSON.stringify(body)).toContain("/me/link/[token]");
    }
    expect(sent[3]).toEqual({ body: "Try https://pt.example.com/me/link/[token]" });
  });
});
