import type { MessageKey } from "./messages";

/**
 * What the server refused about a save (a 422's own words, from routes/portal.ts), as the member's
 * line. `changed` = the coach changed the session or program under this form: reloading shows it, and
 * the entries stay in the draft. Anything the server may refuse later reads the same way: the form is
 * behind it.
 */
export function saveRefusal(message: string): { key: MessageKey; changed: boolean } {
  if (/invalid log/.test(message)) return { key: "log.invalid", changed: false };
  if (/date on your phone/.test(message)) return { key: "log.phoneDate", changed: false };
  if (/date is (in|before)/.test(message)) return { key: "log.dateRange", changed: false };
  if (/sessions can be logged/.test(message)) return { key: "log.notThisWeek", changed: false };
  return { key: "log.sessionChanged", changed: true };
}
