import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { SpanKind } from '@opentelemetry/api';
import { Op, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { currentTraceparent, withSpan } from '../../infrastructure/tracing/trace-context';
import { SqsNotificationPublisher } from './sqs-notification.publisher';
import { OutboxEvent } from './outbox-event.model';
import { NotificationJobData } from './outbox.constants';

const BATCH_SIZE = 50;
const MAX_RETRY_DELAY_MS = 60_000;

@Injectable()
export class OutboxRelay implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @InjectModel(OutboxEvent) private readonly model: typeof OutboxEvent,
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
   * Locks a batch of due rows, sends each one to SQS and marks it published only after SQS
   * accepted it, all in one transaction. A crash before commit re-publishes the batch on the next
   * poll; the consumer deduplicates on the outbox id. A row SQS rejects is retried later with a
   * capped backoff and never dropped, so it does not hold back the rows behind it.
   */
  async relayBatch(): Promise<number> {
    return this.sequelize.transaction(async (transaction) => {
      const rows = await this.model.findAll({
        where: {
          publishedAt: null,
          [Op.or]: [{ nextAttemptAt: null }, { nextAttemptAt: { [Op.lte]: new Date() } }],
        },
        // Rows never attempted go first, so failing ones cannot fill the batch ahead of them.
        order: [
          ['nextAttemptAt', 'ASC NULLS FIRST'],
          ['createdAt', 'ASC'],
        ],
        limit: BATCH_SIZE,
        lock: transaction.LOCK.UPDATE,
        skipLocked: true,
        transaction,
      });

      let published = 0;
      for (const row of rows) {
        try {
          await this.publish(row);
        } catch (error) {
          await this.scheduleRetry(row, error, transaction);
          continue;
        }
        await row.update({ publishedAt: new Date() }, { transaction });
        published++;
      }
      return published;
    });
  }

  private publish(row: OutboxEvent): Promise<void> {
    return withSpan(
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
        await this.sqs.publish(data);
      },
    );
  }

  private async scheduleRetry(
    row: OutboxEvent,
    error: unknown,
    transaction: Transaction,
  ): Promise<void> {
    const attempts = row.attempts + 1;
    const lastError = error instanceof Error ? error.message : String(error);
    const delayMs = Math.min(1000 * 2 ** attempts, MAX_RETRY_DELAY_MS);
    this.logger.error(`Outbox row ${row.id} failed to publish (attempt ${attempts}): ${lastError}`);
    await row.update(
      { attempts, lastError, nextAttemptAt: new Date(Date.now() + delayMs) },
      { transaction },
    );
  }
}
