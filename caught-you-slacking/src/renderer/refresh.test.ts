import { expect, it, vi } from 'vitest';
import { serializeRefresh } from './refresh.js';

it('combines simultaneous invalidations, then replays once if data changed during a read', async () => {
  let done!: () => void;
  const first = new Promise<void>(resolve => { done = resolve; });
  const read = vi.fn(async () => {}).mockReturnValueOnce(first);
  const refresh = serializeRefresh(read);
  const pending = [refresh(), refresh(), refresh()];
  await Promise.resolve();
  expect(read).toHaveBeenCalledTimes(1);
  const during = [refresh(), refresh(), refresh()];
  expect(read).toHaveBeenCalledTimes(1);
  done();
  await Promise.all([...pending, ...during]);
  expect(read).toHaveBeenCalledTimes(2);
  await refresh();
  expect(read).toHaveBeenCalledTimes(3);
});

it('releases a failed read so a user retry can run', async () => {
  const read = vi.fn(async () => {}).mockRejectedValueOnce(new Error('unavailable'));
  const refresh = serializeRefresh(read);
  await expect(refresh()).rejects.toThrow('unavailable');
  await refresh();
  expect(read).toHaveBeenCalledTimes(2);
});
