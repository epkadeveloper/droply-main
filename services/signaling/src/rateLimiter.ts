/** Fixed-window counter keyed by caller. Memory is reclaimed by sweep(). */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  take(key: string): boolean {
    const time = this.now();
    const entry = this.windows.get(key);
    if (!entry || entry.resetAt <= time) {
      this.windows.set(key, { count: 1, resetAt: time + this.windowMs });
      return true;
    }
    if (entry.count >= this.limit) return false;
    entry.count += 1;
    return true;
  }

  sweep(): void {
    const time = this.now();
    for (const [key, entry] of this.windows) {
      if (entry.resetAt <= time) this.windows.delete(key);
    }
  }

  get size(): number {
    return this.windows.size;
  }
}
