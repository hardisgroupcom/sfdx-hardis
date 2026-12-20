import timers from 'node:timers/promises';
import { syncBuiltinESMExports } from 'node:module';

// Resolve backoffs just before the requested duration to simulate timer rounding.
export async function withClock(run: (clock: { now: number; delays: number[] }) => Promise<void>) {
  const clock = { now: 0, delays: [] as number[] };
  const now = Object.getOwnPropertyDescriptor(performance, 'now');
  const delay = timers.setTimeout;
  try {
    Object.defineProperty(performance, 'now', { configurable: true, value: () => clock.now });
    timers.setTimeout = ((ms: number, value: unknown, options: any) => {
      if (options?.signal) return delay(ms, value, options);
      clock.delays.push(ms);
      clock.now += Math.max(0, ms - 0.5);
      return Promise.resolve(value);
    }) as typeof delay;
    syncBuiltinESMExports();
    await run(clock);
  } finally {
    timers.setTimeout = delay;
    syncBuiltinESMExports();
    if (now) Object.defineProperty(performance, 'now', now);
    else Reflect.deleteProperty(performance, 'now');
  }
}
