import { FIRST_PAGE, Page, toPaginatedList } from 'src/shared/middleware/pagination/pagination';
import { Injectable, Inject, Logger } from '@nestjs/common';
import { StepService } from './interfaces/step.service.interface';
import { StepRepository } from './repositories/step.repository.interface';
import { CreateStepDto, UpdateStepDto } from './dto/step.dto';
import { StepFilters } from './interfaces/step.interface';
import { PaginatedList } from 'src/shared/interfaces';
import { Step } from './step.model';
import { assertOwner, withoutOwnerFields } from 'src/shared/utils/ownership';

@Injectable()
export class StepServiceImpl implements StepService {
  private readonly logger = new Logger(StepServiceImpl.name);

  constructor(
    @Inject(StepRepository)
    private readonly stepRepository: StepRepository,
  ) {}

  async create(createStepDto: CreateStepDto): Promise<Step> {
    await this.assertOwnTemplate(createStepDto.templateId, createStepDto.companyId);
    return this.stepRepository.create(createStepDto);
  }

  async findAll(filters?: StepFilters, page: Page = FIRST_PAGE): Promise<PaginatedList<Step>> {
    this.logger.debug('StepService.findAll: Called');
    const [models, total] = await Promise.all([
      this.stepRepository.findAll(filters, page),
      this.stepRepository.countByFilters(filters),
    ]);
    return toPaginatedList(models, total, page);
  }

  async findOne(id: string, companyId: string): Promise<Step> {
    const step = await this.stepRepository.findOne(id);
    assertOwner(step?.company_id, companyId, 'Step');
    return step!;
  }

  async update(id: string, companyId: string, updateStepDto: UpdateStepDto): Promise<Step> {
    await this.findOne(id, companyId);
    await this.assertOwnTemplate(updateStepDto.templateId, companyId);
    return this.stepRepository.update(id, withoutOwnerFields(updateStepDto));
  }

  async remove(id: string, companyId: string): Promise<void> {
    await this.findOne(id, companyId);
    await this.stepRepository.delete(id);
  }

  async findByTemplate(templateId: string, companyId: string): Promise<Step[]> {
    return this.stepRepository.findByTemplateOrdered(templateId, companyId);
  }

  private async assertOwnTemplate(
    templateId: string | null | undefined,
    companyId: string,
  ): Promise<void> {
    if (!templateId) return;
    const ownerId = await this.stepRepository.findTemplateCompanyId(templateId);
    assertOwner(ownerId, companyId, 'Template');
  }
}
