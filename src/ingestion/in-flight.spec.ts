import { InFlight } from './in-flight.js';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

describe('InFlight', () => {
  it('drains at once when nothing is in flight', async () => {
    await expect(new InFlight().drain(10)).resolves.toBe(true);
  });

  it('waits for tracked work to finish', async () => {
    const inFlight = new InFlight();
    const work = deferred();
    void inFlight.track(work.promise);

    const drained = inFlight.drain(1_000);
    work.resolve();

    await expect(drained).resolves.toBe(true);
    expect(inFlight.size).toBe(0);
  });

  it('gives up after the grace period', async () => {
    const inFlight = new InFlight();
    void inFlight.track(deferred().promise);

    await expect(inFlight.drain(20)).resolves.toBe(false);
    expect(inFlight.size).toBe(1);
  });

  it('forgets work that failed', async () => {
    const inFlight = new InFlight();
    await inFlight
      .track(Promise.reject(new Error('boom')))
      .catch(() => undefined);

    expect(inFlight.size).toBe(0);
  });
});
