/**
 * Model prices for eval:block's spend cap (and, later, P5's cost report).
 * US$ per million tokens: input (cache miss), cached input (cache hit), output
 * (thinking included).
 *
 * TODO(owner, slice 1b): replace the DeepSeek numbers with today's list prices
 * from DeepSeek's pricing page before the first paid run. These are
 * deliberately HIGH placeholders (above the past list prices) so the cap errs
 * on the safe side until then.
 */
export interface ModelPrice {
  inputPerM: number;
  cachedInputPerM: number;
  outputPerM: number;
}

export const MODEL_PRICES: Record<string, ModelPrice> = {
  "mock-draft-v1": { inputPerM: 0, cachedInputPerM: 0, outputPerM: 0 },
  // TODO(owner): placeholders, see above.
  "deepseek-flash": { inputPerM: 0.5, cachedInputPerM: 0.1, outputPerM: 2 },
  "deepseek-v4-pro": { inputPerM: 1, cachedInputPerM: 0.2, outputPerM: 4 },
};

/** A model's price; throws for one not in the table, so the spend cap can never be skipped by accident. */
export function priceOf(model: string): ModelPrice {
  const p = MODEL_PRICES[model];
  if (!p) throw new Error(`no price for model "${model}" in apps/api/src/lib/eval-price.ts — add one before a paid run`);
  return p;
}

export interface TokenUsage {
  tokensIn: number | null;
  tokensOut: number | null;
  tokensCached: number | null;
}

/** Cost of one provider call. Missing usage counts as nothing (a call that never reached the model). */
export function callCostUsd(price: ModelPrice, u: TokenUsage): number {
  const input = u.tokensIn ?? 0;
  const cached = Math.min(u.tokensCached ?? 0, input);
  return ((input - cached) * price.inputPerM + cached * price.cachedInputPerM + (u.tokensOut ?? 0) * price.outputPerM) / 1e6;
}

/** Rough tokens of a prompt: 3 characters a token errs high for English and long ids. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 3);

/** The most one call can cost: the whole prompt uncached, and every output token up to the ceiling. */
export const worstCallUsd = (price: ModelPrice, inputTokens: number, maxOutputTokens: number) =>
  (inputTokens * price.inputPerM + maxOutputTokens * price.outputPerM) / 1e6;

/**
 * The spend cap: a new call starts only when the spend counted so far plus
 * the worst case of every call in flight (this one included) stays within
 * the cap. Counted spend is settled from real usage as calls finish. A call
 * that doesn't fit waits for one in flight to finish and checks again; it is
 * refused only when it can never fit (nothing in flight, or the counted spend
 * alone already leaves too little room).
 */
export class SpendCap {
  private spent = 0;
  private reserved = 0;
  private waiters: (() => void)[] = [];
  constructor(readonly capUsd: number) {}

  /** Reserve `worstUsd` now if it fits; false = it doesn't fit right now. */
  tryStart(worstUsd: number): boolean {
    if (this.spent + this.reserved + worstUsd > this.capUsd) return false;
    this.reserved += worstUsd;
    return true;
  }

  /** Reserve `worstUsd`, waiting for calls in flight to finish if needed; false = it can never fit. */
  async acquire(worstUsd: number): Promise<boolean> {
    for (;;) {
      if (this.tryStart(worstUsd)) return true;
      // Spend only grows, so with nothing left to finish (or no room even then) waiting won't help.
      if (this.reserved === 0 || this.spent + worstUsd > this.capUsd) return false;
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
  }

  /** The call finished: release its reservation, count what it really cost, wake the waiting calls. */
  finish(worstUsd: number, actualUsd: number): void {
    this.reserved = Math.max(0, this.reserved - worstUsd);
    this.spent += actualUsd;
    for (const wake of this.waiters.splice(0)) wake();
  }

  get spentUsd() {
    return this.spent;
  }
  get inFlightWorstUsd() {
    return this.reserved;
  }
}
