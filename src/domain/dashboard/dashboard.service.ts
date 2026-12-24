import { Injectable, Inject, Logger } from '@nestjs/common';
import { DashboardServiceInterface } from './interfaces/dashboard.service.interface';
import { DashboardRepository } from './repositories/dashboard.repository.interface';
import {
  ApplicationStatusCount,
  DashboardFilters,
  DashboardStats,
  MonthlyApplicationCount,
  RecentApplication,
  TopVacancy,
} from './interfaces/dashboard.interface';

@Injectable()
export class DashboardService implements DashboardServiceInterface {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    @Inject(DashboardRepository)
    private readonly dashboardRepository: DashboardRepository,
  ) {}

  async getStats(filters?: DashboardFilters): Promise<DashboardStats> {
    this.logger.debug('DashboardService.getStats: Called', {
      filters,
    });

    const [
      totalVacancies = 0,
      totalApplications = 0,
      topVacancies = [],
      applicationsByStatus = [],
      monthlyApplications = [],
    ] = await Promise.all([
      this.dashboardRepository.getVacancyCount(filters),
      this.dashboardRepository.getApplicationCount(filters),
      this.dashboardRepository.getTopVacancies(10, filters?.companyId),
      this.dashboardRepository.getApplicationsByStatus(filters?.companyId),
      this.dashboardRepository.getMonthlyApplications(6, filters?.companyId),
    ]);

    return {
      totalVacancies,
      totalApplications,
      topVacancies,
      applicationsByStatus,
      monthlyApplications,
    };
  }

  async getRecentApplications(limit?: number, companyId?: string): Promise<RecentApplication[]> {
    this.logger.debug('DashboardService.getRecentApplications: Called');
    return this.dashboardRepository.getRecentApplications(limit || 10, companyId);
  }

  async getTopVacancies(limit?: number, companyId?: string): Promise<TopVacancy[]> {
    this.logger.debug('DashboardService.getTopVacancies: Called');
    return this.dashboardRepository.getTopVacancies(limit || 10, companyId);
  }

  async getApplicationsByStatus(companyId?: string): Promise<ApplicationStatusCount[]> {
    this.logger.debug('DashboardService.getApplicationsByStatus: Called');
    return this.dashboardRepository.getApplicationsByStatus(companyId);
  }

  async getMonthlyApplications(
    months?: number,
    companyId?: string,
  ): Promise<MonthlyApplicationCount[]> {
    this.logger.debug('DashboardService.getMonthlyApplications: Called');
    return this.dashboardRepository.getMonthlyApplications(months || 6, companyId);
  }
}
