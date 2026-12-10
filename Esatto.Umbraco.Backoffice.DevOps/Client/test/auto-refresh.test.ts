import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoRefresh, REFRESH_INTERVAL_MS } from '../src/auto-refresh';

const INTERVAL = 1000;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('REFRESH_INTERVAL_MS', () => {
  it('is often enough to feel live and rare enough to be cheap (5 to 60 seconds)', () => {
    expect(REFRESH_INTERVAL_MS).toBeGreaterThanOrEqual(5_000);
    expect(REFRESH_INTERVAL_MS).toBeLessThanOrEqual(60_000);
  });
});

describe('AutoRefresh', () => {
  it('does nothing until it is started', async () => {
    const refresh = vi.fn();
    new AutoRefresh(refresh, () => true, INTERVAL);
    await vi.advanceTimersByTimeAsync(INTERVAL * 5);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshes once per interval, not at once on start', async () => {
    const refresh = vi.fn();
    new AutoRefresh(refresh, () => true, INTERVAL).start();
    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(refresh).toHaveBeenCalledTimes(4);
  });

  it('stops for good when stopped, also the tick that was already scheduled', async () => {
    const refresh = vi.fn();
    const auto = new AutoRefresh(refresh, () => true, INTERVAL);
    auto.start();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    auto.stop();
    await vi.advanceTimersByTimeAsync(INTERVAL * 5);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not run twice as fast when started twice', async () => {
    const refresh = vi.fn();
    const auto = new AutoRefresh(refresh, () => true, INTERVAL);
    auto.start();
    auto.start();
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('skips a tick while it may not refresh, and carries on when it may again', async () => {
    const refresh = vi.fn();
    let allowed = false;
    new AutoRefresh(refresh, () => allowed, INTERVAL).start();
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(refresh).not.toHaveBeenCalled();
    allowed = true;
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('waits for a slow refresh to finish before it counts the next interval (no pile-up)', async () => {
    let finish: () => void = () => {};
    const refresh = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    new AutoRefresh(refresh, () => true, INTERVAL).start();
    await vi.advanceTimersByTimeAsync(INTERVAL * 10);
    expect(refresh).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('keeps going after a refresh that fails', async () => {
    const refresh = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    new AutoRefresh(refresh, () => true, INTERVAL).start();
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('does not start a new round when it was stopped while a refresh was running', async () => {
    let finish: () => void = () => {};
    const refresh = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const auto = new AutoRefresh(refresh, () => true, INTERVAL);
    auto.start();
    await vi.advanceTimersByTimeAsync(INTERVAL);
    auto.stop();
    finish();
    await vi.advanceTimersByTimeAsync(INTERVAL * 5);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
