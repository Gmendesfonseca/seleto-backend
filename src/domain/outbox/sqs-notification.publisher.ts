import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { NotificationJobData } from './outbox.constants';

export const SQS_CLIENT = Symbol('SQS_CLIENT');

@Injectable()
export class SqsNotificationPublisher {
  constructor(
    @Inject(SQS_CLIENT) private readonly client: Pick<SQSClient, 'send'>,
    private readonly config: ConfigService,
  ) {}

  async publish(data: NotificationJobData): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: this.config.getOrThrow<string>('SQS_QUEUE_URL'),
        MessageBody: JSON.stringify(data),
      }),
    );
  }
}
