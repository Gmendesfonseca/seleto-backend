import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { CandidateVacancyMatch } from './candidate-vacancy-match.model';
import { Person } from '../persons/person.model';
import { Vacancy } from '../vacancies/vacancy.model';
import { PersonCompetence } from '../persons/person-competence.model';
import { VacancyCompetenceRequirement } from '../competences/vacancy-competence-requirement.model';
import { PersonExperience } from '../persons/person-experience.model';
import { PersonFormation } from '../persons/person-formation.model';
import { Application } from '../applications/application.model';
import { MatchingService } from './matching.service';
import { MatchingController } from './matching.controller';
import { CandidateVacancyMatchSequelizeRepository } from './repositories/candidate-vacancy-match.sequelize.repository';
import { CandidateVacancyMatchRepository } from './interfaces/candidate-vacancy-match.repository.interface';
import { MatchingServiceInterface } from './interfaces/matching.service.interface';
import { CompetenceModule } from '../competences/competence.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MATCH_ENGINE, createMatchEngine } from './match-engine';

@Module({
  imports: [
    SequelizeModule.forFeature([
      CandidateVacancyMatch,
      Person,
      Vacancy,
      PersonCompetence,
      VacancyCompetenceRequirement,
      PersonExperience,
      PersonFormation,
      Application,
    ]),
    CompetenceModule,
    ConfigModule,
  ],
  controllers: [MatchingController],
  providers: [
    {
      provide: CandidateVacancyMatchRepository,
      useClass: CandidateVacancyMatchSequelizeRepository,
    },
    {
      provide: MatchingServiceInterface,
      useClass: MatchingService,
    },
    {
      provide: MATCH_ENGINE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        createMatchEngine(config.get<string>('MATCHING_ENGINE')),
    },
    MatchingService,
  ],
  exports: [MatchingService, MatchingServiceInterface],
})
export class MatchingModule {}
