import { Page } from 'src/shared/middleware/pagination/pagination';
import { CreateApplicationDto } from '../dto/create.dto';
import { UpdateApplicationDto } from '../dto/update.dto';
import { Application, ApplicationFilters, ApplicationStatus } from './application.interface';
import { PaginatedList } from '../../../shared/interfaces/entities/pagination.interface';

export abstract class ApplicationServiceInterface {
  abstract findOne(id: string): Promise<Application | null>;
  abstract findAll(filters?: ApplicationFilters, page?: Page): Promise<PaginatedList<Application>>;
  abstract count(filters?: ApplicationFilters): Promise<number>;
  abstract create(createApplicationDto: CreateApplicationDto): Promise<Application>;
  abstract update(id: string, updateApplicationDto: UpdateApplicationDto): Promise<Application>;
  abstract updateStatus(id: string, status: ApplicationStatus): Promise<Application>;
  abstract remove(id: string): Promise<void>;
}
