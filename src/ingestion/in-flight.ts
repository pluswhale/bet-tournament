import { setTimeout as sleep } from 'node:timers/promises';

/** Tracks messages being handled, so shutdown can wait for them. */
export class InFlight {
  private readonly pending = new Set<Promise<unknown>>();

  get size(): number {
    return this.pending.size;
  }

  track<T>(work: Promise<T>): Promise<T> {
    this.pending.add(work);
    void work.finally(() => this.pending.delete(work)).catch(() => undefined);
    return work;
  }

  /** Resolves true when everything finished, false when the grace period ran out first. */
  async drain(graceMs: number): Promise<boolean> {
    if (this.pending.size === 0) {
      return true;
    }
    const finished = Promise.allSettled(this.pending).then(() => true);
    const timedOut = sleep(graceMs, false, { ref: false });
    return Promise.race([finished, timedOut]);
  }
}
