import { Op } from 'sequelize';
import { OutboxRelay } from './outbox.relay';

describe('OutboxRelay.relayBatch', () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const makeRow = (id: string, traceparent: string | null = null, attempts = 0) => ({
    attempts,
    id,
    eventType: 'application.step_changed',
    payload: { applicationId: `app-${id}` },
    traceparent,
    update: jest.fn().mockResolvedValue(undefined),
  });
  let model: { findAll: jest.Mock };
  let sequelize: { transaction: jest.Mock };
  let publisher: { publish: jest.Mock };
  let relay: OutboxRelay;

  beforeEach(() => {
    publisher = { publish: jest.fn().mockResolvedValue(undefined) };
    model = { findAll: jest.fn() };
    sequelize = { transaction: jest.fn((work) => work(transaction)) };
    relay = new OutboxRelay(
      model as never,
      sequelize as never,
      { get: jest.fn() } as never,
      publisher as never,
    );
  });

  it('locks unpublished rows with SKIP LOCKED, sends them to SQS and marks them published', async () => {
    const rows = [makeRow('1', '00-aaa-bbb-01'), makeRow('2')];
    model.findAll.mockResolvedValue(rows);

    await expect(relay.relayBatch()).resolves.toBe(2);

    expect(model.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          publishedAt: null,
          [Op.or]: [{ nextAttemptAt: null }, { nextAttemptAt: { [Op.lte]: expect.any(Date) } }],
        },
        lock: 'UPDATE',
        skipLocked: true,
        transaction,
        limit: expect.any(Number),
      }),
    );
    expect(publisher.publish).toHaveBeenCalledTimes(2);
    expect(publisher.publish).toHaveBeenCalledWith({
      outboxId: '1',
      eventType: 'application.step_changed',
      payload: { applicationId: 'app-1' },
      traceparent: '00-aaa-bbb-01',
    });
    for (const row of rows) {
      expect(row.update).toHaveBeenCalledWith({ publishedAt: expect.any(Date) }, { transaction });
    }
  });

  it('publishes the rows behind a failing one and records the failure on it', async () => {
    const poison = makeRow('1');
    const healthy = makeRow('2');
    model.findAll.mockResolvedValue([poison, healthy]);
    publisher.publish.mockImplementation(async ({ outboxId }: { outboxId: string }) => {
      if (outboxId === '1') throw new Error('message too large');
    });

    await expect(relay.relayBatch()).resolves.toBe(1);

    expect(healthy.update).toHaveBeenCalledWith(
      { publishedAt: expect.any(Date) },
      { transaction },
    );
    expect(poison.update).toHaveBeenCalledWith(
      { attempts: 1, lastError: 'message too large', nextAttemptAt: expect.any(Date) },
      { transaction },
    );
  });

  it.each([
    [0, 2_000],
    [3, 16_000],
    [40, 60_000],
  ])('backs off after %i earlier attempts, never giving up', async (attempts, delayMs) => {
    jest.useFakeTimers({ now: new Date('2030-01-01T00:00:00Z') });
    const row = makeRow('1', null, attempts);
    model.findAll.mockResolvedValue([row]);
    publisher.publish.mockRejectedValue(new Error('sqs down'));

    await relay.relayBatch();

    expect(row.update).toHaveBeenCalledWith(
      {
        attempts: attempts + 1,
        lastError: 'sqs down',
        nextAttemptAt: new Date(Date.now() + delayMs),
      },
      { transaction },
    );
    jest.useRealTimers();
  });

  it('marks a row published only after SQS accepted it', async () => {
    const row = makeRow('1');
    model.findAll.mockResolvedValue([row]);
    const order: string[] = [];
    publisher.publish.mockImplementation(async () => void order.push('sqs'));
    row.update.mockImplementation(async () => void order.push('mark'));

    await relay.relayBatch();

    expect(order).toEqual(['sqs', 'mark']);
  });

  it('does nothing when there is nothing to publish', async () => {
    model.findAll.mockResolvedValue([]);

    await expect(relay.relayBatch()).resolves.toBe(0);
    expect(publisher.publish).not.toHaveBeenCalled();
  });
});
