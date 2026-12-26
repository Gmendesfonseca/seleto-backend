import { Injectable, Logger, Inject, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { MatchingServiceInterface } from './interfaces/matching.service.interface';
import { CandidateVacancyMatchRepository } from './interfaces/candidate-vacancy-match.repository.interface';
import {
  CandidateVacancyMatch,
  RankedCandidateMatch,
} from './interfaces/candidate-vacancy-match.interface';
import { assertOwner } from 'src/shared/utils/ownership';
import { VacancyStatus } from '../vacancies/vacancy.model';
import { Person } from '../persons/person.model';
import { Vacancy } from '../vacancies/vacancy.model';
import { PersonCompetence } from '../persons/person-competence.model';
import { VacancyCompetenceRequirement } from '../competences/vacancy-competence-requirement.model';
import { PersonExperience } from '../persons/person-experience.model';
import { PersonFormation } from '../persons/person-formation.model';
import { Application } from '../applications/application.model';
import { Transaction } from 'sequelize';
import { DateTime } from 'luxon';
import { ScoringPerson, ScoringVacancy, toScoringVacancy } from './match-scoring';
import { assertVacancyBelongsTo } from '../vacancies/vacancy-ownership';
import { MATCH_ENGINE, MatchEngine } from './match-engine';

const RECALCULATION_CHUNK_SIZE = 1000;

@Injectable()
export class MatchingService implements MatchingServiceInterface {
  private readonly logger = new Logger(MatchingService.name);

  constructor(
    @Inject(CandidateVacancyMatchRepository)
    private readonly repository: CandidateVacancyMatchRepository,
    @InjectModel(Person)
    private readonly personModel: typeof Person,
    @InjectModel(Vacancy)
    private readonly vacancyModel: typeof Vacancy,
    @InjectModel(Application)
    private readonly applicationModel: typeof Application,
    @InjectModel(PersonCompetence)
    private readonly personCompetenceModel: typeof PersonCompetence,
    @InjectModel(PersonExperience)
    private readonly personExperienceModel: typeof PersonExperience,
    @InjectModel(PersonFormation)
    private readonly personFormationModel: typeof PersonFormation,
    @Inject(MATCH_ENGINE)
    private readonly engine: MatchEngine,
  ) {}

  async recalculateForVacancy(vacancyId: string, transaction?: Transaction): Promise<void> {
    const scoringVacancy = await this.loadScoringVacancy(vacancyId, transaction);

    const applications = await this.applicationModel.findAll({
      where: { vacancyId },
      attributes: ['applicantId'],
      raw: true,
      transaction,
    });
    const personIds = [...new Set(applications.map((application) => application.applicantId))];

    const now = DateTime.now();
    for (let i = 0; i < personIds.length; i += RECALCULATION_CHUNK_SIZE) {
      const chunk = personIds.slice(i, i + RECALCULATION_CHUNK_SIZE);
      const persons = await this.loadScoringPersons(chunk, transaction);
      const calculatedAt = new Date();
      const personIdsInOrder = [...persons.keys()];
      const scores = this.engine.scoreBatch(scoringVacancy, [...persons.values()], now);
      const rows = personIdsInOrder.map((personId, index) => ({
        personId,
        vacancyId,
        ...scores[index],
        calculatedAt,
      }));
      await this.repository.bulkUpsert(rows, transaction);
    }
  }

  private async loadScoringVacancy(
    vacancyId: string,
    transaction?: Transaction,
  ): Promise<ScoringVacancy> {
    const vacancy = await this.vacancyModel.findByPk(vacancyId, {
      include: [{ model: VacancyCompetenceRequirement, as: 'competence_requirements' }],
      transaction,
    });
    if (!vacancy) {
      throw new NotFoundException(`Vacancy with id ${vacancyId} not found`);
    }
    return toScoringVacancy(vacancy);
  }

  private async loadScoringPersons(
    personIds: string[],
    transaction?: Transaction,
  ): Promise<Map<string, ScoringPerson>> {
    const [persons, competences, experiences, formations] = await Promise.all([
      this.personModel.findAll({
        where: { id: personIds },
        attributes: ['id'],
        raw: true,
        transaction,
      }),
      this.personCompetenceModel.findAll({
        where: { person_id: personIds },
        attributes: ['person_id', 'competence_id', 'proficiency_level', 'years_of_experience'],
        raw: true,
        transaction,
      }),
      this.personExperienceModel.findAll({
        where: { personId: personIds },
        attributes: ['personId', 'startDate', 'endDate'],
        raw: true,
        transaction,
      }),
      this.personFormationModel.findAll({
        where: { personId: personIds },
        attributes: ['personId', 'degree'],
        raw: true,
        transaction,
      }),
    ]);

    const result = new Map<string, ScoringPerson>(
      persons.map((person) => [person.id, { competences: [], experiences: [], formations: [] }]),
    );
    for (const row of competences) result.get(row.person_id)?.competences.push(row);
    for (const row of experiences) result.get(row.personId)?.experiences.push(row);
    for (const row of formations) result.get(row.personId)?.formations.push({ degree: row.degree });
    return result;
  }

  async assertVacancyOwnedBy(vacancyId: string, companyId: string | null): Promise<void> {
    const findCompanyId = async (id: string) => {
      const vacancy = await this.vacancyModel.findByPk(id, { attributes: ['id', 'company_id'] });
      return vacancy?.company_id ?? null;
    };
    await assertVacancyBelongsTo({ findCompanyId }, vacancyId, companyId);
  }

  async hasApplicationFrom(personId: string, companyId: string): Promise<boolean> {
    const count = await this.applicationModel.count({
      where: { applicantId: personId },
      include: [this.ownedVacancy(companyId)],
    });
    return count > 0;
  }

  async applicantIdsOf(companyId: string): Promise<string[]> {
    const applications = await this.applicationModel.findAll({
      attributes: ['applicantId'],
      include: [this.ownedVacancy(companyId)],
      raw: true,
    });
    return [...new Set(applications.map((application) => application.applicantId))];
  }

  private ownedVacancy(companyId: string) {
    return {
      model: this.vacancyModel,
      attributes: [],
      where: { company_id: companyId },
      required: true,
    };
  }

  // The person scores themself only where they could see the vacancy; a company only its applicants.
  async assertCanCalculate(
    personId: string,
    vacancyId: string,
    caller: { profileId?: string; companyId: string | null },
  ): Promise<void> {
    if (caller.profileId !== personId) {
      await this.assertVacancyOwnedBy(vacancyId, caller.companyId);
      if (!(await this.hasApplicationFrom(personId, caller.companyId!))) {
        throw new ForbiddenException('This person has not applied to your vacancies');
      }
      return;
    }
    const vacancy = await this.vacancyModel.findByPk(vacancyId, { attributes: ['id', 'status'] });
    if (vacancy?.status === VacancyStatus.PUBLISHED) return;
    const applied = await this.applicationModel.count({
      where: { applicantId: personId, vacancyId },
    });
    if (!applied) {
      throw new NotFoundException('Vacancy not found');
    }
  }

  async assertMatchAccessible(
    matchId: string,
    caller: { profileId?: string; companyId: string | null },
  ): Promise<void> {
    const match = await this.repository.findOne(matchId);
    if (match && caller.profileId === match.personId) return;
    const vacancy =
      match && (await this.vacancyModel.findByPk(match.vacancyId, { attributes: ['company_id'] }));
    assertOwner(vacancy?.company_id, caller.companyId, 'Match');
  }

  async calculateMatch(personId: string, vacancyId: string): Promise<CandidateVacancyMatch> {
    this.logger.debug('MatchingService.calculateMatch: Called');

    const person = (await this.loadScoringPersons([personId])).get(personId);
    if (!person) {
      throw new NotFoundException(`Person with id ${personId} not found`);
    }
    const vacancy = await this.loadScoringVacancy(vacancyId);
    const [score] = this.engine.scoreBatch(vacancy, [person], DateTime.now());

    return this.repository.upsert({ personId, vacancyId, ...score, calculatedAt: new Date() });
  }

  async recalculateMatch(matchId: string): Promise<CandidateVacancyMatch> {
    this.logger.debug('MatchingService.recalculateMatch: Called');
    const match = await this.repository.findOne(matchId);
    if (!match) {
      throw new NotFoundException(`Match with id ${matchId} not found`);
    }
    return this.calculateMatch(match.personId, match.vacancyId);
  }

  async findMatchesForVacancy(
    vacancyId: string,
    minScore?: number,
    limit: number = 50,
  ): Promise<CandidateVacancyMatch[]> {
    this.logger.debug('MatchingService.findMatchesForVacancy: Called');
    return this.repository.findAll({
      vacancyId,
      minScore: minScore ?? 0,
      limit,
    });
  }

  async findRankedMatchesForVacancy(
    vacancyId: string,
    minScore?: number,
    limit: number = 50,
  ): Promise<RankedCandidateMatch[]> {
    this.logger.debug('MatchingService.findRankedMatchesForVacancy: Called');
    const matches = await this.repository.findAll({
      vacancyId,
      minScore: minScore ?? 0,
      limit,
      withNames: true,
    });
    if (matches.length === 0) {
      return [];
    }
    const applications = await this.applicationModel.findAll({
      where: { vacancyId, applicantId: matches.map((match) => match.personId) },
      attributes: ['applicantId', 'status'],
      raw: true,
    });
    const statusByPerson = new Map(
      applications.map((application) => [application.applicantId, application.status as string]),
    );
    return matches.map((match) => {
      const { person, vacancy, ...plain } = match.toJSON() as CandidateVacancyMatch & {
        person?: { user?: { name?: string } | null } | null;
        vacancy?: { title?: string } | null;
      };
      return {
        ...plain,
        candidateName: person?.user?.name ?? null,
        vacancyTitle: vacancy?.title ?? null,
        applicationStatus: statusByPerson.get(plain.personId) ?? null,
      };
    });
  }

  async findMatchesForPerson(
    personId: string,
    minScore?: number,
    limit: number = 50,
  ): Promise<CandidateVacancyMatch[]> {
    this.logger.debug('MatchingService.findMatchesForPerson: Called');
    return this.repository.findAll({
      personId,
      minScore: minScore ?? 0,
      limit,
    });
  }

  async getBestMatchForVacancy(vacancyId: string): Promise<CandidateVacancyMatch | null> {
    this.logger.debug('MatchingService.getBestMatchForVacancy: Called');
    const matches = await this.findMatchesForVacancy(vacancyId, 0, 1);
    return matches.length > 0 ? matches[0] : null;
  }
}
