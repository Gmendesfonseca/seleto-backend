import { Module } from '@nestjs/common';
import { SQSClient } from '@aws-sdk/client-sqs';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { SequelizeModule } from '@nestjs/sequelize';
import { OutboxEvent } from './outbox-event.model';
import { OutboxService } from './outbox.service';
import { OutboxRelay } from './outbox.relay';
import { SQS_CLIENT, SqsNotificationPublisher } from './sqs-notification.publisher';

@Module({
  imports: [ConfigModule, SequelizeModule.forFeature([OutboxEvent])],
  providers: [
    OutboxService,
    OutboxRelay,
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
