import { Page, pageWindow } from 'src/shared/middleware/pagination/pagination';
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Step } from '../step.model';
import { StepRepository } from './step.repository.interface';
import { CreateStepDto, UpdateStepDto } from '../dto/step.dto';
import { StepFilters } from '../interfaces/step.interface';
import { Company } from '../../companies/company.model';
import { Op, WhereOptions } from 'sequelize';
import { User } from 'src/domain/users/user.model';
import { VacancyTemplate } from 'src/domain/templates/vacancy-template.model';

@Injectable()
export class StepSequelizeRepository implements StepRepository {
  private readonly logger = new Logger(StepSequelizeRepository.name);

  constructor(
    @InjectModel(Step)
    private readonly model: typeof Step,
    @InjectModel(VacancyTemplate)
    private readonly templateModel: typeof VacancyTemplate,
  ) {}

  async findTemplateCompanyId(templateId: string): Promise<string | null> {
    const template = await this.templateModel.findByPk(templateId, { attributes: ['company_id'] });
    return template?.company_id ?? null;
  }

  async create(createStepDto: CreateStepDto): Promise<Step> {
    this.logger.debug('StepSequelizeRepository.create: Called');
    return this.model.create({
      ...createStepDto,
      template_id: createStepDto.templateId,
      company_id: createStepDto.companyId,
    } as unknown as Step);
  }

  async findAll(filters?: StepFilters, page?: Page): Promise<Step[]> {
    this.logger.debug('StepSequelizeRepository.findAll: Called');
    const where: WhereOptions<Step> = {};

    if (filters?.companyId) {
      where.company_id = filters.companyId;
    }
    if (filters?.templateId) {
      where.template_id = filters.templateId;
    }
    if (filters?.name) {
      where.name = { [Op.iLike]: `%${filters.name}%` };
    }
    if (filters?.type) {
      where.type = filters.type;
    }

    return this.model.findAll({
      where,
      order: [
        ['createdAt', 'ASC'],
        ['id', 'ASC'],
      ],
      ...(page && pageWindow(page)),
      include: [
        {
          model: Company,
          attributes: ['id'],
          include: [
            {
              model: User,
              attributes: ['name'],
            },
          ],
        },
        {
          model: VacancyTemplate,
        },
      ],
    });
  }

  async findOne(id: string): Promise<Step | null> {
    this.logger.debug('StepSequelizeRepository.findOne: Called');
    return this.model.findOne({
      where: { id },
      include: [
        {
          model: Company,
          attributes: ['id'],
          include: [
            {
              model: User,
              attributes: ['name'],
            },
          ],
        },
        {
          model: VacancyTemplate,
        },
      ],
    });
  }

  async update(id: string, updateStepDto: UpdateStepDto): Promise<Step> {
    this.logger.debug('StepSequelizeRepository.update: Called');
    const step = await this.model.findByPk(id);
    if (!step) {
      throw new Error('Step not found');
    }

    await step.update(updateStepDto as any);
    return step;
  }

  async delete(id: string): Promise<void> {
    this.logger.debug('StepSequelizeRepository.delete: Called');
    await this.model.destroy({ where: { id } });
  }

  async findByTemplate(templateId: string): Promise<Step[]> {
    this.logger.debug('StepSequelizeRepository.findByTemplate: Called');
    return this.model.findAll({
      where: { template_id: templateId },
    });
  }

  // Steps of a template carry no position of their own; creation order is the process order.
  async findByTemplateOrdered(templateId: string, companyId: string): Promise<Step[]> {
    this.logger.debug('StepSequelizeRepository.findByTemplateOrdered: Called');
    return this.model.findAll({
      where: { template_id: templateId, company_id: companyId },
      order: [
        ['createdAt', 'ASC'],
        ['id', 'ASC'],
      ],
    });
  }

  async countByFilters(filters?: StepFilters): Promise<number> {
    this.logger.debug('StepSequelizeRepository.countByFilters: Called');
    const where: WhereOptions<Step> = {};

    if (filters?.companyId) {
      where.company_id = filters.companyId;
    }
    if (filters?.templateId) {
      where.template_id = filters.templateId;
    }
    if (filters?.name) {
      where.name = { [Op.iLike]: `%${filters.name}%` };
    }
    if (filters?.type) {
      where.type = filters.type;
    }

    return this.model.count({ where });
  }
}
