import { Allow } from 'class-validator';
import { DateTime } from 'luxon';
import { Step } from 'src/domain/steps/step.model';

export class CreateVacancyTemplateDto {
  @Allow()
  name: string;
  @Allow()
  description?: string;
  @Allow()
  companyId: string;
  @Allow()
  isDefault?: boolean;
  @Allow()
  isActive: boolean;
  @Allow()
  steps: Step[];
  @Allow()
  config?: Record<string, any>;
}

export class UpdateVacancyTemplateDto {
  @Allow()
  name?: string;
  @Allow()
  description?: string;
  @Allow()
  isDefault?: boolean;
  @Allow()
  isActive?: boolean;
  @Allow()
  steps?: string[];
  @Allow()
  config?: Record<string, any>;
}

export class VacancyTemplateQueryDto {
  @Allow()
  name?: string;
  @Allow()
  companyId?: string;
  @Allow()
  isDefault?: boolean;
  @Allow()
  isActive?: boolean;
}

export class VacancyTemplateResponseDto {
  id: string;
  name: string;
  description?: string;
  companyId: string;
  isDefault: boolean;
  isActive: boolean;
  steps: string[];
  config?: Record<string, any>;
  createdAt: DateTime;
  updatedAt: DateTime;
}
