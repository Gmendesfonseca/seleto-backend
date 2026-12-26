import { Allow } from 'class-validator';
import { DateTime } from 'luxon';
import { StepType } from '../interfaces/step.interface';

export class CreateStepBodyDto {
  @Allow()
  name: string;
  @Allow()
  description?: string;
  @Allow()
  type: StepType;
  @Allow()
  estimatedDuration?: string;
  @Allow()
  templateId: string | null;
}

/** The company comes from the token, never from the body. */
export class CreateStepDto extends CreateStepBodyDto {
  @Allow()
  companyId: string;
}

export class UpdateStepDto {
  @Allow()
  name?: string;
  @Allow()
  description?: string;
  @Allow()
  type?: StepType;
  @Allow()
  estimatedDuration?: number;
  @Allow()
  templateId?: string | null;
}

export class StepQueryDto {
  @Allow()
  name?: string;
  @Allow()
  type?: StepType;
  @Allow()
  templateId?: string;
}

export class StepResponseDto {
  id: string;
  templateId: string;
  name: string;
  description?: string;
  type: StepType;
  estimatedDuration?: number;
  config?: Record<string, any>;
  createdAt: DateTime;
  updatedAt: DateTime;
}
