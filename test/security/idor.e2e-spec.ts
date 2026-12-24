import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/sequelize';
import { faker } from '@faker-js/faker';
import { AuthHelper, TestUser } from '../helpers/auth-helper';
import { authGuardProvider } from '../helpers/auth-guard.provider';
import { VacancyController } from '../../src/domain/vacancies/vacancy.controller';
import { VacancyApplicationController } from '../../src/domain/vacancies/vacancy-application.controller';
import { VacancyService } from '../../src/domain/vacancies/vacancy.service';
import { VacancyServiceInterface } from '../../src/domain/vacancies/interfaces/vacancy.service.interface';
import { VacancyRepository } from '../../src/domain/vacancies/interfaces/vacancy.repository.interface';
import { VacancyBenefitRepository } from '../../src/domain/vacancies/interfaces/vacancy-benefit.repository.interface';
import { VacancyRequirementRepository } from '../../src/domain/vacancies/interfaces/vacancy-requirement.repository.interface';
import { VacancyResponsibilityRepository } from '../../src/domain/vacancies/interfaces/vacancy-responsibility.repository.interface';
import { VacancyStepRepository } from '../../src/domain/vacancies/interfaces/vacancy-step.repository.interface';
import { VacancyApplicationService } from '../../src/domain/vacancies/vacancy-application.service';
import { VacancyApplicationServiceInterface } from '../../src/domain/vacancies/interfaces/vacancy-application.service.interface';
import { ApplicationServiceInterface } from '../../src/domain/applications/interfaces/application.service.interface';
import { ApplicationController } from '../../src/domain/applications/application.controller';
import { MatchingController } from '../../src/domain/matching/matching.controller';
import { MatchingService } from '../../src/domain/matching/matching.service';
import { MATCH_ENGINE, TsMatchEngine } from '../../src/domain/matching/match-engine';
import { CandidateVacancyMatchRepository } from '../../src/domain/matching/interfaces/candidate-vacancy-match.repository.interface';
import { Person } from '../../src/domain/persons/person.model';
import { Vacancy } from '../../src/domain/vacancies/vacancy.model';
import { Application } from '../../src/domain/applications/application.model';
import { PersonCompetence } from '../../src/domain/persons/person-competence.model';
import { PersonExperience } from '../../src/domain/persons/person-experience.model';
import { PersonFormation } from '../../src/domain/persons/person-formation.model';
import { PersonController } from '../../src/domain/persons/person.controller';
import { PersonServiceInterface } from '../../src/domain/persons/interfaces/person.service.interface';
import { CompetenceController } from '../../src/domain/competences/competence.controller';
import { CompetenceServiceInterface } from '../../src/domain/competences/interfaces/competence.service.interface';
import { VacancyTemplateController } from '../../src/domain/templates/vacancy-template.controller';
import { VacancyTemplateServiceInterface } from '../../src/domain/templates/interfaces/vacancy-template.service.interface';

// Real controllers, guard and (where scoping lives in the service) real services with fake
// repositories. Company A owns every resource; company B and the other person are the intruders.
describe('IDOR - tenant and owner isolation (e2e)', () => {
  let app: INestApplication;
  let auth: AuthHelper;

  const companyA = faker.string.uuid();
  const companyB = faker.string.uuid();
  const draftId = faker.string.uuid();
  const publishedId = faker.string.uuid();
  const templateId = faker.string.uuid();
  const competenceId = faker.string.uuid();
  const rowId = faker.string.uuid();

  const vacancies: Record<string, { id: string; company_id: string; status: string }> = {
    [draftId]: { id: draftId, company_id: companyA, status: 'draft' },
    [publishedId]: { id: publishedId, company_id: companyA, status: 'published' },
  };
  const vacancyRepo = {
    findCompanyId: jest.fn(async (id: string) => vacancies[id]?.company_id ?? null),
    findOne: jest.fn(async (id: string) => vacancies[id] ?? null),
    findAll: jest.fn(async () => []),
    create: jest.fn(async (dto: object) => ({ id: faker.string.uuid(), ...dto })),
    update: jest.fn(async (id: string) => vacancies[id]),
    delete: jest.fn(async () => undefined),
    countByFilters: jest.fn(async () => 0),
  };
  const bulkStub = { bulkCreate: jest.fn(async () => []) };
  const stepRepo = { ...bulkStub, findByVacancyId: jest.fn(async () => []), update: jest.fn() };
  const matchRepo = { findAll: jest.fn(async (): Promise<unknown[]> => []) };
  const applicationModel = { findAll: jest.fn(async (): Promise<unknown[]> => []) };
  const vacancyModel = {
    findByPk: jest.fn(async (id: string) => vacancies[id] ?? null),
  };
  const applications = { findAll: jest.fn(), count: jest.fn(), create: jest.fn() };
  const persons = {
    update: jest.fn(),
    remove: jest.fn(),
    addCompetence: jest.fn(),
    removeCompetence: jest.fn(),
    addWorkExperience: jest.fn(),
    removeWorkExperience: jest.fn(),
    addEducation: jest.fn(),
    removeEducation: jest.fn(),
    findMatchingVacancies: jest.fn(),
  };
  const competences = {
    findAll: jest.fn(async () => []),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const templates = {
    findAll: jest.fn(async () => []),
    findOne: jest.fn(async (id: string) =>
      id === templateId ? { id: templateId, company_id: companyA } : null,
    ),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    findByCompany: jest.fn(async () => []),
    findDefault: jest.fn(async () => null),
    setAsDefault: jest.fn(),
  };

  beforeAll(async () => {
    const stub = {};
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret', signOptions: { expiresIn: '1h' } })],
      controllers: [
        VacancyController,
        VacancyApplicationController,
        MatchingController,
        ApplicationController,
        PersonController,
        CompetenceController,
        VacancyTemplateController,
      ],
      providers: [
        authGuardProvider,
        {
          provide: getConnectionToken(),
          useValue: { transaction: (work: (t: unknown) => unknown) => work({}) },
        },
        { provide: VacancyServiceInterface, useClass: VacancyService },
        { provide: VacancyApplicationServiceInterface, useClass: VacancyApplicationService },
        { provide: VacancyRepository, useValue: vacancyRepo },
        { provide: VacancyBenefitRepository, useValue: bulkStub },
        { provide: VacancyRequirementRepository, useValue: bulkStub },
        { provide: VacancyResponsibilityRepository, useValue: bulkStub },
        { provide: VacancyStepRepository, useValue: stepRepo },
        MatchingService,
        { provide: MATCH_ENGINE, useValue: new TsMatchEngine() },
        { provide: CandidateVacancyMatchRepository, useValue: matchRepo },
        { provide: getModelToken(Vacancy), useValue: vacancyModel },
        { provide: getModelToken(Person), useValue: stub },
        { provide: getModelToken(Application), useValue: applicationModel },
        { provide: getModelToken(PersonCompetence), useValue: stub },
        { provide: getModelToken(PersonExperience), useValue: stub },
        { provide: getModelToken(PersonFormation), useValue: stub },
        { provide: ApplicationServiceInterface, useValue: applications },
        { provide: PersonServiceInterface, useValue: persons },
        { provide: CompetenceServiceInterface, useValue: competences },
        { provide: VacancyTemplateServiceInterface, useValue: templates },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, errorHttpStatusCode: 422 }));
    await app.init();
    auth = new AuthHelper(app);
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  type Method = 'get' | 'post' | 'put' | 'delete';
  const call = async (method: Method, url: string, user: TestUser, body?: object) => {
    // Real tokens carry no account type claim, so the suite signs them without one.
    const { request: req } = auth.authenticatedRequest(method, url, {
      ...user,
      type: undefined as never,
    });
    return body ? req.send(body) : req;
  };

  const owner = () => auth.createCompanyUser(companyA);
  const rival = () => auth.createCompanyUser(companyB);
  const person = () => auth.createPersonUser();

  describe('company B against company A vacancies', () => {
    const routes: Array<[string, Method, string, object | undefined]> = [
      ['read', 'get', `/vacancies/${draftId}`, undefined],
      ['best-candidates', 'get', `/vacancies/${draftId}/best-candidates`, undefined],
      ['best-candidate', 'get', `/vacancies/${draftId}/best-candidate`, undefined],
      ['update', 'put', `/vacancies/${draftId}`, { title: 'hijacked' }],
      ['delete', 'delete', `/vacancies/${draftId}`, undefined],
      ['publish', 'post', `/vacancies/${draftId}/publish`, undefined],
      ['close', 'post', `/vacancies/${draftId}/close`, undefined],
      ['reorder steps', 'put', '/vacancies/reorder', { vacancyId: draftId, stepIds: [] }],
      ['applications', 'get', `/vacancies/${draftId}/applications`, undefined],
      ['stats', 'get', `/vacancies/${draftId}/stats`, undefined],
      ['matching list', 'get', `/matching/vacancy/${draftId}`, undefined],
      ['matching best', 'get', `/matching/vacancy/${draftId}/best`, undefined],
    ];

    it.each(routes)(
      '%s answers 404 for the rival and 200 or 204 for the owner',
      async (_n, m, url, body) => {
        const intruder = await call(m, url, rival(), body);
        expect(intruder.status).toBe(404);
        expect(vacancyRepo.update).not.toHaveBeenCalled();
        expect(vacancyRepo.delete).not.toHaveBeenCalled();
        expect(stepRepo.update).not.toHaveBeenCalled();
        expect(matchRepo.findAll).not.toHaveBeenCalled();
        expect(applications.findAll).not.toHaveBeenCalled();

        applications.findAll.mockResolvedValue({ data: [], meta: {} });
        applications.count.mockResolvedValue(0);
        const legit = await call(m, url, owner(), body);
        expect([200, 201, 204]).toContain(legit.status);
      },
    );

    it('the ranking of the owner carries the application status of each candidate', async () => {
      const ranked = { id: 'm-1', personId: 'p-1', vacancyId: draftId, matchScore: 90 };
      matchRepo.findAll.mockResolvedValueOnce([{ ...ranked, toJSON: () => ranked }]);
      applicationModel.findAll.mockResolvedValueOnce([{ applicantId: 'p-1', status: 'interview' }]);

      const res = await call('get', `/vacancies/${draftId}/best-candidates`, owner());

      expect(res.status).toBe(200);
      expect(res.body[0]).toMatchObject({ personId: 'p-1', applicationStatus: 'interview' });
    });

    it('the vacancy list of a company is filtered by the token company', async () => {
      await call('get', `/vacancies?companyId=${companyA}`, rival());

      expect(vacancyRepo.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: companyB }),
        { page: 1, limit: 30 },
      );
    });

    it('creating a vacancy ignores a companyId in the body', async () => {
      const body = {
        title: 't',
        description: 'd',
        companyId: companyA,
        location: 'l',
        salaryMin: 1,
        salaryMax: 2,
        currency: 'BRL',
        type: 'full_time',
        area: 'a',
        workMode: 'remote',
        contract: 'clt',
        level: 'mid',
        benefits: [],
        steps: [],
        requirements: [],
        responsibilities: [],
        publicationDate: '2026-01-01',
        expirationDate: '2026-02-01',
      };

      const res = await call('post', '/vacancies', rival(), body);

      expect(res.status).toBe(201);
      expect(vacancyRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: companyB }),
        {},
      );
    });
  });

  describe('a person against vacancies', () => {
    it('reads a published vacancy so that the apply flow keeps working', async () => {
      const res = await call('get', `/vacancies/${publishedId}`, person());

      expect(res.status).toBe(200);
    });

    it('cannot read an unpublished vacancy', async () => {
      const res = await call('get', `/vacancies/${draftId}`, person());

      expect(res.status).toBe(404);
    });

    it.each([
      ['best-candidates', 'get', `/vacancies/${publishedId}/best-candidates`],
      ['matching list', 'get', `/matching/vacancy/${publishedId}`],
      ['applications', 'get', `/vacancies/${publishedId}/applications`],
    ] as const)('cannot read %s', async (_n, m, url) => {
      const res = await call(m, url, person());

      expect(res.status).toBe(404);
    });

    it.each([
      ['update', 'put', `/vacancies/${publishedId}`],
      ['delete', 'delete', `/vacancies/${publishedId}`],
      ['publish', 'post', `/vacancies/${publishedId}/publish`],
      ['create', 'post', '/vacancies'],
    ] as const)('gets 403 on %s', async (_n, m, url) => {
      const res = await call(m, url, person(), { title: 't' });

      expect(res.status).toBe(403);
    });

    it('lists only published vacancies', async () => {
      await call('get', '/vacancies', person());

      expect(vacancyRepo.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'published' }),
        { page: 1, limit: 30 },
      );
    });
  });

  describe('person X against person Y', () => {
    const x = () => auth.createPersonUser();
    const yId = faker.string.uuid();

    it.each([
      ['update', 'put', (id: string) => `/persons/${id}`, { name: 'x' }],
      ['delete', 'delete', (id: string) => `/persons/${id}`, undefined],
      [
        'add competence',
        'post',
        (id: string) => `/persons/${id}/competences`,
        { competenceId, level: 'advanced' },
      ],
      [
        'remove competence',
        'delete',
        (id: string) => `/persons/${id}/competences/${competenceId}`,
        undefined,
      ],
      ['add work experience', 'post', (id: string) => `/persons/${id}/work-experiences`, {}],
      [
        'remove work experience',
        'delete',
        (id: string) => `/persons/${id}/work-experiences/${rowId}`,
        undefined,
      ],
      ['add education', 'post', (id: string) => `/persons/${id}/education`, {}],
      [
        'remove education',
        'delete',
        (id: string) => `/persons/${id}/education/${rowId}`,
        undefined,
      ],
      ['matching vacancies', 'get', (id: string) => `/persons/${id}/matching-vacancies`, undefined],
      ['matches', 'get', (id: string) => `/matching/person/${id}`, undefined],
    ] as const)('%s: 403 for another person, success for the owner', async (_n, m, url, body) => {
      const user = x();
      const intruder = await call(m, url(yId), user, body as object | undefined);
      expect(intruder.status).toBe(403);
      Object.values(persons).forEach((fn) => expect(fn).not.toHaveBeenCalled());

      Object.values(persons).forEach((fn) => fn.mockResolvedValue({}));
      const legit = await call(m, url(user.profileId!), user, body as object | undefined);
      expect([200, 201, 204]).toContain(legit.status);
    });

    it('a company account gets 403 on a person profile', async () => {
      const res = await call('delete', `/persons/${yId}/competences/${competenceId}`, owner());

      expect(res.status).toBe(403);
      expect(persons.removeCompetence).not.toHaveBeenCalled();
    });

    it('applying: another applicantId or a company token gets 403, the applicant gets 201', async () => {
      const user = x();
      const body = { applicantId: yId, vacancyId: publishedId };
      expect((await call('post', '/applications', user, body)).status).toBe(403);
      expect((await call('post', '/applications', owner(), body)).status).toBe(403);
      expect(applications.create).not.toHaveBeenCalled();

      applications.create.mockResolvedValue({ id: rowId });
      const own = { applicantId: user.profileId, vacancyId: publishedId };
      expect((await call('post', '/applications', user, own)).status).toBe(201);
    });

    it('calculating a match for another person needs the owner company of the vacancy', async () => {
      const user = x();
      const url = (p: string) => `/matching/calculate/${p}/${draftId}`;

      expect((await call('post', url(yId), user)).status).toBe(404);
    });
  });

  describe('global competences', () => {
    it.each([
      ['POST', 'post', '/competences', { name: 'Go' }],
      ['PUT', 'put', `/competences/${competenceId}`, { name: 'Go' }],
      ['DELETE', 'delete', `/competences/${competenceId}`, undefined],
    ] as const)('%s is 403 for persons and allowed for companies', async (_n, m, url, body) => {
      expect((await call(m, url, person(), body)).status).toBe(403);
      expect(competences.create).not.toHaveBeenCalled();
      expect(competences.update).not.toHaveBeenCalled();
      expect(competences.remove).not.toHaveBeenCalled();

      competences.create.mockResolvedValue({ id: competenceId });
      competences.update.mockResolvedValue({ id: competenceId });
      expect([200, 201, 204]).toContain((await call(m, url, owner(), body)).status);
    });

    it('reads stay open to persons', async () => {
      expect((await call('get', '/competences', person())).status).toBe(200);
    });
  });

  describe('vacancy templates', () => {
    it.each([
      ['show', 'get', `/vacancy-templates/${templateId}`],
      ['update', 'put', `/vacancy-templates/${templateId}`],
      ['delete', 'delete', `/vacancy-templates/${templateId}`],
      ['set default', 'put', `/vacancy-templates/${templateId}/set-default`],
      ['by company', 'get', `/vacancy-templates/company/${companyA}`],
      ['company default', 'get', `/vacancy-templates/company/${companyA}/default`],
    ] as const)('%s: 404 for company B, success for the owner', async (_n, m, url) => {
      expect((await call(m, url, rival(), {})).status).toBe(404);
      expect(templates.update).not.toHaveBeenCalled();
      expect(templates.remove).not.toHaveBeenCalled();
      expect(templates.setAsDefault).not.toHaveBeenCalled();
      expect(templates.findByCompany).not.toHaveBeenCalled();

      templates.update.mockResolvedValue({});
      templates.setAsDefault.mockResolvedValue({});
      expect([200, 204]).toContain((await call(m, url, owner(), {})).status);
    });

    it('creating a template takes the company from the token', async () => {
      templates.create.mockResolvedValue({});

      await call('post', '/vacancy-templates', rival(), { name: 'n', companyId: companyA });

      expect(templates.create).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: companyB }),
      );
    });
  });

  describe('companyid header', () => {
    it('is rejected with 403 when it does not match the token company', async () => {
      const { request: req } = auth.authenticatedRequest('get', '/vacancies', {
        ...rival(),
        type: undefined as never,
      });

      const res = await req.set('companyid', companyA);

      expect(res.status).toBe(403);
      expect(vacancyRepo.findAll).not.toHaveBeenCalled();
    });
  });
});
