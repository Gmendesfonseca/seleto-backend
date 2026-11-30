import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { currentTraceparent } from '../../infrastructure/tracing/trace-context';
import { OutboxEvent } from './outbox-event.model';

export interface NewOutboxEvent {
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
}

@Injectable()
export class OutboxService {
  constructor(@InjectModel(OutboxEvent) private readonly model: typeof OutboxEvent) {}

  /** Writes the event inside the caller's transaction so it commits or rolls back with the change. */
  async add(event: NewOutboxEvent, transaction: Transaction): Promise<void> {
    await this.model.create({ ...event, traceparent: currentTraceparent() } as OutboxEvent, {
      transaction,
    });
  }
}
