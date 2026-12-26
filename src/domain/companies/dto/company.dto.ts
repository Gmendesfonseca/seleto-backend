import { Allow } from 'class-validator';
import { PaginatedList } from '../../../shared/interfaces/entities/pagination.interface';

export class CreateCompanyDto {
  @Allow()
  cnpj: string;

  @Allow()
  userId: string;
}

export class UpdateCompanyDto {
  @Allow()
  cnpj?: string;
}

export interface CompanyOutputDto {
  id: string;
  cnpj: string;
  createdAt: string;
  updatedAt: string;
}

export type CompaniesOutputDto = PaginatedList<CompanyOutputDto>;
