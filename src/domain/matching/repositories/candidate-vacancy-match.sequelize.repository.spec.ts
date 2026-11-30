import { CandidateVacancyMatchSequelizeRepository } from './candidate-vacancy-match.sequelize.repository';

describe('CandidateVacancyMatchSequelizeRepository.findAll', () => {
  it('joins only the user name and the vacancy title when names are requested', async () => {
    const model = { findAll: jest.fn(async () => []) };
    const repository = new CandidateVacancyMatchSequelizeRepository(model as never);

    await repository.findAll({ vacancyId: 'v-1', withNames: true });

    const { include } = (model.findAll.mock.calls[0] as any[])[0];
    expect(include).toHaveLength(2);
    const person = include.find((item: any) => item.as === undefined && item.include);
    expect(person.attributes).toEqual(['id']);
    expect(person.include[0].attributes).toEqual(['name']);
    const vacancy = include.find((item: any) => !item.include);
    expect(vacancy.attributes).toEqual(['id', 'title']);
  });

  it('does not join anything by default', async () => {
    const model = { findAll: jest.fn(async () => []) };
    const repository = new CandidateVacancyMatchSequelizeRepository(model as never);

    await repository.findAll({ vacancyId: 'v-1' });

    expect((model.findAll.mock.calls[0] as any[])[0].include).toBeUndefined();
  });
});
