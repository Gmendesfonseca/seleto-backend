import { Page } from 'src/shared/middleware/pagination/pagination';
import { VacancyFilters, VacancyStatus } from './vacancy.interface';
import { CreateVacancyDto, UpdateVacancyDto } from '../dto/vacancy.dto';
import { Vacancy } from '../vacancy.model';
import { PaginatedList } from 'src/shared/interfaces';
import { DateTime } from 'luxon';
import { VacancyStep } from '../vacancy-step.model';
import {
  CandidateVacancyMatch,
  RankedCandidateMatch,
} from '../../matching/interfaces/candidate-vacancy-match.interface';

export class CreateVacancyResult {
  id: string;
  title: string;
  description: string;
  company_id: string;
  location: string;
  salary_min: number;
  salary_max: number;
  currency: string;
  type: string;
  work_mode: string;
  contract: string;
  level: string;
  publication_date: DateTime;
  expiration_date: DateTime;
  status: VacancyStatus;
  created_at: DateTime;
  updated_at: DateTime;
  benefits: string[];
  responsibilities: string[];
  requirements: string[];
  steps: VacancyStep[];
}
export abstract class VacancyServiceInterface {
  abstract create(createVacancyDto: CreateVacancyDto): Promise<CreateVacancyResult>;
  abstract findAll(filters?: VacancyFilters, page?: Page): Promise<PaginatedList<Vacancy>>;
  abstract findOne(id: string, companyId: string | null): Promise<Vacancy | null>;
  abstract findPublishedOne(id: string): Promise<Vacancy>;
  abstract update(
    id: string,
    companyId: string | null,
    updateVacancyDto: UpdateVacancyDto,
  ): Promise<Vacancy>;
  abstract remove(id: string, companyId: string | null): Promise<void>;
  abstract findByCompany(companyId: string): Promise<Vacancy[]>;
  abstract findPublished(page?: Page): Promise<PaginatedList<Vacancy>>;
  abstract publishVacancy(id: string, companyId: string | null): Promise<Vacancy>;
  abstract closeVacancy(id: string, companyId: string | null): Promise<Vacancy>;
  abstract findBestCandidates(
    vacancyId: string,
    companyId: string | null,
    minScore?: number,
    limit?: number,
  ): Promise<RankedCandidateMatch[]>;
  abstract findBestCandidate(
    vacancyId: string,
    companyId: string | null,
  ): Promise<CandidateVacancyMatch | null>;
  abstract reorderSteps(
    vacancyId: string,
    companyId: string | null,
    stepIds: string[],
  ): Promise<VacancyStep[]>;
}
