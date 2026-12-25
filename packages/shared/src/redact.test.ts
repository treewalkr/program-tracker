import { describe, expect, test } from "bun:test";
import { REDACTED, maskAccessLinks, maskAccessLinksIn, redactJson, redactText } from "./redact";

describe("redactText", () => {
  const cases: [string, string, string][] = [
    ["email", "mail kai.t+pt@example.co.th please", "mail [email] please"],
    ["thai mobile, dashes", "โทร 081-234-5678 ได้เลย", "โทร [phone] ได้เลย"],
    ["thai mobile, bare", "call 0812345678", "call [phone]"],
    ["landline", "office 02-123-4567", "office [phone]"],
    ["international", "+66 81 234 5678", "[phone]"],
    ["bearer", "Authorization: Bearer abc.def-123", "Authorization: Bearer [redacted]"],
    [
      "jwt",
      "t=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
      "t=[token]",
    ],
    ["long hex", "session 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08", "session [token]"],
    ["thai untouched", "เซ็ตวอร์มอัพไม่ชัดเจน", "เซ็ตวอร์มอัพไม่ชัดเจน"],
    ["client name stays", "Somchai's program, week 3", "Somchai's program, week 3"],
    ["uuid stays", "id 01234567-0123-4abc-8def-0123456789ab", "id 01234567-0123-4abc-8def-0123456789ab"],
    ["date stays", "2026-11-17 at 18:00", "2026-11-17 at 18:00"],
    ["weights stay", "100 110 120 kg x 5", "100 110 120 kg x 5"],
    ["version stays", "0.1.33+be8f5a6", "0.1.33+be8f5a6"],
  ];
  for (const [name, input, want] of cases) test(name, () => expect(redactText(input)).toBe(want));
});

describe("maskAccessLinks", () => {
  const T = "UixGzZJ-dQ3qKi7ybRVaYht1YR4kwpjm_8lCL00MZQs";
  const cases: [string, string, string][] = [
    ["the whole link", `https://pt.example.com/me/link/${T}`, "https://pt.example.com/me/link/[token]"],
    ["in a sentence", `Open https://pt.example.com/me/link/${T}. Thanks`, "Open https://pt.example.com/me/link/[token]. Thanks"],
    ["in Thai, no space after", `เปิด https://pt.example.com/me/link/${T}ได้เลย`, "เปิด https://pt.example.com/me/link/[token]ได้เลย"],
    ["in HTML", `<code class="link">https://x.co/me/link/${T}</code>`, `<code class="link">https://x.co/me/link/[token]</code>`],
    ["the page's address, a language and a query", `/th/me/link/${T}?from=line`, "/th/me/link/[token]?from=line"],
    ["the API's address", `POST /v1/portal/link/${T} 404`, "POST /v1/portal/link/[token] 404"],
    ["escaped inside another address", `/me/login?returnTo=%2Fme%2Flink%2F${T}&x=1`, "/me/login?returnTo=%2Fme%2Flink%2F[token]&x=1"],
    ["cut short", "https://x.co/me/link/UixGzZJ-dQ… [truncated]", "https://x.co/me/link/[token]… [truncated]"],
    ["already masked", "/me/link/[token]", "/me/link/[token]"],
    ["other addresses and contact details stay", "/clients/c1/link/x a@b.co", "/clients/c1/link/x a@b.co"],
  ];
  for (const [name, input, want] of cases) {
    test(name, () => {
      expect(maskAccessLinks(input)).toBe(want);
      expect(maskAccessLinks(want)).toBe(want);
    });
  }

  test("redactText masks it as well", () => {
    expect(redactText(`a@b.co /me/link/${T}`)).toBe("[email] /me/link/[token]");
  });

  test("every string of a value, nested; the rest and the input stay", () => {
    const input = { text: `/me/link/${T}`, list: [`/me/link/${T}`, 3], email: "a@b.co", none: null };
    expect(maskAccessLinksIn(input)).toEqual({ text: "/me/link/[token]", list: ["/me/link/[token]", 3], email: "a@b.co", none: null });
    expect(input.text).toContain(T);
  });
});

describe("redactJson", () => {
  test("masks secret-named keys and strings, nested, without touching the input", () => {
    const input = {
      client: { name: "สมชาย", email: "s@x.com", phoneNumber: "0812345678", weeks: [1, 2] },
      session: { accessToken: "abc", cookie: null },
      notes: ["reach me at a@b.io", { password: "hunter2" }],
      ok: true,
      n: 3,
    };
    const copy = structuredClone(input);
    expect(redactJson(input)).toEqual({
      client: { name: "สมชาย", email: REDACTED, phoneNumber: REDACTED, weeks: [1, 2] },
      session: { accessToken: REDACTED, cookie: null },
      notes: ["reach me at [email]", { password: REDACTED }],
      ok: true,
      n: 3,
    });
    expect(input).toEqual(copy);
  });

  test("scalars and null pass through", () => {
    expect(redactJson(null)).toBeNull();
    expect(redactJson(5)).toBe(5);
    expect(redactJson("x@y.com")).toBe("[email]");
  });
});
