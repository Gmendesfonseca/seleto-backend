import { Page } from 'src/shared/middleware/pagination/pagination';
import { StepFilters } from './step.interface';
import { CreateStepDto, UpdateStepDto } from '../dto/step.dto';
import { PaginatedList } from 'src/shared/interfaces';
import { Step } from '../step.model';

export abstract class StepService {
  abstract create(createStepDto: CreateStepDto): Promise<Step>;
  abstract findAll(filters?: StepFilters, page?: Page): Promise<PaginatedList<Step>>;
  abstract findOne(id: string, companyId: string): Promise<Step>;
  abstract update(id: string, companyId: string, updateStepDto: UpdateStepDto): Promise<Step>;
  abstract remove(id: string, companyId: string): Promise<void>;
  abstract findByTemplate(templateId: string, companyId: string): Promise<Step[]>;
}
