import { Op } from 'sequelize';
import { Application } from '../application.model';
import { ApplicationSequelizeRepository } from './application.sequelize.repository';

describe('ApplicationSequelizeRepository.findAll', () => {
  const model = { findAll: jest.fn() };
  const repository = new ApplicationSequelizeRepository(model as unknown as typeof Application);

  beforeEach(() => {
    jest.clearAllMocks();
    model.findAll.mockResolvedValue([]);
  });

  const whereOf = () => model.findAll.mock.calls[0][0].where;

  it('keeps both bounds when dateFrom and dateTo are given', async () => {
    await repository.findAll({ dateFrom: '2026-01-01', dateTo: '2026-01-31' } as never);

    expect(whereOf().createdAt).toEqual({
      [Op.gte]: new Date('2026-01-01'),
      [Op.lte]: new Date('2026-01-31'),
    });
  });

  it('filters by a single bound', async () => {
    await repository.findAll({ dateFrom: '2026-01-01' } as never);
    await repository.findAll({ dateTo: '2026-01-31' } as never);

    expect(model.findAll.mock.calls[0][0].where.createdAt).toEqual({
      [Op.gte]: new Date('2026-01-01'),
    });
    expect(model.findAll.mock.calls[1][0].where.createdAt).toEqual({
      [Op.lte]: new Date('2026-01-31'),
    });
  });
});
