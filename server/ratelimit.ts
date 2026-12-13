/** Sliding window counter keyed by string (IP, username). In memory, which is fine for a single instance. */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private max: number,
    private windowMs: number,
    private now: () => number = Date.now,
  ) {}

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }

  /** True when the key already used up its budget. */
  blocked(key: string): boolean {
    return this.recent(key).length >= this.max;
  }

  hit(key: string) {
    const list = this.recent(key);
    list.push(this.now());
    this.hits.set(key, list);
  }

  reset(key: string) {
    this.hits.delete(key);
  }

  /** Drops stale keys so the map cannot grow forever. */
  sweep() {
    for (const k of [...this.hits.keys()]) this.recent(k);
  }
}
