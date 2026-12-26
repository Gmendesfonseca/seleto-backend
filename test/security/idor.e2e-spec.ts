import { Test } from '@nestjs/testing';
import { INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/sequelize';
import { faker } from '@faker-js/faker';
import { AuthHelper, TestUser } from '../helpers/auth-helper';
import { authGuardProvider } from '../helpers/auth-guard.provider';
import { matchRoute, readInventory } from './route-inventory';
import { AddressController } from '../../src/domain/addresses/address.controller';
import { AddressServiceInterface } from '../../src/domain/addresses/interfaces/address.service.interface';
import { ApplicantController } from '../../src/domain/applications/application.controller';
import { CompanyController } from '../../src/domain/companies/company.controller';
import { CompanyServiceInterface } from '../../src/domain/companies/interfaces/company.service.interface';
import { VacancyCompetenceRequirementController } from '../../src/domain/vacancies/vacancy-competence-requirement.controller';
import { VacancyCompetenceRequirementServiceInterface } from '../../src/domain/vacancies/interfaces/vacancy-competence-requirement.service.interface';
import { DashboardController } from '../../src/domain/dashboard/dashboard.controller';
import { DashboardServiceInterface } from '../../src/domain/dashboard/interfaces/dashboard.service.interface';
import {
  ActivitiesController,
  RecruitmentController,
} from '../../src/domain/recruitment/recruitment.controller';
import { RecruitmentServiceInterface } from '../../src/domain/recruitment/interfaces/recruitment.service.interface';
import { PhoneController } from '../../src/domain/phones/phone.controller';
import { PhoneServiceInterface } from '../../src/domain/phones/interfaces/phone.service.interface';
import { ProcessTemplateController } from '../../src/domain/templates/process-template.controller';
import { ProcessTemplateServiceInterface } from '../../src/domain/templates/interfaces/process-template.service.interface';
import { StepController } from '../../src/domain/steps/step.controller';
import { StepService } from '../../src/domain/steps/interfaces/step.service.interface';
import { StepServiceImpl } from '../../src/domain/steps/step.service';
import { StepRepository } from '../../src/domain/steps/repositories/step.repository.interface';
import { UsersController } from '../../src/domain/users/users.controller';
import { UsersServiceInterface } from '../../src/domain/users/interfaces/user.service.interface';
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
  const userX = faker.string.uuid();
  const personX = faker.string.uuid();
  const userY = faker.string.uuid();
  const personY = faker.string.uuid();
  const matchId = faker.string.uuid();
  const applicationId = faker.string.uuid();

  const matchRepo = {
    findAll: jest.fn(async (): Promise<unknown[]> => []),
    findOne: jest.fn(async (id: string) =>
      id === matchId ? { id, personId: personX, vacancyId: publishedId } : null,
    ),
    upsert: jest.fn(async (data: object) => data),
  };
  // Person X applied to a vacancy of company A; nobody else applied anywhere.
  type CompanyInclude = { include: Array<{ where: { company_id: string } }> };
  const applicationModel = {
    findAll: jest.fn(
      async (options?: Partial<CompanyInclude>): Promise<unknown[]> =>
        options?.include?.[0].where.company_id === companyA ? [{ applicantId: personX }] : [],
    ),
    count: jest.fn(async (options: CompanyInclude & { where: { applicantId: string } }) =>
      options.where.applicantId === personX && options.include[0].where.company_id === companyA
        ? 1
        : 0,
    ),
  };
  const emptyRows = { findAll: jest.fn(async () => []) };
  const personModel = {
    findAll: jest.fn(async ({ where }: { where: { id: string[] } }) =>
      where.id.map((id) => ({ id })),
    ),
  };
  const vacancyModel = {
    findByPk: jest.fn(async (id: string) => vacancies[id] ?? null),
  };
  const application = {
    id: applicationId,
    applicantId: personX,
    vacancyId: publishedId,
    status: 'pending',
    vacancy: { company_id: companyA },
  };
  const applications = {
    findAll: jest.fn(),
    findOne: jest.fn(async (id: string) => (id === applicationId ? application : null)),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const persons = {
    create: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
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

  const users = {
    findAll: jest.fn(async () => ({ users: [], total: 0 })),
    findById: jest.fn(),
    activate: jest.fn(),
    requestEmailChange: jest.fn(),
    updateUsername: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const companies = {
    findAll: jest.fn(),
    findById: jest.fn(),
    findVacancies: jest.fn(),
    statistics: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    setActiveStatus: jest.fn(),
  };
  const ownedRows = () => ({
    findAll: jest.fn(),
    findOne: jest.fn(async (id: string) => (id === rowId ? { id, userId: userX } : null)),
    findByPerson: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    setPrimary: jest.fn(),
  });
  const phones = ownedRows();
  const addresses = ownedRows();
  const stepRows = {
    findAll: jest.fn(async () => []),
    countByFilters: jest.fn(async () => 0),
    findOne: jest.fn(async (id: string) => (id === rowId ? { id, company_id: companyA } : null)),
    findTemplateCompanyId: jest.fn(async (id: string) => (id === templateId ? companyA : null)),
    findByTemplateOrdered: jest.fn(async () => []),
    create: jest.fn(async (dto: object) => dto),
    update: jest.fn(async () => ({})),
    delete: jest.fn(async () => undefined),
  };
  const processTemplates = {
    findAll: jest.fn(),
    getDefaults: jest.fn(),
    findOne: jest.fn(async (id: string) =>
      id === templateId ? { id, company_id: companyA } : null,
    ),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    duplicate: jest.fn(),
  };
  const dashboard = {
    getStats: jest.fn(),
    getRecentApplications: jest.fn(),
    getTopVacancies: jest.fn(),
    getApplicationsByStatus: jest.fn(),
    getMonthlyApplications: jest.fn(),
  };
  const recruitment = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    getRecentActivities: jest.fn(),
  };
  const requirements = { list: jest.fn(), replace: jest.fn() };
  // The real service would check ownership against a database; the fake answers like it.
  const requirementsFor = (vacancyId: string, companyId: string | null) => {
    if (vacancies[vacancyId]?.company_id !== companyId) throw new NotFoundException();
    return [];
  };

  const inventory = readInventory();
  const calls: Array<{ route: string; caller: string; status: number }> = [];

  beforeAll(async () => {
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
        VacancyCompetenceRequirementController,
        ApplicantController,
        UsersController,
        CompanyController,
        PhoneController,
        AddressController,
        StepController,
        ProcessTemplateController,
        DashboardController,
        RecruitmentController,
        ActivitiesController,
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
        { provide: getModelToken(Person), useValue: personModel },
        { provide: getModelToken(Application), useValue: applicationModel },
        { provide: getModelToken(PersonCompetence), useValue: emptyRows },
        { provide: getModelToken(PersonExperience), useValue: emptyRows },
        { provide: getModelToken(PersonFormation), useValue: emptyRows },
        { provide: ApplicationServiceInterface, useValue: applications },
        { provide: PersonServiceInterface, useValue: persons },
        { provide: CompetenceServiceInterface, useValue: competences },
        { provide: VacancyTemplateServiceInterface, useValue: templates },
        { provide: VacancyCompetenceRequirementServiceInterface, useValue: requirements },
        { provide: UsersServiceInterface, useValue: users },
        { provide: CompanyServiceInterface, useValue: companies },
        { provide: PhoneServiceInterface, useValue: phones },
        { provide: AddressServiceInterface, useValue: addresses },
        { provide: StepService, useClass: StepServiceImpl },
        { provide: StepRepository, useValue: stepRows },
        { provide: ProcessTemplateServiceInterface, useValue: processTemplates },
        { provide: DashboardServiceInterface, useValue: dashboard },
        { provide: RecruitmentServiceInterface, useValue: recruitment },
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

  type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
  const call = async (method: Method, url: string, user: TestUser, body?: object) => {
    // Real tokens carry no account type claim, so the suite signs them without one.
    const { request: req } = auth.authenticatedRequest(method, url, {
      ...user,
      type: undefined as never,
    });
    const res = await (body ? req.send(body) : req);
    const route = matchRoute(inventory, method, url);
    if (route) {
      const caller = user.companyId ?? user.profileId ?? user.id;
      calls.push({ route, caller, status: res.status });
    }
    return res;
  };

  const owner = () => auth.createCompanyUser(companyA);
  const rival = () => auth.createCompanyUser(companyB);
  const person = () => auth.createPersonUser();
  const x = () => ({ ...auth.createPersonUser(), id: userX, profileId: personX });
  const y = () => ({ ...auth.createPersonUser(), id: userY, profileId: personY });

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
    const anyone = () => auth.createPersonUser();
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
      const user = anyone();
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
      const user = anyone();
      const body = { applicantId: yId, vacancyId: publishedId };
      expect((await call('post', '/applications', user, body)).status).toBe(403);
      expect((await call('post', '/applications', owner(), body)).status).toBe(403);
      expect(applications.create).not.toHaveBeenCalled();

      applications.create.mockResolvedValue({ id: rowId });
      const own = { applicantId: user.profileId, vacancyId: publishedId };
      expect((await call('post', '/applications', user, own)).status).toBe(201);
    });

    it('calculating a match for another person needs the owner company of the vacancy', async () => {
      const user = anyone();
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

  const serviceFns = () =>
    [
      users,
      companies,
      phones,
      addresses,
      applications,
      processTemplates,
      dashboard,
      recruitment,
    ].flatMap((service) =>
      Object.entries(service)
        .filter(([name]) => name !== 'findOne')
        .map(([, fn]) => fn as jest.Mock),
    );

  type Case = [string, Method, string, object | undefined, () => TestUser, () => TestUser, number];

  // [name, method, url, body, intruder, owner, status the intruder gets]
  const refusals: Case[] = [
    ['read user', 'get', `/users/${userX}`, undefined, y, x, 403],
    ['update user', 'put', `/users/${userX}`, { username: 'n' }, y, x, 403],
    ['delete user', 'delete', `/users/${userX}`, undefined, y, x, 403],
    [
      'change email',
      'post',
      `/users/${userX}/email`,
      { email: 'a@b.co', password: 'p' },
      y,
      x,
      403,
    ],
    ['change username', 'put', `/users/${userX}/username`, { username: 'n' }, y, x, 403],
    ['activate user', 'post', '/users', { id: userX, secret: 's' }, y, x, 403],
    ['create person', 'post', '/persons', { userId: userX, cpf: '1' }, y, x, 403],
    ['read person', 'get', `/persons/${personX}`, undefined, y, x, 403],
    ['read applicant', 'get', `/persons/${personX}`, undefined, rival, owner, 403],
    ['read company', 'get', `/companies/${companyA}`, undefined, rival, owner, 404],
    ['company vacancies', 'get', `/companies/${companyA}/vacancies`, undefined, rival, owner, 404],
    [
      'company statistics',
      'get',
      `/companies/${companyA}/statistics`,
      undefined,
      rival,
      owner,
      404,
    ],
    ['company addresses', 'get', `/companies/${companyA}/addresses`, undefined, rival, owner, 404],
    ['update company', 'put', `/companies/${companyA}`, { cnpj: '1' }, rival, owner, 404],
    ['delete company', 'delete', `/companies/${companyA}`, undefined, rival, owner, 404],
    [
      'company status',
      'put',
      `/companies/${companyA}/status`,
      { isActive: false },
      rival,
      owner,
      404,
    ],
    ['read application', 'get', `/applications/${applicationId}`, undefined, rival, owner, 404],
    ['read application as person', 'get', `/applications/${applicationId}`, undefined, y, x, 404],
    [
      'move application',
      'put',
      `/applications/${applicationId}`,
      { status: 'interview' },
      rival,
      owner,
      404,
    ],
    ['edit application', 'put', `/applications/${applicationId}`, { coverLetter: 'c' }, y, x, 404],
    ['delete application', 'delete', `/applications/${applicationId}`, undefined, y, x, 404],
    [
      'company deletes application',
      'delete',
      `/applications/${applicationId}`,
      undefined,
      owner,
      x,
      403,
    ],
    [
      'company edits resume',
      'put',
      `/applications/${applicationId}`,
      { resume: 'r' },
      owner,
      x,
      403,
    ],
    [
      'applicant approves',
      'put',
      `/applications/${applicationId}`,
      { status: 'approved' },
      x,
      owner,
      403,
    ],
    ['applicant list', 'get', `/applicants/${personX}/applications`, undefined, y, x, 403],
    [
      'read requirements',
      'get',
      `/vacancies/${draftId}/competence-requirements`,
      undefined,
      rival,
      owner,
      404,
    ],
    [
      'replace requirements',
      'put',
      `/vacancies/${draftId}/competence-requirements`,
      { requirements: [] },
      rival,
      owner,
      404,
    ],
    [
      'calculate match',
      'post',
      `/matching/calculate/${personX}/${draftId}`,
      undefined,
      rival,
      owner,
      404,
    ],
    [
      'calculate for a stranger',
      'post',
      `/matching/calculate/${personY}/${publishedId}`,
      undefined,
      owner,
      y,
      403,
    ],
    ['recalculate match', 'post', `/matching/recalculate/${matchId}`, undefined, rival, owner, 404],
    ['recalculate as person', 'post', `/matching/recalculate/${matchId}`, undefined, y, x, 404],
    ['create phone', 'post', '/phones', { userId: userX, number: '1' }, y, x, 403],
    ['read phone', 'get', `/phones/${rowId}`, undefined, y, x, 404],
    ['phones of user', 'get', `/phones/person/${userX}`, undefined, y, x, 403],
    ['update phone', 'put', `/phones/${rowId}`, { number: '2' }, y, x, 404],
    ['primary phone', 'patch', `/phones/${rowId}/set-primary`, {}, y, x, 404],
    ['delete phone', 'delete', `/phones/${rowId}`, undefined, y, x, 404],
    ['create address', 'post', '/addresses', { userId: userX }, y, x, 403],
    ['read address', 'get', `/addresses/${rowId}`, undefined, y, x, 404],
    ['update address', 'put', `/addresses/${rowId}`, { city: 'c' }, y, x, 404],
    ['primary address', 'patch', `/addresses/${rowId}/set-primary`, undefined, y, x, 404],
    ['delete address', 'delete', `/addresses/${rowId}`, undefined, y, x, 404],
    [
      'create company',
      'post',
      '/companies',
      { userId: 'owner-user', cnpj: '1' },
      rival,
      () => ({ ...owner(), id: 'owner-user' }),
      403,
    ],
    ['read step', 'get', `/steps/${rowId}`, undefined, rival, owner, 404],
    ['update step', 'put', `/steps/${rowId}`, { name: 'n' }, rival, owner, 404],
    ['delete step', 'delete', `/steps/${rowId}`, undefined, rival, owner, 404],
    ['step into template', 'post', '/steps', { name: 'n', templateId }, rival, owner, 404],
    [
      'read process template',
      'get',
      `/process-templates/${templateId}`,
      undefined,
      rival,
      owner,
      404,
    ],
    [
      'update process template',
      'put',
      `/process-templates/${templateId}`,
      { name: 'n' },
      rival,
      owner,
      404,
    ],
    [
      'delete process template',
      'delete',
      `/process-templates/${templateId}`,
      undefined,
      rival,
      owner,
      404,
    ],
    [
      'duplicate process template',
      'post',
      `/process-templates/${templateId}/duplicate`,
      {},
      rival,
      owner,
      404,
    ],
    ['create process template', 'post', '/process-templates', { name: 'n' }, x, owner, 403],
    ['create vacancy template', 'post', '/vacancy-templates', { name: 'n' }, x, owner, 403],
    ['dashboard stats', 'get', '/dashboard/stats', undefined, x, owner, 403],
    ['dashboard recent', 'get', '/dashboard/recent-applications', undefined, x, owner, 403],
    ['dashboard top', 'get', '/dashboard/top-vacancies', undefined, x, owner, 403],
    ['dashboard by status', 'get', '/dashboard/applications-by-status', undefined, x, owner, 403],
    ['dashboard monthly', 'get', '/dashboard/monthly-applications', undefined, x, owner, 403],
    ['recruitment list', 'get', '/recruitment-processes', undefined, x, owner, 403],
    ['recruitment process', 'get', `/recruitment-processes/${rowId}`, undefined, x, owner, 403],
    ['recent activities', 'get', '/activities/recent', undefined, x, owner, 403],
  ];

  it.each(refusals)(
    '%s is refused to the intruder and allowed to the owner',
    async (_n, m, url, body, intruder, legit, refused) => {
      requirements.list.mockImplementation(async (id, company) => requirementsFor(id, company));
      requirements.replace.mockImplementation(async (id, company) => requirementsFor(id, company));

      expect((await call(m, url, intruder(), body)).status).toBe(refused);
      serviceFns().forEach((fn) => expect(fn).not.toHaveBeenCalled());
      expect(matchRepo.upsert).not.toHaveBeenCalled();
      expect(stepRows.update).not.toHaveBeenCalled();
      expect(stepRows.delete).not.toHaveBeenCalled();
      expect(stepRows.create).not.toHaveBeenCalled();

      expect([200, 201, 204]).toContain((await call(m, url, legit(), body)).status);
    },
  );

  describe('lists answer with the caller data only', () => {
    it('users: the list is filtered to the caller', async () => {
      await call('get', `/users?email=other@b.co`, x());
      await call('get', '/users', y());

      expect(users.findAll).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: userX }));
      expect(users.findAll).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: userY }));
    });

    it('persons: a person gets themself, a company gets its applicants', async () => {
      await call('get', '/persons', x());
      await call('get', '/persons', owner());
      await call('get', '/persons', rival());

      expect(persons.findAll.mock.calls.map(([filters]) => filters.ids)).toEqual([
        [personX],
        [personX],
        [],
      ]);
    });

    it('companies: a company lists itself and a person is refused', async () => {
      await call('get', '/companies', owner());
      await call('get', '/companies', rival());

      expect(companies.findAll.mock.calls.map((args) => args[2])).toEqual([companyA, companyB]);
      expect((await call('get', '/companies', x())).status).toBe(403);
    });

    it('applications: the token overrides the filters', async () => {
      await call('get', `/applications?applicantId=${personX}`, y());
      await call('get', '/applications', rival());
      await call('get', `/applicants/${personX}/applications`, rival());

      expect(applications.findAll.mock.calls.map(([filters]) => filters)).toEqual([
        expect.objectContaining({ applicantId: personY }),
        expect.objectContaining({ companyId: companyB }),
        expect.objectContaining({ applicantId: personX, companyId: companyB }),
      ]);
    });

    it('phones and addresses: the userId filter is the caller', async () => {
      await call('get', `/phones?userId=${userX}`, y());
      await call('get', `/phones?userId=${userX}`, x());
      await call('get', `/addresses?userId=${userX}`, y());
      await call('get', `/addresses?userId=${userX}`, x());

      expect(phones.findAll.mock.calls.map(([filters]) => filters.userId)).toEqual([userY, userX]);
      expect(addresses.findAll.mock.calls.map(([filters]) => filters.userId)).toEqual([
        userY,
        userX,
      ]);
    });

    it('phone and address owner fields in an update body are ignored', async () => {
      await call('put', `/phones/${rowId}`, x(), { number: '2', userId: userY, id: matchId });
      await call('put', `/addresses/${rowId}`, x(), { city: 'c', userId: userY });
      await call('patch', `/phones/${rowId}/set-primary`, x(), { personId: userY });

      expect(phones.update).toHaveBeenCalledWith(rowId, { number: '2' });
      expect(addresses.update).toHaveBeenCalledWith(rowId, { city: 'c' });
      expect(phones.setPrimary).toHaveBeenCalledWith(rowId, userX);
    });

    it('a profile update cannot move the profile to another user', async () => {
      await call('put', `/persons/${personX}`, x(), { bio: 'b', user_id: userY, userId: userY });

      expect(persons.update).toHaveBeenCalledWith(personX, { bio: 'b' });
    });

    it('steps: lists and writes stay inside the company', async () => {
      await call('get', '/steps', owner());
      await call('get', '/steps', rival());
      await call('get', `/steps/template/${templateId}`, owner());
      await call('get', `/steps/template/${templateId}`, rival());
      await call('put', `/steps/${rowId}`, owner(), { name: 'n', company_id: companyB });

      expect(stepRows.findAll).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ companyId: companyB }),
        expect.anything(),
      );
      expect(stepRows.findByTemplateOrdered).toHaveBeenLastCalledWith(templateId, companyB);
      expect(stepRows.update).toHaveBeenCalledWith(rowId, { name: 'n' });
      expect((await call('get', '/steps', x())).status).toBe(403);
    });

    it('templates: lists and defaults take the company from the token', async () => {
      await call('get', '/process-templates', owner());
      await call('get', '/process-templates', rival());
      await call('get', '/process-templates/defaults', owner());
      await call('get', '/process-templates/defaults', rival());
      await call('get', '/vacancy-templates', owner());
      await call('get', '/vacancy-templates', rival());

      expect(processTemplates.getDefaults.mock.calls).toEqual([[companyA], [companyB]]);
      expect((await call('get', '/process-templates', x())).status).toBe(403);
      expect((await call('get', '/process-templates/defaults', x())).status).toBe(403);
      expect((await call('get', '/vacancy-templates', x())).status).toBe(403);
    });

    it('recruitment: a companyId query is replaced by the token company', async () => {
      await call('get', `/recruitment-processes?companyId=${companyA}`, rival());
      await call('get', `/activities/recent?companyId=${companyA}`, rival());

      expect(recruitment.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: companyB }),
      );
      expect(recruitment.getRecentActivities).toHaveBeenCalledWith(10, companyB);
    });

    it('a person cannot widen the vacancy list with a companyId query', async () => {
      await call('get', `/vacancies?companyId=${companyA}`, x());

      expect(vacancyRepo.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: undefined, status: 'published' }),
        { page: 1, limit: 30 },
      );
    });

    it('a person reads a published vacancy in its public view', async () => {
      await call('get', `/vacancies/${publishedId}`, x());

      expect(vacancyRepo.findOne).toHaveBeenCalledWith(publishedId, { publicView: true });
    });
  });

  describe('matching for persons', () => {
    it('cannot score an unpublished vacancy they did not apply to', async () => {
      const res = await call('post', `/matching/calculate/${personY}/${draftId}`, y());

      expect(res.status).toBe(404);
      expect(matchRepo.upsert).not.toHaveBeenCalled();
    });
  });

  // Keep last: it reads the calls recorded by every test above.
  it('every protected route of the inventory was called as intruder and as owner', () => {
    const missing = inventory.filter(({ route, accessClass }) => {
      const seen = calls.filter((entry) => entry.route === route);
      const succeeded = seen.filter(({ status }) => status < 300);
      const refused = seen.filter(({ status }) => status === 403 || status === 404);
      if (accessClass === 'owner' || accessClass === 'company') {
        return !succeeded.length || !refused.length;
      }
      if (accessClass === 'scoped') {
        return new Set(succeeded.map(({ caller }) => caller)).size < 2;
      }
      return false;
    });

    expect(missing.map(({ route }) => route)).toEqual([]);
  });
});
