import { NotFoundException } from '@nestjs/common';
import { VacancyApplicationService } from './vacancy-application.service';
import { VacancyRepository } from './interfaces/vacancy.repository.interface';
import { ApplicationServiceInterface } from '../applications/interfaces/application.service.interface';

describe('VacancyApplicationService', () => {
  const vacancyId = 'v-1';
  const companyId = 'company-1';
  const page = { data: [], meta: { currentPage: 1, lastPage: 1, perPage: 0, total: 0 } };
  let vacancies: { findCompanyId: jest.Mock };
  let applications: { findAll: jest.Mock; count: jest.Mock };
  let service: VacancyApplicationService;

  beforeEach(() => {
    vacancies = { findCompanyId: jest.fn() };
    applications = { findAll: jest.fn().mockResolvedValue(page), count: jest.fn() };
    service = new VacancyApplicationService(
      vacancies as unknown as VacancyRepository,
      applications as unknown as ApplicationServiceInterface,
    );
  });

  it('lists the applications of a vacancy owned by the company', async () => {
    vacancies.findCompanyId.mockResolvedValue(companyId);

    const requested = { page: 2, limit: 5 };
    await expect(service.list(vacancyId, companyId, requested)).resolves.toBe(page);
    expect(applications.findAll).toHaveBeenCalledWith({ vacancyId }, requested);
  });

  it('counts the applications for the stats', async () => {
    vacancies.findCompanyId.mockResolvedValue(companyId);
    applications.count.mockResolvedValue(7);

    await expect(service.stats(vacancyId, companyId)).resolves.toEqual({ totalApplications: 7 });
    expect(applications.count).toHaveBeenCalledWith({ vacancyId });
  });

  it.each([
    ['another company', 'company-2', companyId],
    ['a missing vacancy', null, companyId],
    ['a token without company', companyId, null],
  ])('answers 404 for %s without reading applications', async (_case, vacancy, company) => {
    vacancies.findCompanyId.mockResolvedValue(vacancy);

    await expect(service.list(vacancyId, company)).rejects.toThrow(NotFoundException);
    await expect(service.stats(vacancyId, company)).rejects.toThrow(NotFoundException);
    expect(applications.findAll).not.toHaveBeenCalled();
    expect(applications.count).not.toHaveBeenCalled();
  });
});
