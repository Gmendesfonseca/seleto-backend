import { Application } from 'src/domain/applications/application.model';
import { ApplicationSequelizeRepository } from 'src/domain/applications/repositories/application.sequelize.repository';
import { CandidateVacancyMatch } from 'src/domain/matching/candidate-vacancy-match.model';
import { Person } from 'src/domain/persons/person.model';
import { PersonSequelizeRepository } from 'src/domain/persons/repositories/person.sequelize.repository';
import { User } from 'src/domain/users/user.model';
import { UserSequelizeRepository } from 'src/domain/users/repositories/user.sequelize.repository';
import { VacancySequelizeRepository } from 'src/domain/vacancies/repositories/vacancy.sequelize.repository';
import { Vacancy } from 'src/domain/vacancies/vacancy.model';

type Include = { model: unknown; where?: object; attributes?: unknown; include?: Include[] };

const fakeModel = () => ({
  findAll: jest.fn(async (_options: object) => []),
  findOne: jest.fn(async (_options: object) => null),
  findAndCountAll: jest.fn(async (_options: object) => ({ rows: [], count: 0 })),
  count: jest.fn(async (_options: object) => 0),
});

const includesOf = (mock: jest.Mock): Include[] =>
  (mock.mock.calls[0][0] as { include: Include[] }).include;

describe('queries that keep a tenant inside its own data', () => {
  const model = fakeModel();

  beforeEach(() => jest.clearAllMocks());

  describe('applications', () => {
    const repository = new ApplicationSequelizeRepository(model as unknown as typeof Application);
    const vacancyInclude = () =>
      includesOf(model.findAll).find((include) => include.model === Vacancy)!;

    it('restricts a company to its vacancies in the list and in the count', async () => {
      await repository.findAll({ companyId: 'c-1' });
      await repository.countByFilters({ companyId: 'c-1' });

      const owned = { where: { company_id: 'c-1' }, required: true };
      expect(vacancyInclude()).toMatchObject(owned);
      expect(includesOf(model.count)[0]).toMatchObject(owned);
    });

    it('gives an applicant no match scores of the other candidates', async () => {
      await repository.findAll({ applicantId: 'p-1' });

      expect(vacancyInclude().include).toBeUndefined();
    });
  });

  describe('vacancies', () => {
    const repository = new VacancySequelizeRepository(model as unknown as typeof Vacancy);
    const joined = (mock: jest.Mock) => includesOf(mock).map((include) => include.model);

    it.each([
      ['list', () => repository.findAll({ status: 'published' as never }), model.findAll],
      ['public view', () => repository.findOne('v-1', { publicView: true }), model.findOne],
    ])('joins no applications or scores in the %s', async (_name, run, mock) => {
      await run();

      expect(joined(mock)).not.toContain(Application);
      expect(joined(mock)).not.toContain(CandidateVacancyMatch);
    });

    it.each([
      ['list', () => repository.findAll({ companyId: 'c-1' }), model.findAll],
      ['detail', () => repository.findOne('v-1'), model.findOne],
    ])('keeps them for the owning company in the %s', async (_name, run, mock) => {
      await run();

      expect(joined(mock)).toEqual(expect.arrayContaining([Application, CandidateVacancyMatch]));
    });
  });

  describe('persons and users', () => {
    it('never joins the password hash to a profile', async () => {
      await new PersonSequelizeRepository(model as unknown as typeof Person).findOne({ id: 'p' });

      const user = includesOf(model.findOne).find((include) => include.model === User)!;
      expect(user.attributes).toEqual({ exclude: ['password'] });
    });

    it('lists only the persons asked for, none when the list is empty', async () => {
      await new PersonSequelizeRepository(model as unknown as typeof Person).findAll({ ids: [] });

      expect(model.findAll).toHaveBeenCalledWith({ where: { id: [] } });
    });

    it('filters the user list by id', async () => {
      await new UserSequelizeRepository(model as unknown as typeof User).findAll({ id: 'u-1' });

      expect(model.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'u-1' } }),
      );
    });
  });
});
