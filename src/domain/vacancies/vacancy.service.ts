import { FIRST_PAGE, Page, toPaginatedList } from 'src/shared/middleware/pagination/pagination';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  VacancyServiceInterface,
  CreateVacancyResult,
} from './interfaces/vacancy.service.interface';
import { VacancyRepository } from './interfaces/vacancy.repository.interface';
import { CreateVacancyDto, UpdateVacancyDto } from './dto/vacancy.dto';
import { VacancyFilters, VacancyStatus } from './interfaces/vacancy.interface';
import { Vacancy } from './vacancy.model';
import { PaginatedList } from 'src/shared/interfaces';
import { VacancyBenefitRepository } from './interfaces/vacancy-benefit.repository.interface';
import { VacancyRequirementRepository } from './interfaces/vacancy-requirement.repository.interface';
import { VacancyResponsibilityRepository } from './interfaces/vacancy-responsibility.repository.interface';
import { VacancyStepRepository } from './interfaces/vacancy-step.repository.interface';
import { MatchingService } from '../matching/matching.service';
import {
  CandidateVacancyMatch,
  RankedCandidateMatch,
} from '../matching/interfaces/candidate-vacancy-match.interface';
import { VacancyStep } from './vacancy-step.model';
import { DateTime } from 'luxon';
import { assertVacancyBelongsTo } from './vacancy-ownership';
import { InjectConnection } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';

@Injectable()
export class VacancyService implements VacancyServiceInterface {
  private readonly logger = new Logger(VacancyService.name);

  constructor(
    private readonly repository: VacancyRepository,
    private readonly benefitRepository: VacancyBenefitRepository,
    private readonly requirementRepository: VacancyRequirementRepository,
    private readonly responsibilityRepository: VacancyResponsibilityRepository,
    private readonly stepRepository: VacancyStepRepository,
    private readonly matchingService: MatchingService,
    @InjectConnection() private readonly sequelize: Sequelize,
  ) {}

  async findOne(id: string, companyId: string | null): Promise<Vacancy | null> {
    this.logger.debug('VacancyService.findOne: Called');
    await assertVacancyBelongsTo(this.repository, id, companyId);
    return this.repository.findOne(id);
  }

  async findPublishedOne(id: string): Promise<Vacancy> {
    this.logger.debug('VacancyService.findPublishedOne: Called');
    const vacancy = await this.repository.findOne(id);
    if (!vacancy || vacancy.status !== VacancyStatus.PUBLISHED) {
      throw new NotFoundException('Vacancy not found');
    }
    return vacancy;
  }

  async findAll(
    filters?: VacancyFilters,
    page: Page = FIRST_PAGE,
  ): Promise<PaginatedList<Vacancy>> {
    this.logger.debug('VacancyService.findAll: Called');
    const [models, total] = await Promise.all([
      this.repository.findAll(filters, page),
      this.repository.countByFilters(filters),
    ]);
    return toPaginatedList(models, total, page);
  }

  async create({
    benefits,
    responsibilities,
    requirements,
    steps,
    ...dto
  }: CreateVacancyDto): Promise<CreateVacancyResult> {
    this.logger.debug('VacancyService.create: Called');

    // A vacancy without its benefits or steps must never be visible: all rows commit or none.
    const { model, benefitModels, responsibilityModels, requirementModels, stepModels } =
      await this.sequelize.transaction(async (transaction) => {
        const model = await this.repository.create(dto, transaction);

        const benefitModels = await this.benefitRepository.bulkCreate(
          benefits?.map((benefit) => ({ benefit, vacancyId: model.id })) || [],
          transaction,
        );
        const responsibilityModels = await this.responsibilityRepository.bulkCreate(
          responsibilities?.map((responsibility) => ({ responsibility, vacancyId: model.id })) ||
            [],
          transaction,
        );
        const requirementModels = await this.requirementRepository.bulkCreate(
          requirements?.map((requirement) => ({ requirement, vacancyId: model.id })) || [],
          transaction,
        );
        const stepModels = await this.stepRepository.bulkCreate(
          steps?.map((step, index) => ({ stepId: step, vacancyId: model.id, order: index })) || [],
          transaction,
        );

        return { model, benefitModels, responsibilityModels, requirementModels, stepModels };
      });

    return {
      company_id: model.company_id,
      contract: model.contract,
      currency: model.currency,
      description: model.description,
      id: model.id,
      level: model.level,
      location: model.location,
      salary_max: model.salaryMax,
      salary_min: model.salaryMin,
      title: model.title,
      type: model.type,
      work_mode: model.work_mode,
      publication_date: model.publicationDate,
      expiration_date: model.expirationDate,
      status: model.status,
      created_at: model.createdAt,
      updated_at: model.updatedAt,
      benefits: benefitModels.map((b) => b.benefit),
      responsibilities: responsibilityModels.map((r) => r.responsibility),
      requirements: requirementModels.map((r) => r.requirement),
      steps: stepModels,
    };
  }

  async update(
    id: string,
    companyId: string | null,
    updateVacancyDto: UpdateVacancyDto,
  ): Promise<Vacancy> {
    this.logger.debug('VacancyService.update: Called');
    await assertVacancyBelongsTo(this.repository, id, companyId);
    const vacancy = await this.repository.findOne(id);
    if (!vacancy) {
      throw new NotFoundException(`Vacancy with id ${id} not found`);
    }
    return this.repository.update(id, updateVacancyDto);
  }

  async remove(id: string, companyId: string | null): Promise<void> {
    this.logger.debug('VacancyService.remove: Called');
    await assertVacancyBelongsTo(this.repository, id, companyId);
    const vacancy = await this.repository.findOne(id);
    if (!vacancy) {
      throw new NotFoundException(`Vacancy with id ${id} not found`);
    }
    await this.repository.delete(id);
  }

  async findByCompany(companyId: string): Promise<Vacancy[]> {
    this.logger.debug('VacancyService.findByCompany: Called');
    return this.repository.findByCompany(companyId);
  }

  async findPublished(page: Page = FIRST_PAGE): Promise<PaginatedList<Vacancy>> {
    this.logger.debug('VacancyService.findPublished: Called');
    return this.findAll({ status: VacancyStatus.PUBLISHED }, page);
  }

  async publishVacancy(id: string, companyId: string | null): Promise<Vacancy> {
    this.logger.debug('VacancyService.publishVacancy: Called');
    return this.update(id, companyId, {
      status: VacancyStatus.PUBLISHED,
      publicationDate: DateTime.now(),
    });
  }

  async closeVacancy(id: string, companyId: string | null): Promise<Vacancy> {
    this.logger.debug('VacancyService.closeVacancy: Called');
    return this.update(id, companyId, {
      status: VacancyStatus.CLOSED,
      expirationDate: DateTime.now(),
    });
  }

  async findBestCandidates(
    vacancyId: string,
    companyId: string | null,
    minScore?: number,
    limit?: number,
  ): Promise<RankedCandidateMatch[]> {
    this.logger.debug('VacancyService.findBestCandidates: Called');
    await assertVacancyBelongsTo(this.repository, vacancyId, companyId);
    return this.matchingService.findRankedMatchesForVacancy(vacancyId, minScore, limit);
  }

  async findBestCandidate(
    vacancyId: string,
    companyId: string | null,
  ): Promise<CandidateVacancyMatch | null> {
    this.logger.debug('VacancyService.getBestCandidate: Called');
    await assertVacancyBelongsTo(this.repository, vacancyId, companyId);
    return this.matchingService.getBestMatchForVacancy(vacancyId);
  }

  async reorderSteps(
    vacancyId: string,
    companyId: string | null,
    stepIds: string[],
  ): Promise<VacancyStep[]> {
    this.logger.debug('VacancyService.reorderSteps: Called');
    await assertVacancyBelongsTo(this.repository, vacancyId, companyId);
    const steps = await this.stepRepository.findByVacancyId(vacancyId);
    const stepMap = new Map(steps.map((step) => [step.stepId, step]));

    const reorderedSteps: VacancyStep[] = [];
    for (let i = 0; i < stepIds.length; i++) {
      const stepId = stepIds[i];
      const step = stepMap.get(stepId);
      if (step) {
        step.order = i;
        await this.stepRepository.update(step.id, { order: i });
        reorderedSteps.push(step);
      }
    }
    return reorderedSteps;
  }
}
