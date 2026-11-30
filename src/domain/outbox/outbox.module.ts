import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { SequelizeModule } from '@nestjs/sequelize';
import { OutboxEvent } from './outbox-event.model';
import { ProcessedEvent } from './processed-event.model';
import { OutboxService } from './outbox.service';
import { OutboxRelay } from './outbox.relay';
import { CandidateNotificationProcessor } from './candidate-notification.processor';
import { CANDIDATE_NOTIFICATIONS_QUEUE } from './outbox.constants';

@Module({
  imports: [
    ConfigModule,
    SequelizeModule.forFeature([OutboxEvent, ProcessedEvent]),
    BullModule.registerQueue({ name: CANDIDATE_NOTIFICATIONS_QUEUE }),
  ],
  providers: [OutboxService, OutboxRelay, CandidateNotificationProcessor],
  exports: [OutboxService],
})
export class OutboxModule {}
