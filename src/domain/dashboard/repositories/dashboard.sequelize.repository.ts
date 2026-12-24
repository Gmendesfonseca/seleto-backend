import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { DashboardRepository } from './dashboard.repository.interface';
import {
  ApplicationStatusCount,
  DashboardFilters,
  MonthlyApplicationCount,
  RecentApplication,
  TopVacancy,
} from '../interfaces/dashboard.interface';
import { Application } from '../../applications/application.model';
import { Vacancy } from '../../vacancies/vacancy.model';
import { Company } from '../../companies/company.model';
import { User } from '../../users/user.model';
import { Person } from '../../persons/person.model';
import { col, fn, IncludeOptions, literal, Op, WhereOptions } from 'sequelize';
import { ApplicationStatus } from 'src/domain/applications';

type CompanyName = { user?: { name?: string } | null } | null;

interface RecentApplicationRow {
  id: string;
  status: string;
  createdAt: Date;
  applicant?: { user?: { name?: string } | null } | null;
  vacancy?: { title?: string; company?: CompanyName } | null;
}

interface TopVacancyRow {
  id: string;
  title: string;
  publicationDate: TopVacancy['publishedAt'];
  company?: CompanyName;
  get(attribute: 'applicationCount'): string;
}

@Injectable()
export class DashboardSequelizeRepository implements DashboardRepository {
  private readonly logger = new Logger(DashboardSequelizeRepository.name);

  constructor(
    @InjectModel(User) private readonly userModel: typeof User,
    @InjectModel(Person) private readonly personModel: typeof Person,
    @InjectModel(Vacancy) private readonly vacancyModel: typeof Vacancy,
    @InjectModel(Company) private readonly companyModel: typeof Company,
    @InjectModel(Application) private readonly applicationModel: typeof Application,
  ) {}

  async getApplicationCount(filters?: DashboardFilters): Promise<number> {
    this.logger.debug('GetApplicationCount: Called');
    const where: WhereOptions<Application> = {};
    const include: IncludeOptions[] = [];

    if (filters?.companyId) {
      where['$vacancy.company_id$'] = filters.companyId;
      include.push({
        model: this.vacancyModel,
        as: 'vacancy',
        attributes: [],
        required: true,
      });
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
          ...(where.createdAt as object),
          [Op.lte]: new Date(filters.dateTo),
        };
      }
    }

    return this.applicationModel.count({
      where,
      ...(include.length > 0 && { include }),
      distinct: true,
    });
  }

  async getVacancyCount(filters?: DashboardFilters): Promise<number> {
    this.logger.debug('GetVacancyCount: Called');
    const where: WhereOptions<Vacancy> = {};

    if (filters?.companyId) {
      where.company_id = filters.companyId;
    }

    return this.vacancyModel.count({ where });
  }

  async getCompanyCount(filters?: DashboardFilters): Promise<number> {
    this.logger.debug('GetCompanyCount: Called');
    const where: WhereOptions<Company> = {};

    if (filters?.dateFrom || filters?.dateTo) {
      where.createdAt = {};
      if (filters.dateFrom) {
        where.createdAt = {
          [Op.gte]: new Date(filters.dateFrom),
        };
      }
      if (filters.dateTo) {
        where.createdAt = {
          ...(where.createdAt as object),
          [Op.lte]: new Date(filters.dateTo),
        };
      }
    }
    return this.companyModel.count({ where });
  }

  async getUserCount(filters?: DashboardFilters): Promise<number> {
    this.logger.debug('GetUserCount: Called');
    const where: WhereOptions<User> = {};

    if (filters?.dateFrom || filters?.dateTo) {
      where.createdAt = {};
      if (filters.dateFrom) {
        where.createdAt = {
          [Op.gte]: new Date(filters.dateFrom),
        };
      }
      if (filters.dateTo) {
        where.createdAt = {
          ...(where.createdAt as object),
          [Op.lte]: new Date(filters.dateTo),
        };
      }
    }

    return this.userModel.count({ where });
  }

  async getRecentApplications(limit: number, companyId?: string): Promise<RecentApplication[]> {
    this.logger.debug('GetRecentApplications: Called');
    const where: WhereOptions<Application> = {};

    if (companyId) {
      where['$vacancy.company_id$'] = companyId;
    }

    // Only the listed columns are selected: these rows go to the client as they are.
    const rows = await this.applicationModel.findAll({
      where,
      limit,
      attributes: ['id', 'status', 'createdAt'],
      order: [['createdAt', 'DESC']],
      include: [
        {
          model: this.personModel,
          as: 'applicant',
          attributes: ['id'],
          include: [{ model: this.userModel, as: 'user', attributes: ['name'] }],
        },
        {
          model: this.vacancyModel,
          as: 'vacancy',
          required: !!companyId,
          attributes: ['id', 'title'],
          include: [this.companyNameInclude()],
        },
      ],
    });

    return (rows as unknown as RecentApplicationRow[]).map((row) => ({
      id: row.id,
      applicantName: row.applicant?.user?.name ?? 'Unknown',
      vacancyTitle: row.vacancy?.title ?? 'Unknown',
      companyName: row.vacancy?.company?.user?.name ?? 'Unknown',
      status: row.status,
      appliedAt: row.createdAt,
    }));
  }

  async getTopVacancies(limit: number, companyId?: string): Promise<TopVacancy[]> {
    this.logger.debug('GetTopVacancies: Called');
    const where: WhereOptions<Vacancy> = {};

    if (companyId) {
      where.company_id = companyId;
    }

    const rows = await this.vacancyModel.findAll({
      where,
      limit,
      attributes: [
        'id',
        'title',
        'publicationDate',
        [
          literal(
            '(SELECT COUNT(*) FROM applications AS a WHERE a.vacancy_id = "Vacancy".id AND a.deleted_at IS NULL)',
          ),
          'applicationCount',
        ],
      ],
      order: [
        [literal('"applicationCount"'), 'DESC'],
        ['created_at', 'DESC'],
      ],
      include: [this.companyNameInclude()],
    });

    return (rows as unknown as TopVacancyRow[]).map((row) => ({
      id: row.id,
      title: row.title,
      companyName: row.company?.user?.name ?? 'Unknown',
      applicationCount: Number(row.get('applicationCount')),
      publishedAt: row.publicationDate,
    }));
  }

  async getApplicationsByStatus(companyId?: string): Promise<ApplicationStatusCount[]> {
    this.logger.debug('GetApplicationsByStatus: Called');
    const rows = (await this.applicationModel.findAll({
      attributes: ['status', [fn('COUNT', col('Application.id')), 'count']],
      ...this.ownedByCompany(companyId),
      group: ['Application.status'],
      raw: true,
    })) as unknown as { status: ApplicationStatus; count: string }[];

    const counts = new Map(rows.map((row) => [row.status, Number(row.count)]));
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);

    return Object.values(ApplicationStatus).map((status) => {
      const count = counts.get(status) ?? 0;
      return {
        status,
        count,
        percentage: total ? Number.parseFloat(((count / total) * 100).toFixed(2)) : 0,
      };
    });
  }

  async getMonthlyApplications(
    months: number,
    companyId?: string,
  ): Promise<MonthlyApplicationCount[]> {
    this.logger.debug('GetMonthlyApplications: Called');
    const now = new Date();
    // Newest first; months are bucketed in UTC on both sides of the query.
    const starts = Array.from(
      { length: months },
      (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)),
    );
    if (starts.length === 0) {
      return [];
    }

    const { include, where } = this.ownedByCompany(companyId);
    const rows = (await this.applicationModel.findAll({
      attributes: [
        [
          fn('to_char', fn('timezone', 'UTC', col('Application.created_at')), 'YYYY-MM'),
          'bucket',
        ],
        [fn('COUNT', col('Application.id')), 'count'],
      ],
      where: {
        ...where,
        createdAt: {
          [Op.gte]: starts[starts.length - 1],
          [Op.lt]: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
        },
      },
      include,
      group: [literal('bucket') as unknown as string],
      raw: true,
    })) as unknown as { bucket: string; count: string }[];

    const counts = new Map(rows.map((row) => [row.bucket, Number(row.count)]));

    return starts.map((start) => ({
      month: start.toLocaleString('default', { month: 'long', timeZone: 'UTC' }),
      year: start.getUTCFullYear(),
      count: counts.get(start.toISOString().slice(0, 7)) ?? 0,
    }));
  }

  private ownedByCompany(companyId?: string) {
    const where: WhereOptions<Application> = {};
    const include: IncludeOptions[] = [];
    if (companyId) {
      where['$vacancy.company_id$'] = companyId;
      include.push({ model: this.vacancyModel, as: 'vacancy', attributes: [], required: true });
    }
    return { where, include };
  }

  private companyNameInclude(): IncludeOptions {
    return {
      model: this.companyModel,
      as: 'company',
      attributes: ['id'],
      include: [{ model: this.userModel, as: 'user', attributes: ['name'] }],
    };
  }
}
