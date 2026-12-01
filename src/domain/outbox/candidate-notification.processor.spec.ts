import { CandidateNotificationProcessor } from './candidate-notification.processor';

const makeJob = (outboxId = 'evt-1') =>
  ({
    data: {
      outboxId,
      eventType: 'application.step_changed',
      payload: {
        applicationId: 'app-1',
        previousStatus: 'pending',
        status: 'interview',
        candidateEmail: 'ana@example.com',
        candidateName: 'Ana',
        vacancyTitle: 'Backend Engineer',
      },
      traceparent: null,
    },
  }) as never;

// Mimics the unique processed_events key and the rollback of its row when the transaction fails.
function fakeStore() {
  const committed = new Set<string>();
  const sequelize = {
    transaction: jest.fn(async (work: (tx: unknown) => Promise<unknown>) => {
      const pending = new Set<string>();
      const tx = { pending };
      try {
        const result = await work(tx);
        pending.forEach((id) => committed.add(id));
        return result;
      } catch (error) {
        pending.clear();
        throw error;
      }
    }),
  };
  const processedEvents = {
    findOrCreate: jest.fn(
      async ({ where, transaction }: { where: { outboxId: string }; transaction: any }) => {
        const exists = committed.has(where.outboxId) || transaction.pending.has(where.outboxId);
        if (!exists) transaction.pending.add(where.outboxId);
        return [{}, !exists];
      },
    ),
  };
  return { sequelize, processedEvents };
}

describe('CandidateNotificationProcessor', () => {
  let mailer: { sendMail: jest.Mock };
  let processor: CandidateNotificationProcessor;

  beforeEach(() => {
    const { sequelize, processedEvents } = fakeStore();
    mailer = { sendMail: jest.fn().mockResolvedValue(undefined) };
    processor = new CandidateNotificationProcessor(
      mailer as never,
      processedEvents as never,
      sequelize as never,
      { get: jest.fn().mockReturnValue('noreply@seleto.test') } as never,
    );
  });

  it('emails the candidate about the step change', async () => {
    await processor.process(makeJob());

    expect(mailer.sendMail).toHaveBeenCalledTimes(1);
    expect(mailer.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'ana@example.com',
        from: 'noreply@seleto.test',
        subject: expect.stringContaining('Backend Engineer'),
        html: expect.stringContaining('Hi Ana'),
        text: expect.stringContaining('"interview"'),
      }),
    );
  });

  it('tags the email with the outbox id and the sender, leaving the content unchanged', async () => {
    await processor.process(makeJob('evt-9'));

    expect(mailer.sendMail).toHaveBeenCalledWith({
      from: 'noreply@seleto.test',
      to: 'ana@example.com',
      subject: 'Your application for Backend Engineer was updated',
      text: 'Hi Ana, your application for Backend Engineer moved from "pending" to "interview".',
      html: '<p>Hi Ana, your application for Backend Engineer moved from &#34;pending&#34; to &#34;interview&#34;.</p>',
      headers: { 'X-Seleto-Outbox-Id': 'evt-9', 'X-Seleto-Sender': 'nest' },
    });
  });

  it('sends exactly one email when the same event is delivered twice', async () => {
    await processor.process(makeJob('evt-1'));
    await processor.process(makeJob('evt-1'));

    expect(mailer.sendMail).toHaveBeenCalledTimes(1);
  });

  it('sends exactly one email when a failed delivery is retried and then duplicated', async () => {
    const delivered: unknown[] = [];
    mailer.sendMail
      .mockRejectedValueOnce(new Error('smtp down'))
      .mockImplementation(async (message) => {
        delivered.push(message);
      });

    await expect(processor.process(makeJob('evt-2'))).rejects.toThrow('smtp down');
    await processor.process(makeJob('evt-2'));
    await processor.process(makeJob('evt-2'));

    expect(delivered).toHaveLength(1);
  });

  it('sends one email per distinct event', async () => {
    await processor.process(makeJob('evt-3'));
    await processor.process(makeJob('evt-4'));

    expect(mailer.sendMail).toHaveBeenCalledTimes(2);
  });
});
