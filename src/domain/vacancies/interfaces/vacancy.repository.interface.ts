import { Page } from 'src/shared/middleware/pagination/pagination';
import { Transaction } from 'sequelize';
import { VacancyFilters } from './vacancy.interface';
import { CreateVacancyDto, UpdateVacancyDto } from '../dto/vacancy.dto';
import { Vacancy } from '../vacancy.model';

export abstract class VacancyRepository {
  abstract create(
    dto: Omit<CreateVacancyDto, 'benefits' | 'responsibilities' | 'requirements' | 'steps'>,
    transaction?: Transaction,
  ): Promise<Vacancy>;
  abstract findAll(filters?: VacancyFilters, page?: Page): Promise<Vacancy[]>;
  abstract findOne(id: string, options?: { publicView: boolean }): Promise<Vacancy | null>;
  abstract findCompanyId(id: string): Promise<string | null>;
  abstract update(id: string, dto: UpdateVacancyDto): Promise<Vacancy>;
  abstract delete(id: string): Promise<void>;
  abstract findByCompany(companyId: string): Promise<Vacancy[]>;
  abstract countByFilters(filters?: VacancyFilters): Promise<number>;
}
