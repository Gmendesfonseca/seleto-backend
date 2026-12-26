import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Person } from '../person.model';
import { PersonRepository } from '../interfaces/person.repository.interface';
import { Person as PersonInterface, PersonFilters } from '../interfaces/person.interface';
import { CreatePersonDto, UpdatePersonDto } from '../dto/person.dto';
import { Op, WhereOptions, Transaction } from 'sequelize';
import { PersonExperience } from '../person-experience.model';
import { PersonCompetence } from '../person-competence.model';
import { PersonFormation } from '../person-formation.model';
import { User } from 'src/domain/users/user.model';
import { Phone } from 'src/domain/phones';
import { Address } from 'src/domain/addresses';
import { DateTime } from 'luxon';

@Injectable()
export class PersonSequelizeRepository implements PersonRepository {
  private readonly logger = new Logger(PersonSequelizeRepository.name);

  constructor(
    @InjectModel(Person)
    private readonly model: typeof Person,
  ) {}

  async create(createPersonDto: CreatePersonDto, transaction?: Transaction): Promise<Person> {
    this.logger.debug('PersonSequelizeRepository.create: Called');
    return this.model.create(
      {
        cpf: createPersonDto.cpf,
        user_id: createPersonDto.userId,
      } as Person,
      { transaction },
    );
  }

  async findAll(filters?: PersonFilters): Promise<Person[]> {
    this.logger.debug('PersonSequelizeRepository.findAll: Called');
    const where: WhereOptions<Person> = {};

    if (filters?.cpf) {
      where.cpf = { [Op.like]: `${filters.cpf}%` };
    }
    if (filters?.ids) {
      where.id = filters.ids;
    }

    return this.model.findAll({ where });
  }

  async findOne({ id, user_id }: { id?: string; user_id?: string }): Promise<Person | null> {
    this.logger.debug('PersonSequelizeRepository.findOne: Called');
    const where: WhereOptions<Person> = {};
    if (id) {
      where.id = id;
    }
    if (user_id) {
      where.user_id = user_id;
    }
    return this.model.findOne({
      where,
      include: [
        {
          model: User,
          attributes: { exclude: ['password'] },
          include: [
            {
              model: Phone,
            },
            {
              model: Address,
            },
          ],
        },
        {
          model: PersonExperience,
          as: 'experiences',
        },
        {
          model: PersonCompetence,
          as: 'competences',
        },
        {
          model: PersonFormation,
          as: 'formations',
        },
      ],
    });
  }
  async update(id: string, data: UpdatePersonDto): Promise<Person> {
    this.logger.debug('PersonSequelizeRepository.update: Called');
    const person = await this.model.findByPk(id);
    if (!person) {
      throw new Error('Person not found');
    }

    return person.update(data as Person);
  }

  async delete(id: string): Promise<void> {
    this.logger.debug('PersonSequelizeRepository.delete: Called');
    await this.model.destroy({ where: { id } });
  }

  async countByFilters(filters?: PersonFilters): Promise<number> {
    this.logger.debug('PersonSequelizeRepository.countByFilters: Called');
    const where: WhereOptions<Person> = {};

    if (filters?.cpf) {
      where.cpf = { [Op.like]: `${filters.cpf}%` };
    }

    return this.model.count({ where });
  }

  private toInterface(person: Person): PersonInterface {
    return {
      id: person.id,
      cpf: person.cpf,
      user_id: person.user_id,
      phone: undefined,
      dateOfBirth: undefined,
      address: undefined,
      bio: undefined,
      linkedinProfile: undefined,
      githubProfile: undefined,
      portfolioUrl: undefined,
      competences: [],
      experiences: [],
      education: [],
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    };
  }
}
