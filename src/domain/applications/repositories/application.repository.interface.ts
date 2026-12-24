import { Page } from 'src/shared/middleware/pagination/pagination';
import { Transaction } from 'sequelize';
import { CreateApplicationDto } from '../dto/create.dto';
import { UpdateApplicationDto } from '../dto/update.dto';
import { Application, ApplicationFilters } from '../interfaces/application.interface';

export interface NotificationContact {
  email: string;
  name: string;
  vacancyTitle: string;
  companyId?: string;
  personId?: string;
}

export abstract class ApplicationRepository {
  abstract findOne(id: string): Promise<Application | null>;
  abstract findAll(filters?: ApplicationFilters, page?: Page): Promise<Application[]>;
  abstract create(createApplicationDto: CreateApplicationDto): Promise<Application>;
  abstract update(
    id: string,
    updateApplicationDto: UpdateApplicationDto,
    transaction?: Transaction,
  ): Promise<Application>;
  abstract findNotificationContact(
    id: string,
    transaction?: Transaction,
  ): Promise<NotificationContact | null>;
  abstract delete(id: string): Promise<void>;
  abstract countByFilters(filters?: ApplicationFilters): Promise<number>;
}
