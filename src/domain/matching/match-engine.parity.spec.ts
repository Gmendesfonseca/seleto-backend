import { existsSync } from 'fs';
import { DateTime } from 'luxon';
import { DegreeType } from '../persons/person-formation.model';
import { defaultNativeAddonPath, loadNativeAddon, RustMatchEngine } from './match-engine';
import { MatchScore, ScoringPerson, ScoringVacancy, scoreMatch } from './match-scoring';

/**
 * TS and Rust must agree on every score, breakdown entry and count. The Rust half needs
 * `npm run build:native`; CI sets REQUIRE_NATIVE_ADDON=1 so a missing addon fails there.
 */
const addonPath = defaultNativeAddonPath();
const addonPresent = existsSync(addonPath);
if (!addonPresent && process.env.REQUIRE_NATIVE_ADDON === '1') {
  throw new Error(`REQUIRE_NATIVE_ADDON=1 but ${addonPath} does not exist`);
}
const suite = addonPresent ? describe : describe.skip;

const NOW = DateTime.fromISO('2026-11-28T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_MS = 365 * DAY_MS;

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRandom(seed: number) {
  const next = mulberry32(seed);
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)];
  const chance = (p: number) => next() < p;
  return { next, int, pick, chance };
}

type Random = ReturnType<typeof makeRandom>;

const LEVELS = ['entry', 'junior', 'mid', 'senior', 'lead'];
const PROFICIENCIES = ['beginner', 'intermediate', 'advanced', 'expert'];
const PRIORITIES = ['required', 'preferred', 'nice_to_have'];
const DEGREES = Object.values(DegreeType);
const UNICODE_IDS = [
  'ünï-çødé-日本語',
  '😀-emoji-🚀',
  'ﬁ-ligature',
  'á-combining',
  'ID WITH SPACES',
];

function competenceId(random: Random, pool: string[]): string {
  if (random.chance(0.03)) return random.pick(UNICODE_IDS);
  if (random.chance(0.01)) return 'x'.repeat(random.int(2_000, 6_000));
  return random.pick(pool);
}

function randomYears(random: Random): number | null | undefined {
  const roll = random.next();
  if (roll < 0.15) return null;
  if (roll < 0.2) return undefined;
  if (roll < 0.28) return 0;
  if (roll < 0.35) return random.int(1, 40) / 4;
  return random.int(1, 15);
}

function randomDateValue(random: Random, ms: number): unknown {
  const roll = random.next();
  if (roll < 0.7) return new Date(ms);
  if (roll < 0.8) return new Date(ms).toISOString();
  if (roll < 0.9) return DateTime.fromMillis(ms);
  if (roll < 0.95) return new Date(Number.NaN);
  return 'not a date';
}

function randomVacancy(random: Random, pool: string[]): ScoringVacancy {
  const requirementCount = random.chance(0.12) ? 0 : random.int(1, 9);
  const requirements = Array.from({ length: requirementCount }, () => ({
    competence_id: competenceId(random, pool),
    priority: (random.chance(0.02) ? 'bogus' : random.pick(PRIORITIES)) as never,
    minimum_years_experience: random.chance(0.3)
      ? random.pick([null, undefined, 0])
      : random.chance(0.15)
        ? random.int(1, 20) / 2
        : random.int(1, 10),
  }));
  return {
    level: random.chance(0.1)
      ? random.pick([null, undefined, 'unmapped-level', 'SENIOR', ''])
      : random.pick(LEVELS),
    work_mode: random.pick(['remote', 'onsite', 'hybrid', null, undefined]),
    location: random.pick(['Sao Paulo', null, 'x'.repeat(500)]),
    salaryMin: random.pick([
      null,
      undefined,
      0,
      5000,
      '0.00',
      '3500.50',
      NaN,
    ] as unknown[]) as never,
    salaryMax: random.pick([null, undefined, 0, 9000, '0.00', ''] as unknown[]) as never,
    requirements,
  };
}

function randomPerson(random: Random, vacancy: ScoringVacancy, pool: string[]): ScoringPerson {
  const competences = Array.from({ length: random.int(0, 10) }, () => ({
    competence_id: random.chance(0.6)
      ? competenceId(random, vacancy.requirements.map((r) => r.competence_id).concat(pool))
      : competenceId(random, pool),
    proficiency_level: (random.chance(0.02) ? 'wizard' : random.pick(PROFICIENCIES)) as never,
    years_of_experience: randomYears(random),
  }));

  const experiences = Array.from({ length: random.int(0, 4) }, () => {
    const startMs = NOW.toMillis() - random.int(-60, 12_000) * DAY_MS - random.int(0, DAY_MS);
    const ended = random.chance(0.6);
    const endMs = startMs + random.int(-300, 6_000) * DAY_MS + random.int(0, DAY_MS);
    return {
      startDate: random.chance(0.04)
        ? random.pick([null, undefined, 0, ''])
        : randomDateValue(random, startMs),
      endDate: ended ? randomDateValue(random, endMs) : random.pick([null, undefined, 0, '']),
    };
  });

  const formations = Array.from({ length: random.int(0, 3) }, () =>
    random.chance(0.4) ? {} : { degree: random.pick([...DEGREES, null, undefined]) },
  );
  return { competences, experiences, formations };
}

/** Experiences whose summed length is exactly, one millisecond under or over a level's requirement. */
function boundaryPersons(): { vacancy: ScoringVacancy; person: ScoringPerson }[] {
  const cases: { vacancy: ScoringVacancy; person: ScoringPerson }[] = [];
  for (const [level, years] of [
    ['junior', 1],
    ['mid', 3],
    ['senior', 5],
    ['lead', 8],
  ] as const) {
    for (const deltaMs of [-1, 0, 1, YEAR_MS * 0.2 * years, YEAR_MS * 0.2 * years + 1]) {
      const spanMs = years * YEAR_MS + deltaMs;
      cases.push({
        vacancy: { level, requirements: [] },
        person: {
          competences: [],
          experiences: [{ startDate: new Date(NOW.toMillis() - spanMs), endDate: null }],
          formations: [],
        },
      });
      cases.push({
        vacancy: { level, requirements: [] },
        person: {
          competences: [],
          experiences: [
            {
              startDate: new Date(NOW.toMillis() - spanMs - 10 * DAY_MS),
              endDate: new Date(NOW.toMillis() - 10 * DAY_MS),
            },
          ],
          formations: [],
        },
      });
    }
  }
  return cases;
}

const FIELDS = [
  'competence_match',
  'experience_match',
  'education_match',
  'location_match',
  'salary_match',
] as const;

/** Object.is on every number: NaN equals NaN and -0 differs from 0. */
function differences(ts: MatchScore, rust: MatchScore): string[] {
  const out: string[] = [];
  const check = (label: string, a: number, b: number) => {
    if (!Object.is(a, b)) out.push(`${label}: ts=${a} rust=${b}`);
  };
  check('matchScore', ts.matchScore, rust.matchScore);
  for (const field of FIELDS) check(field, ts.scoreBreakdown[field], rust.scoreBreakdown[field]);
  check('matched', ts.matchedCompetencesCount, rust.matchedCompetencesCount);
  check('required', ts.requiredCompetencesCount, rust.requiredCompetencesCount);
  check('total', ts.totalCompetencesCount, rust.totalCompetencesCount);
  const keys = Object.keys(rust.scoreBreakdown).sort().join();
  if (keys !== [...FIELDS].sort().join()) out.push(`breakdown keys: ${keys}`);
  return out;
}

suite('scoring parity: ts scoreMatch vs rust scoreBatch', () => {
  const engine = () => new RustMatchEngine(loadNativeAddon(addonPath));

  it('agrees on 12,000 seeded random vacancy and person pairs', () => {
    const random = makeRandom(20261202);
    const rust = engine();
    const pool = Array.from({ length: 30 }, (_, i) => `competence-${i}`);
    const problems: string[] = [];
    let pairs = 0;

    for (let v = 0; v < 60; v++) {
      const vacancy = randomVacancy(random, pool);
      const persons = Array.from({ length: 200 }, () => randomPerson(random, vacancy, pool));
      const rustScores = rust.scoreBatch(vacancy, persons, NOW);
      expect(rustScores).toHaveLength(persons.length);
      persons.forEach((person, index) => {
        pairs++;
        const diff = differences(scoreMatch(person, vacancy, NOW), rustScores[index]);
        if (diff.length) problems.push(`vacancy ${v} person ${index}: ${diff.join('; ')}`);
      });
    }

    expect(pairs).toBe(12_000);
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it('agrees at the experience boundaries of every level', () => {
    const rust = engine();
    const problems: string[] = [];
    for (const { vacancy, person } of boundaryPersons()) {
      const [rustScore] = rust.scoreBatch(vacancy, [person], NOW);
      const diff = differences(scoreMatch(person, vacancy, NOW), rustScore);
      if (diff.length) problems.push(`${vacancy.level}: ${diff.join('; ')}`);
    }
    expect(problems).toEqual([]);
  });

  it('agrees on the degenerate inputs', () => {
    const rust = engine();
    const bare: ScoringPerson = { competences: [], experiences: [], formations: [] };
    const vacancies: ScoringVacancy[] = [
      { requirements: [] },
      { level: 'senior', requirements: [] },
      {
        level: 'mid',
        requirements: [
          { competence_id: 'a', priority: 'required' as never, minimum_years_experience: 0 },
          { competence_id: 'b', priority: 'preferred' as never, minimum_years_experience: null },
        ],
      },
      {
        level: 'lead',
        work_mode: 'remote',
        salaryMin: '0.00' as never,
        requirements: [
          { competence_id: 'a', priority: 'nice_to_have' as never, minimum_years_experience: 3 },
        ],
      },
    ];
    const persons: ScoringPerson[] = [
      bare,
      {
        competences: [
          { competence_id: 'a', proficiency_level: 'expert' as never, years_of_experience: 0 },
          { competence_id: 'a', proficiency_level: 'beginner' as never, years_of_experience: 1 },
        ],
        experiences: [
          { startDate: null, endDate: new Date(NOW.toMillis()) },
          { startDate: new Date(NOW.toMillis()), endDate: new Date(NOW.toMillis() - YEAR_MS) },
        ],
        formations: [{ degree: DegreeType.MASTER }, {}],
      },
      {
        competences: [
          { competence_id: 'b', proficiency_level: 'advanced' as never, years_of_experience: null },
        ],
        experiences: [{ startDate: new Date(NOW.toMillis() + YEAR_MS), endDate: null }],
        formations: [{ degree: DegreeType.CERTIFICATE }],
      },
    ];
    for (const vacancy of vacancies) {
      const rustScores = rust.scoreBatch(vacancy, persons, NOW);
      persons.forEach((person, index) => {
        expect(differences(scoreMatch(person, vacancy, NOW), rustScores[index])).toEqual([]);
      });
    }
  });

  it('returns an empty list for an empty batch', () => {
    expect(engine().scoreBatch({ requirements: [] }, [], NOW)).toEqual([]);
  });
});

describe('parity harness', () => {
  it('reports a difference when one number is off by one ulp', () => {
    const base: MatchScore = {
      matchScore: 81.5,
      scoreBreakdown: {
        competence_match: 100,
        experience_match: 50,
        education_match: 60,
        location_match: 100,
        salary_match: 100,
      },
      matchedCompetencesCount: 0,
      requiredCompetencesCount: 0,
      totalCompetencesCount: 0,
    };
    expect(differences(base, base)).toEqual([]);
    expect(differences(base, { ...base, matchScore: 81.50000000000001 })).toHaveLength(1);
    expect(differences({ ...base, matchScore: 0 }, { ...base, matchScore: -0 })).toHaveLength(1);
  });
});
