import { DateTime } from 'luxon';
import {
  NativeAddon,
  RustMatchEngine,
  TsMatchEngine,
  createMatchEngine,
  loadNativeAddon,
} from './match-engine';
import { ScoringPerson, ScoringVacancy } from './match-scoring';

const vacancy: ScoringVacancy = { level: 'mid', requirements: [], salaryMin: 0, salaryMax: null };
const person: ScoringPerson = { competences: [], experiences: [], formations: [] };
const now = DateTime.fromISO('2026-11-28T12:00:00Z');

describe('createMatchEngine', () => {
  it('defaults to ts and never touches the addon', () => {
    const load = jest.fn();
    expect(createMatchEngine(undefined, load).name).toBe('ts');
    expect(createMatchEngine('ts', load)).toBeInstanceOf(TsMatchEngine);
    expect(load).not.toHaveBeenCalled();
  });

  it('builds the rust engine from the loaded addon', () => {
    const addon: NativeAddon = { scoreBatch: jest.fn(() => []) };
    const engine = createMatchEngine('rust', () => addon);
    expect(engine).toBeInstanceOf(RustMatchEngine);
    expect(engine.name).toBe('rust');
  });

  it('fails when rust is requested and the addon cannot load, without falling back to ts', () => {
    expect(() =>
      createMatchEngine('rust', () => {
        throw new Error('addon missing');
      }),
    ).toThrow('addon missing');
  });

  it('rejects an unknown engine name', () => {
    expect(() => createMatchEngine('wasm')).toThrow('MATCHING_ENGINE must be "ts" or "rust"');
  });
});

describe('loadNativeAddon', () => {
  it('names the missing file and the way out', () => {
    expect(() => loadNativeAddon('/nonexistent/matching.node')).toThrow(
      /MATCHING_ENGINE=rust but the native addon is missing at \/nonexistent\/matching\.node/,
    );
  });
});

describe('RustMatchEngine marshalling', () => {
  it('hands the addon one vacancy, every person in order and the clock in milliseconds', () => {
    const scoreBatch = jest.fn(() => []);
    const engine = new RustMatchEngine({ scoreBatch });
    engine.scoreBatch(
      {
        level: undefined,
        work_mode: 'remote',
        salaryMin: '0.00' as unknown as number,
        salaryMax: 0,
        requirements: [{ competence_id: 'ts', priority: 'required' as never }],
      },
      [
        {
          competences: [
            { competence_id: 'ts', proficiency_level: 'expert' as never, years_of_experience: 3 },
          ],
          experiences: [{ startDate: new Date('2020-01-01T00:00:00Z'), endDate: undefined }],
          formations: [{}],
        },
        person,
      ],
      now,
    );

    expect(scoreBatch).toHaveBeenCalledTimes(1);
    const [nativeVacancy, nativePersons, nowMs] = scoreBatch.mock.calls[0] as unknown as [
      Record<string, unknown>,
      Record<string, unknown>[],
      number,
    ];
    expect(nativeVacancy).toEqual({
      level: undefined,
      workMode: 'remote',
      hasSalaryRange: true,
      requirements: [
        { competenceId: 'ts', priority: 'required', minimumYearsExperience: undefined },
      ],
    });
    expect(nativePersons).toHaveLength(2);
    expect(nativePersons[0]).toEqual({
      competences: [{ competenceId: 'ts', proficiencyLevel: 'expert', yearsOfExperience: 3 }],
      experiences: [{ startMs: Date.parse('2020-01-01T00:00:00Z'), endMs: undefined }],
      formations: [{ degreeType: undefined }],
    });
    expect(nowMs).toBe(now.toMillis());
  });

  it('treats a zero or missing salary range as none', () => {
    const scoreBatch = jest.fn(() => []);
    new RustMatchEngine({ scoreBatch }).scoreBatch(vacancy, [person], now);
    const [nativeVacancy] = scoreBatch.mock.calls[0] as unknown as [{ hasSalaryRange: boolean }];
    expect(nativeVacancy.hasSalaryRange).toBe(false);
  });
});
