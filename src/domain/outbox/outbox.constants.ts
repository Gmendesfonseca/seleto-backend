export const CANDIDATE_NOTIFICATIONS_QUEUE = 'candidate-notifications';
export const STEP_CHANGED_EVENT = 'application.step_changed';

export interface StepChangedPayload {
  applicationId: string;
  vacancyId: string;
  previousStatus: string;
  status: string;
  candidateEmail: string;
  candidateName: string;
  vacancyTitle: string;
}

export interface NotificationJobData {
  outboxId: string;
  eventType: string;
  payload: StepChangedPayload;
  traceparent: string | null;
}
