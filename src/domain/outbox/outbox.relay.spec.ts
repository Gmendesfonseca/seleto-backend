import { OutboxRelay } from './outbox.relay';

describe('OutboxRelay.relayBatch', () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const makeRow = (id: string, traceparent: string | null = null) => ({
    id,
    eventType: 'application.step_changed',
    payload: { applicationId: `app-${id}` },
    traceparent,
    update: jest.fn().mockResolvedValue(undefined),
  });
  let model: { findAll: jest.Mock };
  let queue: { add: jest.Mock };
  let sequelize: { transaction: jest.Mock };
  let publisher: { publish: jest.Mock };
  let owner: string | undefined;
  let relay: OutboxRelay;

  beforeEach(() => {
    owner = undefined;
    publisher = { publish: jest.fn().mockResolvedValue(undefined) };
    model = { findAll: jest.fn() };
    queue = { add: jest.fn().mockResolvedValue(undefined) };
    sequelize = { transaction: jest.fn((work) => work(transaction)) };
    relay = new OutboxRelay(
      model as never,
      queue as never,
      sequelize as never,
      {
        get: jest.fn((key: string) => (key === 'NOTIFICATIONS_OWNER' ? owner : undefined)),
      } as never,
      publisher as never,
    );
  });

  it('locks unpublished rows with SKIP LOCKED, enqueues them and marks them published', async () => {
    const rows = [makeRow('1', '00-aaa-bbb-01'), makeRow('2')];
    model.findAll.mockResolvedValue(rows);

    await expect(relay.relayBatch()).resolves.toBe(2);

    expect(model.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { publishedAt: null },
        lock: 'UPDATE',
        skipLocked: true,
        transaction,
        limit: expect.any(Number),
      }),
    );
    expect(queue.add).toHaveBeenCalledWith(
      'application.step_changed',
      {
        outboxId: '1',
        eventType: 'application.step_changed',
        payload: { applicationId: 'app-1' },
        traceparent: '00-aaa-bbb-01',
      },
      { jobId: '1' },
    );
    expect(queue.add).toHaveBeenCalledTimes(2);
    for (const row of rows) {
      expect(row.update).toHaveBeenCalledWith({ publishedAt: expect.any(Date) }, { transaction });
    }
  });

  it('leaves the row unpublished when enqueueing fails', async () => {
    const row = makeRow('1');
    model.findAll.mockResolvedValue([row]);
    queue.add.mockRejectedValue(new Error('redis down'));

    await expect(relay.relayBatch()).rejects.toThrow('redis down');
    expect(row.update).not.toHaveBeenCalled();
  });

  it('does nothing when there is nothing to publish', async () => {
    model.findAll.mockResolvedValue([]);

    await expect(relay.relayBatch()).resolves.toBe(0);
    expect(queue.add).not.toHaveBeenCalled();
  });

  describe('NOTIFICATIONS_OWNER routing', () => {
    const expectedData = {
      outboxId: '1',
      eventType: 'application.step_changed',
      payload: { applicationId: 'app-1' },
      traceparent: '00-aaa-bbb-01',
    };

    it('nest: enqueues to BullMQ only', async () => {
      owner = 'nest';
      const row = makeRow('1', '00-aaa-bbb-01');
      model.findAll.mockResolvedValue([row]);

      await relay.relayBatch();

      expect(queue.add).toHaveBeenCalledWith('application.step_changed', expectedData, {
        jobId: '1',
      });
      expect(publisher.publish).not.toHaveBeenCalled();
      expect(row.update).toHaveBeenCalledTimes(1);
    });

    it('both: enqueues to BullMQ and sends the same payload to SQS', async () => {
      owner = 'both';
      const row = makeRow('1', '00-aaa-bbb-01');
      model.findAll.mockResolvedValue([row]);

      await relay.relayBatch();

      expect(queue.add).toHaveBeenCalledWith('application.step_changed', expectedData, {
        jobId: '1',
      });
      expect(publisher.publish).toHaveBeenCalledTimes(1);
      expect(publisher.publish).toHaveBeenCalledWith(expectedData);
      expect(row.update).toHaveBeenCalledTimes(1);
    });

    it('elixir: sends to SQS only', async () => {
      owner = 'elixir';
      const row = makeRow('1', '00-aaa-bbb-01');
      model.findAll.mockResolvedValue([row]);

      await relay.relayBatch();

      expect(queue.add).not.toHaveBeenCalled();
      expect(publisher.publish).toHaveBeenCalledWith(expectedData);
      expect(row.update).toHaveBeenCalledTimes(1);
    });

    it.each(['both', 'elixir'])('%s: leaves the row unpublished when SQS throws', async (mode) => {
      owner = mode;
      const row = makeRow('1');
      model.findAll.mockResolvedValue([row]);
      publisher.publish.mockRejectedValue(new Error('sqs down'));

      await expect(relay.relayBatch()).rejects.toThrow('sqs down');
      expect(row.update).not.toHaveBeenCalled();
    });

    it('both: leaves the row unpublished when BullMQ throws, without sending to SQS', async () => {
      owner = 'both';
      const row = makeRow('1');
      model.findAll.mockResolvedValue([row]);
      queue.add.mockRejectedValue(new Error('redis down'));

      await expect(relay.relayBatch()).rejects.toThrow('redis down');
      expect(publisher.publish).not.toHaveBeenCalled();
      expect(row.update).not.toHaveBeenCalled();
    });
  });
});
