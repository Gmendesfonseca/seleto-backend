import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { CandidateVacancyMatch } from '../candidate-vacancy-match.model';
import { CandidateVacancyMatchRepository } from '../interfaces/candidate-vacancy-match.repository.interface';
import { CandidateVacancyMatchFilters } from '../interfaces/candidate-vacancy-match.interface';
import { Person } from '../../persons/person.model';
import { User } from '../../users/user.model';
import { Vacancy } from '../../vacancies/vacancy.model';
import { WhereOptions, Op, Transaction } from 'sequelize';

@Injectable()
export class CandidateVacancyMatchSequelizeRepository implements CandidateVacancyMatchRepository {
  private readonly logger = new Logger(CandidateVacancyMatchSequelizeRepository.name);

  constructor(
    @InjectModel(CandidateVacancyMatch)
    private readonly model: typeof CandidateVacancyMatch,
  ) {}

  async findAll(filters?: CandidateVacancyMatchFilters): Promise<CandidateVacancyMatch[]> {
    this.logger.debug('CandidateVacancyMatchSequelizeRepository.findAll: Called');
    const where: WhereOptions<CandidateVacancyMatch> = {};

    if (filters?.personId) {
      where.personId = filters.personId;
    }

    if (filters?.vacancyId) {
      where.vacancyId = filters.vacancyId;
    }

    if (filters?.minScore !== undefined) {
      where.matchScore = { [Op.gte]: filters.minScore };
    }

    return this.model.findAll({
      where,
      limit: filters?.limit,
      offset: filters?.offset,
      order: [['match_score', 'DESC']],
      // Only the display name is joined: no email, phone or other personal data
      include: filters?.withNames
        ? [
            { model: Person, attributes: ['id'], include: [{ model: User, attributes: ['name'] }] },
            { model: Vacancy, attributes: ['id', 'title'] },
          ]
        : undefined,
    });
  }

  async findOne(id: string): Promise<CandidateVacancyMatch | null> {
    this.logger.debug('CandidateVacancyMatchSequelizeRepository.findOne: Called');
    return this.model.findByPk(id);
  }

  async findByPersonAndVacancy(
    personId: string,
    vacancyId: string,
  ): Promise<CandidateVacancyMatch | null> {
    this.logger.debug('CandidateVacancyMatchSequelizeRepository.findByPersonAndVacancy: Called');
    return this.model.findOne({
      where: {
        personId: personId,
        vacancyId: vacancyId,
      },
    });
  }

  async delete(id: string): Promise<void> {
    this.logger.debug('CandidateVacancyMatchSequelizeRepository.delete: Called');
    await this.model.destroy({ where: { id } });
  }

  async bulkUpsert(
    rows: Partial<CandidateVacancyMatch>[],
    transaction?: Transaction,
  ): Promise<void> {
    if (rows.length === 0) return;
    await this.model.bulkCreate(rows as any[], {
      transaction,
      updateOnDuplicate: [
        'matchScore',
        'scoreBreakdown',
        'matchedCompetencesCount',
        'requiredCompetencesCount',
        'totalCompetencesCount',
        'calculatedAt',
        'updatedAt',
      ],
      conflictAttributes: ['personId', 'vacancyId'],
    });
  }

  async upsert(data: Partial<CandidateVacancyMatch>): Promise<CandidateVacancyMatch> {
    this.logger.debug('CandidateVacancyMatchSequelizeRepository.upsert: Called');

    // ON CONFLICT instead of find-then-write: two requests for the same pair must not collide.
    await this.bulkUpsert([data]);
    const stored = await this.findByPersonAndVacancy(data.personId!, data.vacancyId!);
    return stored!;
  }
}
