import { RETRY_DELAY_MS, retryLater } from './retry-later.js';

/** amqplib is not a direct dependency, so its types are taken from the handler itself. */
type Channel = Parameters<typeof retryLater>[0];
type Message = Parameters<typeof retryLater>[1];

describe('retryLater', () => {
  const message = {} as Message;
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('rejects with requeue (counted by the queue), and only after the pause', async () => {
    const channel = { reject: vi.fn(), nack: vi.fn() };
    const done = retryLater(channel as unknown as Channel, message, new Error('down'));
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS - 1);
    expect(channel.reject).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(channel.reject).toHaveBeenCalledWith(message, true);
    expect(channel.nack).not.toHaveBeenCalled();
  });

  it('a channel that closed during the pause is not an error', async () => {
    const channel = { reject: vi.fn(() => { throw new Error('Channel closed'); }) };
    const done = retryLater(channel as unknown as Channel, message, new Error('down'));
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    await expect(done).resolves.toBeUndefined();
  });
});
