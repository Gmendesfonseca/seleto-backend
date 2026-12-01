import { Module } from '@nestjs/common';
import { SQSClient } from '@aws-sdk/client-sqs';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { SequelizeModule } from '@nestjs/sequelize';
import { OutboxEvent } from './outbox-event.model';
import { ProcessedEvent } from './processed-event.model';
import { OutboxService } from './outbox.service';
import { OutboxRelay } from './outbox.relay';
import { SQS_CLIENT, SqsNotificationPublisher } from './sqs-notification.publisher';
import { CandidateNotificationProcessor } from './candidate-notification.processor';
import { CANDIDATE_NOTIFICATIONS_QUEUE } from './outbox.constants';

@Module({
  imports: [
    ConfigModule,
    SequelizeModule.forFeature([OutboxEvent, ProcessedEvent]),
    BullModule.registerQueue({ name: CANDIDATE_NOTIFICATIONS_QUEUE }),
  ],
  providers: [
    OutboxService,
    OutboxRelay,
    CandidateNotificationProcessor,
    SqsNotificationPublisher,
    {
      provide: SQS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new SQSClient({
          region: config.get<string>('SQS_REGION'),
          endpoint: config.get<string>('SQS_ENDPOINT') || undefined,
        }),
    },
  ],
  exports: [OutboxService],
})
export class OutboxModule {}
