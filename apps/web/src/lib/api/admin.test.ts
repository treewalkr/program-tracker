import { describe, expect, mock, test } from "bun:test";

// the Eden client reads SvelteKit env modules; this test only checks what the admin client sends
const puts: unknown[] = [];
mock.module("./treaty", () => ({
  client: {
    v1: {
      admin: {
        flags: () => ({
          put: async (body: unknown) => {
            puts.push(body);
            return { data: { name: "plan_chat", enabled: true, stored: true, killed: false, updatedAt: null }, error: null };
          },
        }),
      },
    },
  },
}));
const { adminApi, flagValueOf } = await import("./admin");

const flag = { enabled: true, killed: false, updatedAt: null };

describe("feature flags against an older API (a rollback)", () => {
  test("no value: the stored on/off stands for it", () => {
    expect(flagValueOf({ ...flag, name: "plan_chat", stored: true })).toBe("both");
    expect(flagValueOf({ ...flag, name: "plan_chat", stored: false })).toBe("off");
    expect(flagValueOf({ ...flag, name: "impersonation", stored: true })).toBe("on");
    expect(flagValueOf({ ...flag, name: "plan_chat", stored: true, value: "only" })).toBe("only");
  });

  test("the save sends { value }, or { on } to an older API", async () => {
    puts.length = 0;
    await adminApi.setFlag("plan_chat", "only");
    await adminApi.setFlag("plan_chat", "both", true);
    await adminApi.setFlag("plan_chat", "off", true);
    expect(puts).toEqual([{ value: "only" }, { on: true }, { on: false }]);
  });
});
