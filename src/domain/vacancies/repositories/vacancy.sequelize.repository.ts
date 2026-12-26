import { Page, pageWindow } from 'src/shared/middleware/pagination/pagination';
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Vacancy } from '../vacancy.model';
import { VacancyRepository } from '../interfaces/vacancy.repository.interface';
import { CreateVacancyDto, UpdateVacancyDto } from '../dto/vacancy.dto';
import { VacancyFilters } from '../interfaces/vacancy.interface';
import { Company } from '../../companies/company.model';
import { Application } from '../../applications/application.model';
import { Op, WhereOptions, Transaction } from 'sequelize';
import { VacancyResponsibility } from '../vacancy-responsibility.model';
import { VacancyBenefit } from '../vacancy-benefit.model';
import { VacancyRequirement } from '../vacancy-requirement.model';
import { VacancyStep } from '../vacancy-step.model';
import { User } from 'src/domain/users/user.model';
import { Step } from 'src/domain/steps/step.model';
import { CandidateVacancyMatch } from 'src/domain/matching';

@Injectable()
export class VacancySequelizeRepository implements VacancyRepository {
  private readonly logger = new Logger(VacancySequelizeRepository.name);

  constructor(
    @InjectModel(Vacancy)
    private readonly model: typeof Vacancy,
  ) {}

  async create(createVacancyDto: CreateVacancyDto, transaction?: Transaction): Promise<Vacancy> {
    this.logger.debug('VacancySequelizeRepository.create: Called');

    const vacancyData = {
      title: createVacancyDto.title,
      description: createVacancyDto.description,
      company_id: createVacancyDto.companyId,
      location: createVacancyDto.location,
      salary_min: createVacancyDto.salaryMin,
      salary_max: createVacancyDto.salaryMax,
      currency: createVacancyDto.currency,
      type: createVacancyDto.type,
      work_mode: createVacancyDto.workMode,
      contract: createVacancyDto.contract,
      level: createVacancyDto.level,
      publication_date: createVacancyDto.publicationDate,
      expiration_date: createVacancyDto.expirationDate,
    } as unknown as Vacancy;

    return this.model.create(vacancyData, { transaction });
  }

  async findAll(filters?: VacancyFilters, page?: Page): Promise<Vacancy[]> {
    this.logger.debug('VacancySequelizeRepository.findAll: Called');
    const where: WhereOptions<Vacancy> = {};

    if (filters?.companyId) {
      where.company_id = filters.companyId;
    }
    if (filters?.title) {
      where.title = { [Op.iLike]: `%${filters.title}%` };
    }
    if (filters?.location) {
      where.area = { [Op.iLike]: `%${filters.location}%` };
    }
    if (filters?.status) {
      where.status = filters.status;
    }

    return this.model.findAll({
      where,
      order: [
        ['created_at', 'DESC'],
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
        // Applications and scores belong to the company, so only its own list carries them.
        ...(filters?.companyId ? [{ model: Application }, { model: CandidateVacancyMatch }] : []),
        {
          model: VacancyBenefit,
        },
        {
          model: VacancyRequirement,
        },
        {
          model: VacancyResponsibility,
        },
        {
          model: VacancyStep,
          attributes: ['id', 'stepId', 'order'],
          include: [
            {
              model: Step,
              attributes: ['name', 'description'],
            },
          ],
        },
      ],
    });
  }

  async findCompanyId(id: string): Promise<string | null> {
    const vacancy = await this.model.findByPk(id, { attributes: ['id', 'company_id'] });
    return vacancy?.company_id ?? null;
  }

  async findOne(id: string, options?: { publicView: boolean }): Promise<Vacancy | null> {
    this.logger.debug('VacancySequelizeRepository.findOne: Called');
    return this.model.findOne({
      where: { id },
      order: [['created_at', 'DESC']],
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
        ...(options?.publicView
          ? []
          : [{ model: Application, attributes: ['id'] }, { model: CandidateVacancyMatch }]),
        {
          model: VacancyBenefit,
          attributes: ['benefit'],
        },
        {
          model: VacancyRequirement,
          attributes: ['requirement'],
        },
        {
          model: VacancyResponsibility,
          attributes: ['responsibility'],
        },
        {
          model: VacancyStep,
          attributes: ['id', 'stepId', 'order'],
          include: [
            {
              model: Step,
              attributes: ['name', 'description'],
            },
          ],
        },
      ],
    });
  }

  async update(id: string, updateVacancyDto: UpdateVacancyDto): Promise<Vacancy> {
    this.logger.debug('VacancySequelizeRepository.update: Called');
    const vacancy = await this.model.findByPk(id);
    if (!vacancy) {
      throw new Error('Vacancy not found');
    }

    const updateData: any = {};
    if (updateVacancyDto.title !== undefined) {
      updateData.title = updateVacancyDto.title;
    }
    if (updateVacancyDto.description !== undefined) {
      updateData.description = updateVacancyDto.description;
    }
    if (updateVacancyDto.location !== undefined) {
      updateData.area = updateVacancyDto.location;
    }
    if (updateVacancyDto.status !== undefined) {
      updateData.status = updateVacancyDto.status;
    }

    await vacancy.update(updateData);
    return vacancy;
  }

  async delete(id: string): Promise<void> {
    this.logger.debug('VacancySequelizeRepository.delete: Called');
    await this.model.destroy({ where: { id } });
  }

  async findByCompany(companyId: string): Promise<Vacancy[]> {
    this.logger.debug('VacancySequelizeRepository.findByCompany: Called');
    return this.model.findAll({
      where: { company_id: companyId },
    });
  }

  async countByFilters(filters?: VacancyFilters): Promise<number> {
    this.logger.debug('VacancySequelizeRepository.countByFilters: Called');
    const where: WhereOptions<Vacancy> = {};

    if (filters?.companyId) {
      where.company_id = filters.companyId;
    }
    if (filters?.title) {
      where.title = { [Op.iLike]: `%${filters.title}%` };
    }
    if (filters?.location) {
      where.area = { [Op.iLike]: `%${filters.location}%` };
    }
    if (filters?.status) {
      where.status = filters.status;
    }

    return this.model.count({ where });
  }
}
