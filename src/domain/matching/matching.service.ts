import { Injectable, Logger, Inject, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { MatchingServiceInterface } from './interfaces/matching.service.interface';
import { CandidateVacancyMatchRepository } from './interfaces/candidate-vacancy-match.repository.interface';
import { CandidateVacancyMatch } from './interfaces/candidate-vacancy-match.interface';
import { Person } from '../persons/person.model';
import { Vacancy } from '../vacancies/vacancy.model';
import { PersonCompetence } from '../persons/person-competence.model';
import { VacancyCompetenceRequirement } from '../competences/vacancy-competence-requirement.model';
import { PersonExperience } from '../persons/person-experience.model';
import { PersonFormation } from '../persons/person-formation.model';
import { Application } from '../applications/application.model';
import { ScoringPerson, scoreMatch, toScoringVacancy } from './match-scoring';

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
  ) {}

  async recalculateForVacancy(vacancyId: string): Promise<void> {
    const applications = await this.applicationModel.findAll({
      where: { vacancyId },
      attributes: ['applicantId'],
    });
    for (const application of applications) {
      await this.calculateMatch(application.applicantId, vacancyId);
    }
  }

  async calculateMatch(personId: string, vacancyId: string): Promise<CandidateVacancyMatch> {
    this.logger.debug('MatchingService.calculateMatch: Called');

    // Fetch person with all related data
    const person = await this.personModel.findByPk(personId, {
      include: [
        { model: PersonCompetence, as: 'competences' },
        { model: PersonExperience, as: 'experiences' },
        { model: PersonFormation, as: 'formations' },
      ],
    });

    if (!person) {
      throw new NotFoundException(`Person with id ${personId} not found`);
    }

    // Fetch vacancy with all related data
    const vacancy = await this.vacancyModel.findByPk(vacancyId, {
      include: [{ model: VacancyCompetenceRequirement, as: 'competence_requirements' }],
    });

    if (!vacancy) {
      throw new NotFoundException(`Vacancy with id ${vacancyId} not found`);
    }

    const score = scoreMatch(
      {
        competences: person.competences || [],
        experiences: person.experiences || [],
        // PersonFormation has no `degree_type` attribute: the scorer only sees that formations exist
        formations: (person.formations || []) as ScoringPerson['formations'],
      },
      toScoringVacancy(vacancy),
    );

    const matchData: Partial<CandidateVacancyMatch> = {
      personId,
      vacancyId,
      ...score,
      calculatedAt: new Date(),
    };

    return this.repository.upsert(matchData);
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
