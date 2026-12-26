import { Allow } from 'class-validator';
import { DateTime } from 'luxon';

export class CreatePersonExperienceDto {
  @Allow()
  personId: string;
  @Allow()
  company: string;
  @Allow()
  position: string;
  @Allow()
  description?: string;
  @Allow()
  startDate: DateTime;
  @Allow()
  endDate?: DateTime | null;
  @Allow()
  isCurrent: boolean;
  @Allow()
  location?: string;
}
export class UpdatePersonExperienceDto {
  companyName?: string;
  position?: string;
  description?: string;
  startDate?: DateTime;
  endDate?: DateTime | null;
  isCurrent?: boolean;
  location?: string;
}
export interface PersonExperienceFilters {
  personId?: string;
  companyName?: string;
  position?: string;
  isCurrent?: boolean;
}
