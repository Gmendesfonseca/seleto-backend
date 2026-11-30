import { Sequelize } from 'sequelize-typescript';
import { models } from '../../infrastructure/config/database.module';
import { CandidateVacancyMatch } from './candidate-vacancy-match.model';

describe('CandidateVacancyMatch associations', () => {
  let sequelize: Sequelize;

  beforeAll(() => {
    // No connection is opened: the models are only registered so their associations resolve
    sequelize = new Sequelize({ dialect: 'postgres', logging: false, models });
  });

  afterAll(() => sequelize.close());

  it('maps each foreign key column to a single attribute', () => {
    const attributes = CandidateVacancyMatch.getAttributes();

    expect(Object.keys(attributes)).toEqual(expect.arrayContaining(['personId', 'vacancyId']));
    expect(attributes).not.toHaveProperty('person_id');
    expect(attributes).not.toHaveProperty('vacancy_id');
  });
});
