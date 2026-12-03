import { DateTime } from 'luxon';
import { DegreeType } from '../persons/person-formation.model';
import { ProficiencyLevel } from '../persons/person-competence.model';
import { RequirementPriority } from '../competences/vacancy-competence-requirement.model';

export const MATCH_WEIGHTS = {
  COMPETENCE: 40,
  EXPERIENCE: 25,
  EDUCATION: 15,
  LOCATION: 10,
  SALARY: 10,
} as const;

const PROFICIENCY_SCORES: Record<ProficiencyLevel, number> = {
  [ProficiencyLevel.BEGINNER]: 25,
  [ProficiencyLevel.INTERMEDIATE]: 50,
  [ProficiencyLevel.ADVANCED]: 75,
  [ProficiencyLevel.EXPERT]: 100,
};

const PRIORITY_WEIGHTS: Record<RequirementPriority, number> = {
  [RequirementPriority.REQUIRED]: 3,
  [RequirementPriority.PREFERRED]: 2,
  [RequirementPriority.NICE_TO_HAVE]: 1,
};

const LEVEL_EXPERIENCE_YEARS: Record<string, number> = {
  entry: 0,
  junior: 1,
  mid: 3,
  senior: 5,
  lead: 8,
};

export interface ScoringRequirement {
  competence_id: string;
  priority: RequirementPriority;
  minimum_years_experience?: number | null;
}

export interface ScoringVacancy {
  level?: string | null;
  work_mode?: string | null;
  location?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  requirements: ScoringRequirement[];
}

export interface ScoringPerson {
  competences: {
    competence_id: string;
    proficiency_level: ProficiencyLevel;
    years_of_experience?: number | null;
  }[];
  experiences: { startDate?: unknown; endDate?: unknown }[];
  formations: { degree?: DegreeType | null }[];
}

export interface MatchScore {
  matchScore: number;
  scoreBreakdown: {
    competence_match: number;
    experience_match: number;
    education_match: number;
    location_match: number;
    salary_match: number;
  };
  matchedCompetencesCount: number;
  requiredCompetencesCount: number;
  totalCompetencesCount: number;
}

function toDateTime(value: unknown): DateTime | null {
  if (!value) return null;
  if (DateTime.isDateTime(value)) return value;
  const jsDate = value instanceof Date ? value : new Date(value as string);
  if (Number.isNaN(jsDate.getTime())) return null;
  return DateTime.fromJSDate(jsDate);
}

/** The instant `toDateTime` would read from the value, as epoch milliseconds. */
export function toEpochMillis(value: unknown): number | null {
  return toDateTime(value)?.toMillis() ?? null;
}

function scoreCompetences(person: ScoringPerson, requirements: ScoringRequirement[]) {
  if (requirements.length === 0) {
    return { score: 100, matchedCount: 0, requiredCount: 0, totalCount: 0 };
  }

  const byCompetence = new Map(person.competences.map((pc) => [pc.competence_id, pc]));
  let totalWeightedScore = 0;
  let totalPossibleScore = 0;
  let matchedCount = 0;
  const requiredCount = requirements.filter(
    (req) => req.priority === RequirementPriority.REQUIRED,
  ).length;

  for (const requirement of requirements) {
    const priorityWeight = PRIORITY_WEIGHTS[requirement.priority];
    totalPossibleScore += priorityWeight * 100;

    const personComp = byCompetence.get(requirement.competence_id);
    if (personComp) {
      matchedCount++;
      const proficiencyScore = PROFICIENCY_SCORES[personComp.proficiency_level];

      let experienceMultiplier = 1;
      if (requirement.minimum_years_experience && personComp.years_of_experience) {
        if (personComp.years_of_experience < requirement.minimum_years_experience) {
          experienceMultiplier =
            personComp.years_of_experience / requirement.minimum_years_experience;
        }
      }
      totalWeightedScore += priorityWeight * proficiencyScore * experienceMultiplier;
    }
  }

  const score = totalPossibleScore > 0 ? (totalWeightedScore / totalPossibleScore) * 100 : 0;
  return {
    score: Math.round(score * 100) / 100,
    matchedCount,
    requiredCount,
    totalCount: requirements.length,
  };
}

function scoreExperience(person: ScoringPerson, vacancy: ScoringVacancy, now: DateTime): number {
  if (person.experiences.length === 0) {
    return 50;
  }

  let totalYears = 0;
  for (const exp of person.experiences) {
    const start = toDateTime(exp.startDate);
    const end = toDateTime(exp.endDate) ?? now;
    if (!start || !end) continue;

    const years = (end.toMillis() - start.toMillis()) / (1000 * 60 * 60 * 24 * 365);
    if (!Number.isNaN(years) && years > 0) totalYears += years;
  }

  const requiredYears = LEVEL_EXPERIENCE_YEARS[vacancy.level as string] ?? 0;
  if (requiredYears === 0) {
    return totalYears > 0 ? 100 : 50;
  }

  let result: number;
  if (totalYears >= requiredYears) {
    const overQualificationPenalty = Math.min((totalYears - requiredYears) / requiredYears, 0.2);
    result = Math.max(70, 100 - overQualificationPenalty * 30);
  } else {
    result = Math.max(0, (totalYears / requiredYears) * 100);
  }
  return Number.isNaN(result) ? 0 : result;
}

function scoreEducation(person: ScoringPerson): number {
  if (person.formations.length === 0) {
    return 60;
  }
  const hasHigherEducation = person.formations.some(
    (f) =>
      f.degree === DegreeType.BACHELOR ||
      f.degree === DegreeType.MASTER ||
      f.degree === DegreeType.DOCTORATE,
  );
  return hasHigherEducation ? 100 : 75;
}

function scoreLocation(vacancy: ScoringVacancy): number {
  if (vacancy.work_mode === 'remote') {
    return 100;
  }
  return 70;
}

function scoreSalary(vacancy: ScoringVacancy): number {
  if (!vacancy.salaryMin && !vacancy.salaryMax) {
    return 100;
  }
  return 80;
}

/** Pure scoring shared by the single and the batch match computation. `now` closes open-ended experiences. */
export function scoreMatch(
  person: ScoringPerson,
  vacancy: ScoringVacancy,
  now: DateTime = DateTime.now(),
): MatchScore {
  const competence = scoreCompetences(person, vacancy.requirements);
  const experience = scoreExperience(person, vacancy, now);
  const education = scoreEducation(person);
  const location = scoreLocation(vacancy);
  const salary = scoreSalary(vacancy);

  const matchScore =
    (competence.score * MATCH_WEIGHTS.COMPETENCE +
      experience * MATCH_WEIGHTS.EXPERIENCE +
      education * MATCH_WEIGHTS.EDUCATION +
      location * MATCH_WEIGHTS.LOCATION +
      salary * MATCH_WEIGHTS.SALARY) /
    100;

  return {
    matchScore: Math.round(matchScore * 100) / 100,
    scoreBreakdown: {
      competence_match: competence.score,
      experience_match: experience,
      education_match: education,
      location_match: location,
      salary_match: salary,
    },
    matchedCompetencesCount: competence.matchedCount,
    requiredCompetencesCount: competence.requiredCount,
    totalCompetencesCount: competence.totalCount,
  };
}

export function toScoringVacancy(vacancy: {
  level?: string | null;
  work_mode?: string | null;
  location?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  competence_requirements?: ScoringRequirement[];
}): ScoringVacancy {
  return {
    level: vacancy.level,
    work_mode: vacancy.work_mode,
    location: vacancy.location,
    salaryMin: vacancy.salaryMin,
    salaryMax: vacancy.salaryMax,
    requirements: vacancy.competence_requirements ?? [],
  };
}
