import { NotFoundException } from '@nestjs/common';
import { MatchingService } from './matching.service';
import { ProficiencyLevel } from '../persons/person-competence.model';
import { RequirementPriority } from '../competences/vacancy-competence-requirement.model';

const NOW = new Date('2026-11-28T12:00:00Z');
const vacancyId = 'vacancy-1';

const requirements = [
  { competence_id: 'ts', priority: RequirementPriority.REQUIRED, minimum_years_experience: 4 },
  { competence_id: 'sql', priority: RequirementPriority.PREFERRED, minimum_years_experience: null },
  { competence_id: 'go', priority: RequirementPriority.NICE_TO_HAVE, minimum_years_experience: 2 },
];

const persons: Record<string, { competences: any[]; experiences: any[]; formations: any[] }> = {
  bare: { competences: [], experiences: [], formations: [] },
  junior: {
    competences: [
      {
        person_id: 'junior',
        competence_id: 'ts',
        proficiency_level: ProficiencyLevel.BEGINNER,
        years_of_experience: 1,
      },
    ],
    experiences: [
      { personId: 'junior', startDate: new Date('2025-06-01'), endDate: new Date('2026-01-01') },
    ],
    formations: [{ personId: 'junior' }],
  },
  senior: {
    competences: [
      {
        person_id: 'senior',
        competence_id: 'ts',
        proficiency_level: ProficiencyLevel.EXPERT,
        years_of_experience: 9,
      },
      {
        person_id: 'senior',
        competence_id: 'sql',
        proficiency_level: ProficiencyLevel.ADVANCED,
        years_of_experience: null,
      },
      {
        person_id: 'senior',
        competence_id: 'go',
        proficiency_level: ProficiencyLevel.INTERMEDIATE,
        years_of_experience: 1,
      },
      {
        person_id: 'senior',
        competence_id: 'unrelated',
        proficiency_level: ProficiencyLevel.EXPERT,
        years_of_experience: 5,
      },
    ],
    experiences: [
      { personId: 'senior', startDate: new Date('2015-01-01'), endDate: null },
      { personId: 'senior', startDate: new Date('2010-01-01'), endDate: new Date('2014-12-31') },
    ],
    formations: [{ personId: 'senior' }, { personId: 'senior' }],
  },
  noCompetences: {
    competences: [],
    experiences: [{ personId: 'noCompetences', startDate: new Date('2024-01-01'), endDate: null }],
    formations: [],
  },
};

function buildService(vacancy: Record<string, unknown>) {
  const rowsOf = (key: string, ids: string[], list: (id: string) => any[]) =>
    ids.flatMap((id) => (persons[id] ? list(id) : [])).map((row) => ({ ...row, key }));

  const personModel = {
    findByPk: jest.fn(async (id: string) => (persons[id] ? { id, ...persons[id] } : null)),
    findAll: jest.fn(async ({ where }: any) =>
      (where.id as string[]).filter((id) => persons[id]).map((id) => ({ id })),
    ),
  };
  const vacancyModel = { findByPk: jest.fn(async () => vacancy) };
  const applicationModel = {
    findAll: jest.fn(async () => Object.keys(persons).map((applicantId) => ({ applicantId }))),
  };
  const personCompetenceModel = {
    findAll: jest.fn(async ({ where }: any) =>
      rowsOf('c', where.person_id, (id) => persons[id].competences),
    ),
  };
  const personExperienceModel = {
    findAll: jest.fn(async ({ where }: any) =>
      rowsOf('e', where.personId, (id) => persons[id].experiences),
    ),
  };
  const personFormationModel = {
    findAll: jest.fn(async ({ where }: any) =>
      rowsOf('f', where.personId, (id) => persons[id].formations),
    ),
  };
  const repository = {
    upsert: jest.fn(async (data: any) => data),
    bulkUpsert: jest.fn(async () => undefined),
  };

  const service = new MatchingService(
    repository as never,
    personModel as never,
    vacancyModel as never,
    applicationModel as never,
    personCompetenceModel as never,
    personExperienceModel as never,
    personFormationModel as never,
  );
  return { service, repository, applicationModel, personModel };
}

const vacancies = {
  senior_onsite: {
    id: vacancyId,
    level: 'senior',
    work_mode: 'onsite',
    location: 'Sao Paulo',
    salaryMin: 5000,
    salaryMax: 9000,
    competence_requirements: requirements,
  },
  entry_remote: {
    id: vacancyId,
    level: 'entry',
    work_mode: 'remote',
    location: null,
    salaryMin: null,
    salaryMax: null,
    competence_requirements: requirements,
  },
  no_requirements: {
    id: vacancyId,
    level: 'mid',
    work_mode: 'hybrid',
    location: null,
    salaryMin: null,
    salaryMax: null,
    competence_requirements: [],
  },
};

describe('MatchingService.recalculateForVacancy', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('recomputes the match of every application of the vacancy', async () => {
    const { service, repository, applicationModel } = buildService(vacancies.senior_onsite);

    await service.recalculateForVacancy(vacancyId);

    expect(applicationModel.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ where: { vacancyId } }),
    );
    const rows = repository.bulkUpsert.mock.calls.flatMap(([batch]: any[]) => batch);
    expect(rows.map((row: any) => row.personId).sort()).toEqual(Object.keys(persons).sort());
    expect(rows.every((row: any) => row.vacancyId === vacancyId)).toBe(true);
  });

  it('passes the caller transaction to every read and write', async () => {
    const { service, repository, personModel } = buildService(vacancies.senior_onsite);
    const transaction = { id: 'tx' } as never;

    await service.recalculateForVacancy(vacancyId, transaction);

    expect(repository.bulkUpsert).toHaveBeenCalledWith(expect.any(Array), transaction);
    expect(personModel.findAll).toHaveBeenCalledWith(expect.objectContaining({ transaction }));
  });

  it('rejects an unknown vacancy', async () => {
    const { service } = buildService(null as never);
    await expect(service.recalculateForVacancy(vacancyId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it.each(Object.entries(vacancies))(
    'scores like calculateMatch for each person (%s)',
    async (_name, vacancy) => {
      const { service, repository } = buildService(vacancy);

      await service.recalculateForVacancy(vacancyId);
      const batchRows = new Map<string, any>(
        repository.bulkUpsert.mock.calls
          .flatMap(([batch]: any[]) => batch)
          .map((row: any) => [row.personId, row]),
      );

      expect(batchRows.size).toBe(Object.keys(persons).length);
      for (const personId of Object.keys(persons)) {
        const single = await service.calculateMatch(personId, vacancyId);
        expect(batchRows.get(personId)).toEqual(single);
      }
    },
  );
});

describe('MatchingService.assertVacancyOwnedBy', () => {
  const build = (found: { company_id: string } | null) => buildService(found as never).service;

  it('accepts the owner company', async () => {
    await expect(
      build({ company_id: 'company-a' }).assertVacancyOwnedBy(vacancyId, 'company-a'),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['another company', { company_id: 'company-a' }, 'company-b'],
    ['a missing vacancy', null, 'company-a'],
    ['a caller without company', { company_id: 'company-a' }, null],
  ])('answers 404 for %s', async (_name, found, companyId) => {
    await expect(build(found).assertVacancyOwnedBy(vacancyId, companyId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
