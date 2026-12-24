import { ApplicationStatus } from '../../applications/interfaces/application.interface';
import { DashboardSequelizeRepository } from './dashboard.sequelize.repository';

describe('DashboardSequelizeRepository', () => {
  let vacancyModel: { findAll: jest.Mock };
  let applicationModel: { findAll: jest.Mock; count: jest.Mock };
  let repository: DashboardSequelizeRepository;

  beforeEach(() => {
    vacancyModel = { findAll: jest.fn() };
    applicationModel = { findAll: jest.fn(), count: jest.fn() };
    repository = new DashboardSequelizeRepository(
      {} as never,
      {} as never,
      vacancyModel as never,
      {} as never,
      applicationModel as never,
    );
  });

  afterEach(() => jest.useRealTimers());

  it('reports how many applications each top vacancy has, without other company data', async () => {
    vacancyModel.findAll.mockResolvedValue([
      {
        id: 'v-1',
        title: 'Backend',
        publicationDate: null,
        company: { user: { name: 'Acme', password: 'hash' } },
        get: () => '3',
      },
    ]);

    await expect(repository.getTopVacancies(10, 'c-1')).resolves.toEqual([
      { id: 'v-1', title: 'Backend', companyName: 'Acme', applicationCount: 3, publishedAt: null },
    ]);
  });

  it('computes every status from a single grouped query', async () => {
    applicationModel.findAll.mockResolvedValue([
      { status: ApplicationStatus.PENDING, count: '2' },
      { status: ApplicationStatus.INTERVIEW, count: '1' },
    ]);

    const result = await repository.getApplicationsByStatus('c-1');

    expect(applicationModel.findAll).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(Object.values(ApplicationStatus).length);
    expect(result).toContainEqual({ status: 'pending', count: 2, percentage: 66.67 });
    expect(result).toContainEqual({ status: 'interview', count: 1, percentage: 33.33 });
    expect(result).toContainEqual({ status: 'rejected', count: 0, percentage: 0 });
  });

  it('fills the months without applications from a single grouped query', async () => {
    jest.useFakeTimers({ now: new Date('2030-01-15T12:00:00Z') });
    applicationModel.findAll.mockResolvedValue([{ bucket: '2029-12', count: '4' }]);

    const result = await repository.getMonthlyApplications(3);

    expect(applicationModel.findAll).toHaveBeenCalledTimes(1);
    expect(result.map(({ year, count }) => [year, count])).toEqual([
      [2030, 0],
      [2029, 4],
      [2029, 0],
    ]);
  });
});
