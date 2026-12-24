import { FIRST_PAGE, Page, toPaginatedList } from 'src/shared/middleware/pagination/pagination';
import { Injectable, Inject, Logger, NotFoundException } from '@nestjs/common';
import { ApplicationServiceInterface } from './interfaces/application.service.interface';
import { ApplicationRepository } from './repositories/application.repository.interface';
import { CreateApplicationDto } from './dto/create.dto';
import { UpdateApplicationDto } from './dto/update.dto';
import {
  Application,
  ApplicationFilters,
  ApplicationStatus,
} from './interfaces/application.interface';
import { PaginatedList } from '../../shared/interfaces/entities/pagination.interface';
import { MatchingService } from '../matching/matching.service';
import { OutboxService } from '../outbox/outbox.service';
import { STEP_CHANGED_EVENT } from '../outbox/outbox.constants';
import { InjectConnection } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';

@Injectable()
export class ApplicationService implements ApplicationServiceInterface {
  private readonly logger = new Logger(ApplicationService.name);

  constructor(
    @Inject(ApplicationRepository)
    private readonly repository: ApplicationRepository,
    private readonly matchingService: MatchingService,
    private readonly outbox: OutboxService,
    @InjectConnection() private readonly sequelize: Sequelize,
  ) {}

  async findOne(id: string): Promise<Application | null> {
    this.logger.debug('ApplicationService.findOne: Called');
    return this.repository.findOne(id);
  }

  async findAll(
    filters?: ApplicationFilters,
    page: Page = FIRST_PAGE,
  ): Promise<PaginatedList<Application>> {
    this.logger.debug('ApplicationService.findAll: Called');
    const [items, total] = await Promise.all([
      this.repository.findAll(filters, page),
      this.repository.countByFilters(filters),
    ]);
    return toPaginatedList(items, total, page);
  }

  async count(filters?: ApplicationFilters): Promise<number> {
    this.logger.debug('ApplicationService.count: Called');
    return this.repository.countByFilters(filters);
  }

  async create(createApplicationDto: CreateApplicationDto): Promise<Application> {
    this.logger.debug('ApplicationService.create: Called');
    const application = await this.repository.create(createApplicationDto);

    // A failed score must not undo the application; the next recompute fills it in.
    await this.matchingService
      .calculateMatch(createApplicationDto.applicantId, createApplicationDto.vacancyId)
      .catch((error) => {
        this.logger.error('Failed to calculate match for application', error);
      });

    return application;
  }

  async update(id: string, updateApplicationDto: UpdateApplicationDto): Promise<Application> {
    this.logger.debug('ApplicationService.update: Called');
    const application = await this.repository.findOne(id);
    if (!application) {
      throw new NotFoundException(`Application with id ${id} not found`);
    }

    const statusChanged =
      updateApplicationDto.status !== undefined &&
      updateApplicationDto.status !== application.status;
    if (!statusChanged) {
      return this.repository.update(id, updateApplicationDto);
    }

    // A status change is the candidate's step move: the outbox row commits with it or not at all.
    return this.sequelize.transaction(async (transaction) => {
      const updated = await this.repository.update(id, updateApplicationDto, transaction);
      const contact = await this.repository.findNotificationContact(id, transaction);
      if (contact) {
        await this.outbox.add(
          {
            aggregateType: 'application',
            aggregateId: id,
            eventType: STEP_CHANGED_EVENT,
            payload: {
              applicationId: id,
              vacancyId: application.vacancyId,
              previousStatus: application.status,
              status: updateApplicationDto.status,
              candidateEmail: contact.email,
              candidateName: contact.name,
              vacancyTitle: contact.vacancyTitle,
              ...(contact.companyId && { companyId: contact.companyId }),
              ...(contact.personId && { personId: contact.personId }),
            },
          },
          transaction,
        );
      }
      return updated;
    });
  }

  async updateStatus(id: string, status: ApplicationStatus): Promise<Application> {
    this.logger.debug('ApplicationService.updateStatus: Called');
    return this.update(id, { status });
  }

  async remove(id: string): Promise<void> {
    this.logger.debug('ApplicationService.remove: Called');
    const application = await this.repository.findOne(id);
    if (!application) {
      throw new NotFoundException(`Application with id ${id} not found`);
    }
    await this.repository.delete(id);
  }
}
