import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { SpanKind } from '@opentelemetry/api';
import { Queue } from 'bullmq';
import { Sequelize } from 'sequelize-typescript';
import { currentTraceparent, withSpan } from '../../infrastructure/tracing/trace-context';
import { SqsNotificationPublisher } from './sqs-notification.publisher';
import { OutboxEvent } from './outbox-event.model';
import { CANDIDATE_NOTIFICATIONS_QUEUE, NotificationJobData } from './outbox.constants';

const BATCH_SIZE = 50;

type NotificationsOwner = 'nest' | 'both' | 'elixir';

@Injectable()
export class OutboxRelay implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @InjectModel(OutboxEvent) private readonly model: typeof OutboxEvent,
    @InjectQueue(CANDIDATE_NOTIFICATIONS_QUEUE) private readonly queue: Queue,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly config: ConfigService,
    private readonly sqs: SqsNotificationPublisher,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>('OUTBOX_RELAY_ENABLED') === 'false') {
      return;
    }
    const interval = Number(this.config.get('OUTBOX_POLL_INTERVAL_MS') ?? 1000);
    this.timer = setInterval(() => void this.tick(), interval);
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      await this.relayBatch();
    } catch (error) {
      this.logger.error('Outbox relay batch failed', error instanceof Error ? error.stack : error);
    } finally {
      this.running = false;
    }
  }

  /**
   * Locks a batch of unpublished rows, sends each one to the targets of NOTIFICATIONS_OWNER
   * (BullMQ, SQS or both) and marks it published only after every target accepted it, all in one
   * transaction. A failure or crash before commit re-publishes the row on the next poll; the job
   * id is the outbox id, and the consumers deduplicate the rest.
   */
  async relayBatch(): Promise<number> {
    const owner = this.config.get<NotificationsOwner>('NOTIFICATIONS_OWNER') ?? 'nest';
    return this.sequelize.transaction(async (transaction) => {
      const rows = await this.model.findAll({
        where: { publishedAt: null },
        order: [['createdAt', 'ASC']],
        limit: BATCH_SIZE,
        lock: transaction.LOCK.UPDATE,
        skipLocked: true,
        transaction,
      });

      for (const row of rows) {
        await withSpan(
          'outbox.relay publish',
          {
            kind: SpanKind.PRODUCER,
            parentTraceparent: row.traceparent,
            attributes: { 'outbox.id': row.id, 'outbox.event_type': row.eventType },
          },
          async () => {
            const data: NotificationJobData = {
              outboxId: row.id,
              eventType: row.eventType,
              payload: row.payload as unknown as NotificationJobData['payload'],
              traceparent: currentTraceparent() ?? row.traceparent,
            };
            if (owner !== 'elixir') {
              await this.queue.add(row.eventType, data, { jobId: row.id });
            }
            if (owner !== 'nest') {
              await this.sqs.publish(data);
            }
          },
        );
        await row.update({ publishedAt: new Date() }, { transaction });
      }
      return rows.length;
    });
  }
}
