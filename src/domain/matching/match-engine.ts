import { Logger } from '@nestjs/common';
import { existsSync } from 'fs';
import { join } from 'path';
import { DateTime } from 'luxon';
import {
  MatchScore,
  ScoringPerson,
  ScoringVacancy,
  scoreMatch,
  toEpochMillis,
} from './match-scoring';

export const MATCH_ENGINE = Symbol('MATCH_ENGINE');

export type MatchEngineName = 'ts' | 'rust';

export interface MatchEngine {
  readonly name: MatchEngineName;
  /** Scores every person against the vacancy, returning the results in the same order. */
  scoreBatch(vacancy: ScoringVacancy, persons: ScoringPerson[], now: DateTime): MatchScore[];
}

export class TsMatchEngine implements MatchEngine {
  readonly name = 'ts';

  scoreBatch(vacancy: ScoringVacancy, persons: ScoringPerson[], now: DateTime): MatchScore[] {
    return persons.map((person) => scoreMatch(person, vacancy, now));
  }
}

interface NativeVacancy {
  level?: string;
  workMode?: string;
  hasSalaryRange: boolean;
  requirements: {
    competenceId: string;
    priority: string;
    minimumYearsExperience?: number;
  }[];
}

interface NativePerson {
  competences: {
    competenceId: string;
    proficiencyLevel: string;
    yearsOfExperience?: number;
  }[];
  experiences: { startMs?: number; endMs?: number }[];
  formations: { degreeType?: string }[];
}

export interface NativeAddon {
  scoreBatch(vacancy: NativeVacancy, persons: NativePerson[], nowMs: number): MatchScore[];
}

export function toNativeBatch(
  vacancy: ScoringVacancy,
  persons: ScoringPerson[],
): { vacancy: NativeVacancy; persons: NativePerson[] } {
  return {
    vacancy: {
      level: vacancy.level ?? undefined,
      workMode: vacancy.work_mode ?? undefined,
      hasSalaryRange: Boolean(vacancy.salaryMin || vacancy.salaryMax),
      requirements: vacancy.requirements.map((requirement) => ({
        competenceId: requirement.competence_id,
        priority: requirement.priority,
        minimumYearsExperience: requirement.minimum_years_experience ?? undefined,
      })),
    },
    persons: persons.map((person) => ({
      competences: person.competences.map((competence) => ({
        competenceId: competence.competence_id,
        proficiencyLevel: competence.proficiency_level,
        yearsOfExperience: competence.years_of_experience ?? undefined,
      })),
      experiences: person.experiences.map((experience) => ({
        startMs: toEpochMillis(experience.startDate) ?? undefined,
        endMs: toEpochMillis(experience.endDate) ?? undefined,
      })),
      formations: person.formations.map((formation) => ({
        degreeType: formation.degree_type ?? undefined,
      })),
    })),
  };
}

export class RustMatchEngine implements MatchEngine {
  readonly name = 'rust';

  constructor(private readonly addon: NativeAddon) {}

  scoreBatch(vacancy: ScoringVacancy, persons: ScoringPerson[], now: DateTime): MatchScore[] {
    const batch = toNativeBatch(vacancy, persons);
    return this.addon.scoreBatch(batch.vacancy, batch.persons, now.toMillis());
  }
}

/** Where `npm run build:native` leaves the addon; `MATCHING_NATIVE_PATH` overrides it. */
export function defaultNativeAddonPath(): string {
  return (
    process.env.MATCHING_NATIVE_PATH ??
    join(__dirname, '..', '..', '..', 'native', 'matching', 'matching.node')
  );
}

export function loadNativeAddon(path: string = defaultNativeAddonPath()): NativeAddon {
  if (!existsSync(path)) {
    throw new Error(
      `MATCHING_ENGINE=rust but the native addon is missing at ${path}. Build it with "npm run build:native" or set MATCHING_ENGINE=ts.`,
    );
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(path) as NativeAddon;
  } catch (error) {
    throw new Error(
      `MATCHING_ENGINE=rust but the native addon at ${path} failed to load: ${(error as Error).message}`,
    );
  }
}

export function createMatchEngine(
  name: string | undefined,
  loadAddon: () => NativeAddon = loadNativeAddon,
): MatchEngine {
  const logger = new Logger('MatchEngine');
  switch (name ?? 'ts') {
    case 'ts':
      logger.log('Match scoring engine: ts');
      return new TsMatchEngine();
    case 'rust':
      logger.log('Match scoring engine: rust');
      return new RustMatchEngine(loadAddon());
    default:
      throw new Error(`MATCHING_ENGINE must be "ts" or "rust", got "${name}"`);
  }
}
