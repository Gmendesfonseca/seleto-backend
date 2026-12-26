import { Page, pageWindow } from 'src/shared/middleware/pagination/pagination';
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Application } from '../application.model';
import { ApplicationRepository, NotificationContact } from './application.repository.interface';
import { CreateApplicationDto } from '../dto/create.dto';
import { UpdateApplicationDto } from '../dto/update.dto';
import { ApplicationFilters } from '../interfaces/application.interface';
import { Vacancy } from '../../vacancies/vacancy.model';
import { Op, Transaction, WhereOptions } from 'sequelize';
import { Person } from 'src/domain/persons/person.model';
import { User } from 'src/domain/users/user.model';
import { Phone } from 'src/domain/phones';
import { Address } from 'src/domain/addresses';
import { PersonCompetence } from 'src/domain/persons/person-competence.model';
import { PersonExperience } from 'src/domain/persons/person-experience.model';
import { PersonFormation } from 'src/domain/persons/person-formation.model';
import { CandidateVacancyMatch } from 'src/domain/matching';

const ownedVacancy = (companyId: string) => ({
  model: Vacancy,
  where: { company_id: companyId },
  required: true,
});

@Injectable()
export class ApplicationSequelizeRepository implements ApplicationRepository {
  private readonly logger = new Logger(ApplicationSequelizeRepository.name);

  constructor(
    @InjectModel(Application)
    private readonly model: typeof Application,
  ) {}

  async findAll(filters?: ApplicationFilters, page?: Page): Promise<Application[]> {
    this.logger.debug('ApplicationSequelizeRepository.findAll: Called');
    const where: WhereOptions<Application> = {};

    if (filters?.applicantId) {
      where.applicantId = filters.applicantId;
    }
    if (filters?.vacancyId) {
      where.vacancyId = filters.vacancyId;
    }
    if (filters?.status) {
      where.status = filters.status;
    }
    if (filters?.dateFrom || filters?.dateTo) {
      where.createdAt = {};
      if (filters.dateFrom) {
        where.createdAt = {
          [Op.gte]: new Date(filters.dateFrom),
        };
      }
      if (filters.dateTo) {
        where.createdAt = {
          ...where.createdAt,
          [Op.lte]: new Date(filters.dateTo),
        };
      }
    }

    return this.model.findAll({
      where,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'ASC'],
      ],
      ...(page && pageWindow(page)),
      include: [
        {
          model: Person,
          attributes: ['id', 'cpf'],
          include: [
            {
              model: User,
              attributes: ['id', 'email', 'name'],
              include: [
                {
                  model: Phone,
                },
                {
                  model: Address,
                },
              ],
            },
            {
              model: PersonCompetence,
            },
            {
              model: PersonExperience,
            },
            {
              model: PersonFormation,
            },
          ],
        },
        filters?.companyId
          ? {
              ...ownedVacancy(filters.companyId),
              attributes: ['id', 'title', 'status'],
              include: [{ model: CandidateVacancyMatch }],
            }
          : // An applicant must not receive the scores of the other candidates.
            { model: Vacancy, attributes: ['id', 'title', 'status'] },
      ],
    });
  }

  async findOne(id: string): Promise<Application | null> {
    this.logger.debug('ApplicationSequelizeRepository.findOne: Called');
    return this.model.findOne({
      where: { id },
      include: [
        {
          model: Person,
          attributes: ['id', 'cpf'],
        },
        {
          model: Vacancy,
          attributes: ['id', 'title', 'status', 'company_id'],
        },
      ],
    });
  }

  async findByApplicant(applicantId: string): Promise<Application[]> {
    this.logger.debug('ApplicationSequelizeRepository.findByApplicant: Called');
    return this.model.findAll({
      where: { applicantId },
      include: [
        {
          model: Vacancy,
          attributes: ['id', 'title', 'status'],
        },
      ],
    });
  }

  async findByVacancy(vacancyId: string): Promise<Application[]> {
    this.logger.debug('ApplicationSequelizeRepository.findByVacancy: Called');
    return this.model.findAll({
      where: { vacancyId },
      include: [
        {
          model: Person,
          attributes: ['id', 'cpf'],
        },
      ],
    });
  }

  async create(createApplicationDto: CreateApplicationDto): Promise<Application> {
    this.logger.debug('ApplicationSequelizeRepository.create: Called');
    return this.model.create({
      applicantId: createApplicationDto.applicantId,
      vacancyId: createApplicationDto.vacancyId,
      resume: createApplicationDto.resume,
      cover_letter: createApplicationDto.coverLetter,
    } as Application);
  }

  async update(
    id: string,
    updateApplicationDto: UpdateApplicationDto,
    transaction?: Transaction,
  ): Promise<Application> {
    this.logger.debug('ApplicationSequelizeRepository.update: Called');
    const application = await this.model.findByPk(id, { transaction });
    if (!application) {
      throw new Error('Application not found');
    }

    const updateData: any = {};
    if (updateApplicationDto.status !== undefined) {
      updateData.status = updateApplicationDto.status;
    }
    if (updateApplicationDto.resume !== undefined) {
      updateData.resume = updateApplicationDto.resume;
    }
    if (updateApplicationDto.coverLetter !== undefined) {
      updateData.cover_letter = updateApplicationDto.coverLetter;
    }

    await application.update(updateData, { transaction });
    return application;
  }

  async findNotificationContact(
    id: string,
    transaction?: Transaction,
  ): Promise<NotificationContact | null> {
    const application = await this.model.findByPk(id, {
      transaction,
      include: [
        {
          model: Person,
          attributes: ['id'],
          include: [{ model: User, attributes: ['email', 'name'] }],
        },
        { model: Vacancy, attributes: ['id', 'title', 'company_id'] },
      ],
    });
    const loaded = application as unknown as {
      applicant?: { id?: string; user?: { email?: string; name?: string } };
      vacancy?: { title?: string; company_id?: string };
    } | null;
    const user = loaded?.applicant?.user;
    if (!user?.email) {
      return null;
    }
    return {
      email: user.email,
      name: user.name ?? '',
      vacancyTitle: loaded?.vacancy?.title ?? '',
      companyId: loaded?.vacancy?.company_id,
      personId: loaded?.applicant?.id,
    };
  }

  async delete(id: string): Promise<void> {
    this.logger.debug('ApplicationSequelizeRepository.delete: Called');
    await this.model.destroy({ where: { id } });
  }

  async countByFilters(filters?: ApplicationFilters): Promise<number> {
    this.logger.debug('ApplicationSequelizeRepository.countByFilters: Called');
    const where: WhereOptions<Application> = {};

    if (filters?.applicantId) {
      where.applicantId = filters.applicantId;
    }
    if (filters?.vacancyId) {
      where.vacancyId = filters.vacancyId;
    }
    if (filters?.status) {
      where.status = filters.status;
    }
    if (filters?.dateFrom || filters?.dateTo) {
      where.createdAt = {};
      if (filters.dateFrom) {
        where.createdAt = { [Op.gte]: new Date(filters.dateFrom) };
      }
      if (filters.dateTo) {
        where.createdAt = {
          ...where.createdAt,
          [Op.lte]: new Date(filters.dateTo),
        };
      }
    }

    return this.model.count({
      where,
      ...(filters?.companyId && {
        include: [{ ...ownedVacancy(filters.companyId), attributes: [] }],
      }),
    });
  }
}
