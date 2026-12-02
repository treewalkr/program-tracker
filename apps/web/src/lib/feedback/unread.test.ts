import { describe, expect, mock, test } from "bun:test";

const calls: string[] = [];
mock.module("$env/static/public", () => ({ PUBLIC_API_MODE: "mock", PUBLIC_API_URL: "" }));
mock.module("./client", () => ({
  feedbackApi: {
    unread: async () => (calls.push("unread"), 5),
    seen: async () => calls.push("seen"),
  },
}));

const { feedbackUnread } = await import("./unread.svelte");

describe("the unread feedback badge in mock mode", () => {
  test("asks no API (there is none in the demo), so no failed request shows", async () => {
    await feedbackUnread.refresh();
    expect(calls).toEqual([]);
    expect(feedbackUnread.count).toBe(0);
  });
});
