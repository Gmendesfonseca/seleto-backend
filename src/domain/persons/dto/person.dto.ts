import { Allow } from 'class-validator';
import { Phone } from 'src/domain/phones';
import {
  Address,
  PersonCompetence,
  WorkExperience,
  Education,
} from '../interfaces/person.interface';
import { DateTime } from 'luxon';

export class CreatePersonDto {
  @Allow()
  cpf: string;
  @Allow()
  userId: string;
  @Allow()
  bio?: string;
  @Allow()
  dateOfBirth?: Date;
  @Allow()
  linkedinProfile?: string;
  @Allow()
  githubProfile?: string;
  @Allow()
  portfolioUrl?: string;
}

export class UpdatePersonDto {
  @Allow()
  cpf?: string;
  @Allow()
  cnpj?: string;
  @Allow()
  bio?: string;
  @Allow()
  dateOfBirth?: Date;
  @Allow()
  linkedinProfile?: string;
  @Allow()
  githubProfile?: string;
  @Allow()
  portfolioUrl?: string;
}

export class PersonQueryDto {
  @Allow()
  firstName?: string;
  @Allow()
  lastName?: string;
  @Allow()
  email?: string;
  @Allow()
  competences?: string[];
  @Allow()
  location?: string;
}

export class PersonResponseDto {
  id: string;
  userId: string;
  cpf: string;
  cnpj?: string;
  dateOfBirth?: Date;
  bio?: string;
  linkedinProfile?: string;
  githubProfile?: string;
  portfolioUrl?: string;
  phone?: Phone;
  address?: Address;
  competences?: PersonCompetence[];
  experiences?: WorkExperience[];
  education?: Education[];
  createdAt: DateTime;
  updatedAt: DateTime;
}
