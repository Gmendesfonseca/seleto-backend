import { Allow, IsEnum, IsNumber, IsString, IsArray, ValidateIf, MaxLength } from 'class-validator';
import {
  VacancyType,
  ExperienceLevel,
  VacancyStatus,
  ContractType,
  WorkModeType,
} from '../interfaces/vacancy.interface';
import { DateTime } from 'luxon';

export class CreateVacancyDto {
  @IsString()
  title: string;

  @IsString()
  description: string;

  @IsString()
  companyId: string;

  @IsString()
  location: string;

  @IsNumber()
  @ValidateIf((value) => value !== null)
  salaryMin: number | null;

  @IsNumber()
  @ValidateIf((value) => value !== null)
  salaryMax: number | null;

  @IsString()
  @MaxLength(3)
  @ValidateIf((value) => value !== null)
  currency: string | null;

  @IsEnum(VacancyType)
  type: VacancyType;

  @IsString()
  area: string;

  @IsEnum(WorkModeType)
  workMode: WorkModeType;

  @IsEnum(ContractType)
  contract: ContractType;

  @IsEnum(ExperienceLevel)
  level: ExperienceLevel;

  @IsArray()
  @ValidateIf((value) => value !== null)
  benefits: string[] | null;

  @IsArray()
  steps: string[];

  @IsArray()
  requirements: string[];

  @IsArray()
  responsibilities: string[];

  @IsString()
  @ValidateIf((value) => value !== null)
  publicationDate: DateTime | null;

  @IsString()
  @ValidateIf((value) => value !== null)
  expirationDate: DateTime | null;
}

export class UpdateVacancyDto {
  @Allow()
  title?: string;
  @Allow()
  description?: string;
  @Allow()
  location?: string;
  @Allow()
  salaryMin?: number;
  @Allow()
  salaryMax?: number;
  @Allow()
  currency?: string;
  @Allow()
  type?: VacancyType;
  @Allow()
  level?: ExperienceLevel;
  @Allow()
  remote?: boolean;
  @Allow()
  benefits?: string[];
  @Allow()
  requirements?: string[];
  @Allow()
  responsibilities?: string[];
  @Allow()
  status?: VacancyStatus;
  @Allow()
  expirationDate?: DateTime;
  @Allow()
  publicationDate?: DateTime;
}

export class ReorderStepsDto {
  @IsString()
  vacancyId: string;

  @IsArray()
  @IsString({ each: true })
  stepIds: string[];
}

export class VacancyQueryDto {
  @Allow()
  title?: string;
  @Allow()
  location?: string;
  @Allow()
  type?: VacancyType;
  @Allow()
  level?: ExperienceLevel;
  @Allow()
  remote?: boolean;
  @Allow()
  status?: VacancyStatus;
  @Allow()
  salaryMin?: number;
  @Allow()
  salaryMax?: number;
}

export class VacancyResponseDto {
  id: string;
  title: string;
  description: string;
  companyId: string;
  location: string;
  salaryMin?: number;
  salaryMax?: number;
  currency?: string;
  type: VacancyType;
  level: ExperienceLevel;
  remote: boolean;
  benefits?: string[];
  requirements: string[];
  responsibilities: string[];
  status: VacancyStatus;
  publicationDate: Date;
  expirationDate?: Date;
  createdAt: DateTime;
  updatedAt: DateTime;
}
