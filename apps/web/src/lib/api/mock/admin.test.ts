import { beforeEach, describe, expect, test } from "bun:test";
import { mockAdminApi, resetMockTrainers } from "./admin";

describe("demo trainer accounts", () => {
  beforeEach(resetMockTrainers);

  test("every row carries its platform role", async () => {
    const rows = await mockAdminApi.trainers();
    expect(rows.find((r) => r.isAdmin)?.platformRole).toBe("admin");
    expect(rows.map((r) => r.platformRole)).toEqual(expect.arrayContaining(["support", null]));
  });

  test("a role is granted and cleared; the admin account's never changes", async () => {
    const kai = (await mockAdminApi.trainers()).find((r) => r.name === "Kai Tan")!;
    expect((await mockAdminApi.setRole(kai.id, "support")).platformRole).toBe("support");
    expect((await mockAdminApi.trainers()).find((r) => r.id === kai.id)?.platformRole).toBe("support");
    expect((await mockAdminApi.setRole(kai.id, null)).platformRole).toBeNull();
    const you = (await mockAdminApi.trainers()).find((r) => r.isAdmin)!;
    expect(mockAdminApi.setRole(you.id, "support")).rejects.toThrow("role can't be changed");
  });

  test("add, turn access off and on, and remove an unused invite", async () => {
    const added = await mockAdminApi.addTrainer({ name: "Ann", email: "Ann@demo.test" });
    expect(added).toMatchObject({ access: "invited", email: "ann@demo.test", platformRole: null });
    expect((await mockAdminApi.updateTrainer(added.id, { disabled: true })).access).toBe("disabled");
    expect((await mockAdminApi.updateTrainer(added.id, { disabled: false })).access).toBe("invited");
    await mockAdminApi.removeTrainer(added.id);
    expect((await mockAdminApi.trainers()).some((r) => r.id === added.id)).toBe(false);
  });
});
