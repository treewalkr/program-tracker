/**
 * The stale-tab guard (teams): every Eden call says which account this tab works in
 * (`x-pt-workspace`); the API answers 409 `workspace changed` when the session has moved
 * to another one (a switch in another tab), and the tab reloads instead of writing into
 * the wrong account. No id yet (signed out, the demo, an older API) = no header.
 */

export const WORKSPACE_HEADER = "x-pt-workspace";

let current: string | null = null;

/** The account this tab works in, from `/auth/me` (the layout sets it on every load). */
export function setWorkspaceId(id: string | null | undefined): void {
  current = id ?? null;
}

export const workspaceId = (): string | null => current;

/** Whether a response is the API's stale-tab refusal. */
export async function isWorkspaceChanged(res: Response): Promise<boolean> {
  if (res.status !== 409) return false;
  try {
    const body = (await res.clone().json()) as { error?: unknown };
    return body?.error === "workspace changed";
  } catch {
    return false;
  }
}

/**
 * Wrap a fetch: add the header, and reload the page when the API says the session moved
 * (`onChanged`, a full reload in the browser). The response still reaches the caller.
 */
export function workspaceFetch(base: typeof fetch, onChanged: () => void = () => location.reload()): typeof fetch {
  const wrapped = async (input: RequestInfo | URL, init?: RequestInit) => {
    const id = current;
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (id) headers.set(WORKSPACE_HEADER, id);
    const res = await base(input, { ...init, headers });
    if (id && (await isWorkspaceChanged(res))) onChanged();
    return res;
  };
  return wrapped as typeof fetch;
}
