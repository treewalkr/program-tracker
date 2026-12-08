import { PortalPermissions, portalPermissionsOf, type PortalPermissionSet } from "@pt/shared";

/**
 * The demo's per-client portal permissions, shared by the trainer mock (the
 * switches on the portal card) and the portal mock (what the member sees). Kept
 * for the tab like the API keeps them per client, so a switch flipped on the
 * client page still holds when the portal opens in a fresh load. Absent = never
 * set (everything on), as a null column is on the API.
 */

const KEY = "pt.mock.portalPermissions";
let memory: Record<string, PortalPermissionSet> = {};

function stored(): Record<string, PortalPermissionSet> {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) memory = JSON.parse(raw) as Record<string, PortalPermissionSet>;
  } catch {
    // no storage (tests, private mode): the in-memory copy holds until reload
  }
  return memory;
}

/** What a client's trainer has set, or null when never set. */
export function mockStoredPermissions(clientId: string): PortalPermissionSet | null {
  return stored()[clientId] ?? null;
}

/** The effective permissions, every key present. */
export const mockPortalPermissions = (clientId: string): PortalPermissionSet => portalPermissionsOf(mockStoredPermissions(clientId));

/** Like `PATCH /v1/clients/:id/portal/permissions`: validate, merge over what's stored, keep the full set. */
export function setMockPortalPermissions(clientId: string, patch: unknown): PortalPermissionSet {
  const parsed = PortalPermissions.safeParse(patch);
  if (!parsed.success) throw Object.assign(new Error("invalid portal permissions"), { status: 422 });
  const next = { ...mockPortalPermissions(clientId), ...parsed.data };
  memory = { ...stored(), [clientId]: next };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // no storage: lasts until reload
  }
  return next;
}

/** Tests: forget every client's permissions. */
export function resetMockPortalPermissions(): void {
  memory = {};
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing stored
  }
}
