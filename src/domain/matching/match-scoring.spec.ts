import { DateTime } from 'luxon';
import { DegreeType } from '../persons/person-formation.model';
import { ScoringPerson, ScoringVacancy, scoreMatch } from './match-scoring';

const vacancy: ScoringVacancy = { level: 'mid', requirements: [], salaryMin: 0, salaryMax: null };
const now = DateTime.fromISO('2026-11-28T12:00:00Z');

const educationOf = (formations: ScoringPerson['formations']) =>
  scoreMatch({ competences: [], experiences: [], formations }, vacancy, now).scoreBreakdown
    .education_match;

describe('scoreMatch education', () => {
  it.each([DegreeType.BACHELOR, DegreeType.MASTER, DegreeType.DOCTORATE])(
    'scores a %s formation as higher education',
    (degree) => {
      expect(educationOf([{ degree }])).toBe(100);
    },
  );

  it('scores higher education when any formation qualifies', () => {
    expect(educationOf([{ degree: DegreeType.CERTIFICATE }, { degree: DegreeType.MASTER }])).toBe(
      100,
    );
  });

  it.each(
    Object.values(DegreeType).filter(
      (d) => ![DegreeType.BACHELOR, DegreeType.MASTER, DegreeType.DOCTORATE].includes(d),
    ),
  )('scores a %s formation below higher education', (degree) => {
    expect(educationOf([{ degree }])).toBe(75);
  });

  it('scores a formation without a degree and no formation at all', () => {
    expect(educationOf([{}])).toBe(75);
    expect(educationOf([])).toBe(60);
  });
});
