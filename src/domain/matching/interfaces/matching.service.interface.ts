import { Transaction } from 'sequelize';
import { CandidateVacancyMatch, RankedCandidateMatch } from './candidate-vacancy-match.interface';

export abstract class MatchingServiceInterface {
  abstract assertVacancyOwnedBy(vacancyId: string, companyId: string | null): Promise<void>;
  abstract calculateMatch(personId: string, vacancyId: string): Promise<CandidateVacancyMatch>;
  abstract recalculateForVacancy(vacancyId: string, transaction?: Transaction): Promise<void>;
  abstract recalculateMatch(matchId: string): Promise<CandidateVacancyMatch>;
  abstract findMatchesForVacancy(
    vacancyId: string,
    minScore?: number,
    limit?: number,
  ): Promise<CandidateVacancyMatch[]>;
  abstract findRankedMatchesForVacancy(
    vacancyId: string,
    minScore?: number,
    limit?: number,
  ): Promise<RankedCandidateMatch[]>;
  abstract findMatchesForPerson(
    personId: string,
    minScore?: number,
    limit?: number,
  ): Promise<CandidateVacancyMatch[]>;
  abstract getBestMatchForVacancy(vacancyId: string): Promise<CandidateVacancyMatch | null>;
}
