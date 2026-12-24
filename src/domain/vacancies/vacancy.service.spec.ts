import { NotFoundException } from '@nestjs/common';
import { VacancyService } from './vacancy.service';
import { VacancyStatus } from './interfaces/vacancy.interface';

describe('VacancyService tenant scoping', () => {
  const vacancyId = 'v-1';
  const ownerCompany = 'company-a';
  const otherCompany = 'company-b';
  let repository: Record<string, jest.Mock>;
  let stepRepository: Record<string, jest.Mock>;
  let matching: Record<string, jest.Mock>;
  let service: VacancyService;

  beforeEach(() => {
    repository = {
      findCompanyId: jest.fn().mockResolvedValue(ownerCompany),
      findOne: jest.fn().mockResolvedValue({ id: vacancyId, status: VacancyStatus.DRAFT }),
      update: jest.fn().mockResolvedValue({ id: vacancyId }),
      delete: jest.fn(),
    };
    stepRepository = {
      findByVacancyId: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
    };
    matching = {
      findMatchesForVacancy: jest.fn().mockResolvedValue([]),
      findRankedMatchesForVacancy: jest.fn().mockResolvedValue([]),
      getBestMatchForVacancy: jest.fn().mockResolvedValue(null),
    };
    service = new VacancyService(
      repository as never,
      {} as never,
      {} as never,
      {} as never,
      stepRepository as never,
      matching as never,
      {} as never,
    );
  });

  describe('findBestCandidates / findBestCandidate', () => {
    it('returns the matches of a vacancy owned by the company', async () => {
      await service.findBestCandidates(vacancyId, ownerCompany, 10, 5);

      expect(matching.findRankedMatchesForVacancy).toHaveBeenCalledWith(vacancyId, 10, 5);
    });

    it('answers 404 and never reads matches for another company vacancy', async () => {
      await expect(service.findBestCandidates(vacancyId, otherCompany)).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.findBestCandidate(vacancyId, otherCompany)).rejects.toThrow(
        NotFoundException,
      );
      expect(matching.findRankedMatchesForVacancy).not.toHaveBeenCalled();
      expect(matching.getBestMatchForVacancy).not.toHaveBeenCalled();
    });

    it('answers 404 when the caller has no company', async () => {
      await expect(service.findBestCandidates(vacancyId, null)).rejects.toThrow(NotFoundException);
    });
  });

  describe('findOne', () => {
    it('returns an owned vacancy', async () => {
      await expect(service.findOne(vacancyId, ownerCompany)).resolves.toEqual(
        expect.objectContaining({ id: vacancyId }),
      );
    });

    it('answers 404 for another company vacancy without loading it', async () => {
      await expect(service.findOne(vacancyId, otherCompany)).rejects.toThrow(NotFoundException);
      expect(repository.findOne).not.toHaveBeenCalled();
    });
  });

  describe('findPublishedOne (person-readable path)', () => {
    it('returns a published vacancy', async () => {
      repository.findOne.mockResolvedValue({ id: vacancyId, status: VacancyStatus.PUBLISHED });

      await expect(service.findPublishedOne(vacancyId)).resolves.toEqual(
        expect.objectContaining({ id: vacancyId }),
      );
    });

    it.each([VacancyStatus.DRAFT, VacancyStatus.PAUSED, VacancyStatus.CLOSED])(
      'answers 404 for a %s vacancy',
      async (status) => {
        repository.findOne.mockResolvedValue({ id: vacancyId, status });

        await expect(service.findPublishedOne(vacancyId)).rejects.toThrow(NotFoundException);
      },
    );

    it('answers 404 for a missing vacancy', async () => {
      repository.findOne.mockResolvedValue(null);

      await expect(service.findPublishedOne(vacancyId)).rejects.toThrow(NotFoundException);
    });
  });

  describe('mutations', () => {
    it('updates, publishes and closes an owned vacancy', async () => {
      await service.update(vacancyId, ownerCompany, { title: 'x' });
      await service.publishVacancy(vacancyId, ownerCompany);
      await service.closeVacancy(vacancyId, ownerCompany);

      expect(repository.update).toHaveBeenCalledTimes(3);
    });

    it('answers 404 and writes nothing for another company vacancy', async () => {
      await expect(service.update(vacancyId, otherCompany, { title: 'x' })).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.publishVacancy(vacancyId, otherCompany)).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.closeVacancy(vacancyId, otherCompany)).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.remove(vacancyId, otherCompany)).rejects.toThrow(NotFoundException);
      await expect(service.reorderSteps(vacancyId, otherCompany, ['s1'])).rejects.toThrow(
        NotFoundException,
      );
      expect(repository.update).not.toHaveBeenCalled();
      expect(repository.delete).not.toHaveBeenCalled();
      expect(stepRepository.update).not.toHaveBeenCalled();
    });
  });
});

describe('VacancyService.create', () => {
  const tx = {};
  const dto = { title: 't', benefits: ['b'], steps: ['s-1'] } as never;

  function build(stepFailure?: Error) {
    let outcome: Promise<unknown> | undefined;
    const sequelize = {
      transaction: (work: (t: unknown) => Promise<unknown>) => (outcome = work(tx)),
    };
    const repository = { create: jest.fn().mockResolvedValue({ id: 'v-1' }) };
    const children = () => ({ bulkCreate: jest.fn().mockResolvedValue([]) });
    const [benefits, requirements, responsibilities, steps] = [
      children(),
      children(),
      children(),
      children(),
    ];
    if (stepFailure) steps.bulkCreate.mockRejectedValue(stepFailure);
    const service = new VacancyService(
      repository as never,
      benefits as never,
      requirements as never,
      responsibilities as never,
      steps as never,
      {} as never,
      sequelize as never,
    );
    const writes = [benefits, requirements, responsibilities, steps].map((r) => r.bulkCreate);
    return { service, repository, writes, outcome: () => outcome };
  }

  it('writes the vacancy and every child in one transaction', async () => {
    const { service, repository, writes } = build();

    await service.create(dto);

    expect(repository.create).toHaveBeenCalledWith(expect.anything(), tx);
    for (const write of writes) expect(write).toHaveBeenCalledWith(expect.anything(), tx);
  });

  it('fails the whole transaction when a child cannot be written', async () => {
    const { service, outcome } = build(new Error('unknown step'));

    await expect(service.create(dto)).rejects.toThrow('unknown step');
    await expect(outcome()).rejects.toThrow('unknown step');
  });
});
