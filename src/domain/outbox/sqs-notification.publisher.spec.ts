import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { SqsNotificationPublisher } from './sqs-notification.publisher';
import { NotificationJobData } from './outbox.constants';

describe('SqsNotificationPublisher', () => {
  const data: NotificationJobData = {
    outboxId: 'evt-1',
    eventType: 'application.step_changed',
    payload: {
      applicationId: 'app-1',
      vacancyId: 'vac-1',
      previousStatus: 'applied',
      status: 'interview',
      candidateEmail: 'ana@example.com',
      candidateName: 'Ana',
      vacancyTitle: 'Backend Engineer',
    },
    traceparent: null,
  };

  it('sends the job data as the JSON message body to the configured queue', async () => {
    const client = { send: jest.fn().mockResolvedValue({}) };
    const config = { getOrThrow: jest.fn().mockReturnValue('http://sqs.test/queue') };
    const publisher = new SqsNotificationPublisher(client as never, config as never);

    await publisher.publish(data);

    const command = client.send.mock.calls[0][0] as SendMessageCommand;
    expect(command).toBeInstanceOf(SendMessageCommand);
    expect(command.input.QueueUrl).toBe('http://sqs.test/queue');
    expect(JSON.parse(command.input.MessageBody as string)).toEqual(data);
  });

  it('propagates a send failure', async () => {
    const client = { send: jest.fn().mockRejectedValue(new Error('boom')) };
    const config = { getOrThrow: jest.fn().mockReturnValue('http://sqs.test/queue') };
    const publisher = new SqsNotificationPublisher(client as never, config as never);

    await expect(publisher.publish(data)).rejects.toThrow('boom');
  });
});
