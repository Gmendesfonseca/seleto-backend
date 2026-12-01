export const STEP_CHANGED_EVENT = 'application.step_changed';

export interface StepChangedPayload {
  applicationId: string;
  vacancyId: string;
  previousStatus: string;
  status: string;
  candidateEmail: string;
  candidateName: string;
  vacancyTitle: string;
  /** Company that owns the vacancy; absent on rows written before live status */
  companyId?: string;
  /** Candidate person; absent on rows written before live status */
  personId?: string;
}

export interface NotificationJobData {
  outboxId: string;
  eventType: string;
  payload: StepChangedPayload;
  traceparent: string | null;
}
