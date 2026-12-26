import { Allow } from 'class-validator';
import { DegreeType } from '../person-formation.model';

export class CreatePersonFormationDto {
  @Allow()
  personId: string;
  @Allow()
  institution: string;
  @Allow()
  degree: DegreeType;
  @Allow()
  fieldOfStudy: string;
  @Allow()
  startDate: Date;
  @Allow()
  endDate: Date | null;
  @Allow()
  isCompleted: boolean;
  @Allow()
  grade: number | null;
  @Allow()
  description?: string;
  @Allow()
  location?: string;
}

export class UpdatePersonFormationDto {
  institution?: string;
  degree?: DegreeType;
  fieldOfStudy?: string;
  startDate?: Date;
  endDate?: Date | null;
  isCompleted?: boolean;
  grade?: number | null;
  description?: string;
  location?: string;
}

export interface PersonFormationFilters {
  personId?: string;
  degree?: DegreeType;
  isCompleted?: boolean;
}
