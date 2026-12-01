import { IsUUID, IsNumber, IsOptional, Min, Max } from 'class-validator';

export class CalculateMatchDto {
  @IsUUID()
  personId: string;

  @IsUUID()
  vacancyId: string;
}

export class FindMatchesDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  minScore?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  limit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  offset?: number;
}

export class ScoreBreakdownDto {
  competence_match: number;
  experience_match: number;
  education_match: number;
  location_match: number;
  salary_match: number;
}

export class RankedCandidateMatchDto {
  id: string;
  personId: string;
  vacancyId: string;
  matchScore: number;
  scoreBreakdown: ScoreBreakdownDto;
  matchedCompetencesCount: number;
  requiredCompetencesCount: number;
  totalCompetencesCount: number;
  calculatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
  /** Display name of the candidate; null when the person has no user record */
  candidateName: string | null;
  /** Title of the vacancy the match belongs to */
  vacancyTitle: string | null;
  /** Status of the candidate's application to this vacancy; null when there is none */
  applicationStatus: string | null;
}
