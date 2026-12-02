import { PUBLIC_API_MODE } from "$env/static/public";
import { feedbackApi } from "./client";

/**
 * Unread feedback count for the sidebar badge. Refreshed on navigation; the
 * feedback page marks items seen once they stay in view (`seen.ts`) and drops the count
 * at once so the badge never lags behind what the trainer just read. In mock mode there is no API
 * behind the app to count from, so the badge stays off rather than log a failed request per page.
 */
class FeedbackUnread {
  count = $state(0);

  async refresh() {
    if (PUBLIC_API_MODE !== "live") return;
    try {
      this.count = await feedbackApi.unread();
    } catch {
      // Signed out or API down: keep the last count; the badge is a hint, not data.
    }
  }

  async markSeen(id: string) {
    this.count = Math.max(0, this.count - 1);
    try {
      await feedbackApi.seen(id);
    } finally {
      await this.refresh();
    }
  }
}

export const feedbackUnread = new FeedbackUnread();
