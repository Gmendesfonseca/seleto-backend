import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailerService } from '@nestjs-modules/mailer';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { SpanKind } from '@opentelemetry/api';
import { Job } from 'bullmq';
import { Sequelize } from 'sequelize-typescript';
import { withSpan } from '../../infrastructure/tracing/trace-context';
import { ProcessedEvent } from './processed-event.model';
import { CANDIDATE_NOTIFICATIONS_QUEUE, NotificationJobData } from './outbox.constants';

const CONSUMER = 'candidate-email';

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

@Injectable()
@Processor(CANDIDATE_NOTIFICATIONS_QUEUE)
export class CandidateNotificationProcessor extends WorkerHost {
  constructor(
    private readonly mailer: MailerService,
    @InjectModel(ProcessedEvent) private readonly processedEvents: typeof ProcessedEvent,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly config: ConfigService,
  ) {
    super();
  }

  async process(job: Job<NotificationJobData>): Promise<void> {
    const { outboxId, payload, traceparent } = job.data;

    await withSpan(
      'candidate-notification process',
      {
        kind: SpanKind.CONSUMER,
        parentTraceparent: traceparent,
        attributes: { 'outbox.id': outboxId },
      },
      async () => {
        // The marker row and the email share one transaction: a failed send rolls the marker
        // back so the retry sends again, and a duplicate delivery finds the committed marker.
        await this.sequelize.transaction(async (transaction) => {
          const [, claimed] = await this.processedEvents.findOrCreate({
            where: { outboxId, consumer: CONSUMER },
            transaction,
          });
          if (!claimed) {
            return;
          }

          const body = `your application for ${payload.vacancyTitle} moved from "${payload.previousStatus}" to "${payload.status}".`;

          await withSpan('smtp send', { kind: SpanKind.CLIENT }, () =>
            this.mailer.sendMail({
              from: this.config.get<string>('FROM_EMAIL'),
              to: payload.candidateEmail,
              subject: `Your application for ${payload.vacancyTitle} was updated`,
              text: `Hi ${payload.candidateName}, ${body}`,
              // An html body also makes the mailer skip its template adapter.
              html: `<p>Hi ${escapeHtml(payload.candidateName)}, ${escapeHtml(body)}</p>`,
              headers: { 'X-Seleto-Outbox-Id': outboxId, 'X-Seleto-Sender': 'nest' },
            }),
          );
        });
      },
    );
  }
}
