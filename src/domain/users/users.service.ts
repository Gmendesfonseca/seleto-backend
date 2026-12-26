import { Transaction } from 'sequelize';
import { InjectConnection } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';
import { Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import {
  UsersServiceInterface,
  UpdateUsernameInput,
  UserInterface,
  UserRepositoryInterface,
  ActivateInput,
  ChangeEmailInput,
  RequestChangeEmailInput,
} from './interfaces';
import { ConfigService } from '@nestjs/config';
import { MailerService } from '@nestjs-modules/mailer';
import { SecretServiceInterface } from 'src/domain/secret/interface/secret.service.interface';
import { SessionService } from 'src/domain/auth/sessions/session.service';

@Injectable()
export class UsersService implements UsersServiceInterface {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly mailerService: MailerService,
    private readonly configService: ConfigService,
    private readonly secretService: SecretServiceInterface,
    private readonly repository: UserRepositoryInterface,
    private readonly sessions: SessionService,
    @InjectConnection() private readonly sequelize: Sequelize,
  ) {}

  async findById(id: string): Promise<UserInterface | null> {
    this.logger.debug('UserService.findOne: Called');
    const model = await this.repository.findOne({ id });
    return model;
  }

  async findAll(filters?: any): Promise<{ users: UserInterface[]; total: number }> {
    this.logger.debug('UserService.findAll: Called');
    return this.repository.findAll(filters);
  }

  async findByEmail(email: string): Promise<UserInterface | null> {
    this.logger.debug('UserService.findByEmail: Called');
    return this.repository.findOne({ email });
  }

  async findByCredentials({
    email,
    password,
  }: {
    email: string;
    password: string;
  }): Promise<UserInterface | null> {
    this.logger.debug('UserService.findOneByCredentials: Called');
    return this.repository.findOne({
      email,
      password,
    });
  }

  async activate({ id, secret }: ActivateInput): Promise<void> {
    this.logger.debug('UserService.activate: Called');
    await this.sequelize.transaction(async (transaction) => {
      await this.consumeEmailSecret(id, secret, transaction);
      await this.repository.update(id, { status: 'ACTIVE' }, transaction);
    });
  }

  async updateUsername({ id, username }: UpdateUsernameInput): Promise<void> {
    this.logger.debug('UserService.updateUsername: Called');
    const user = await this.repository.findOne({ id });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    await this.repository.update(id, { username });
  }

  async updatePassword(id: string, password: string, transaction?: Transaction): Promise<void> {
    this.logger.debug('UserService.updatePassword: Called');
    await this.repository.update(id, { password }, transaction);
    await this.sessions.revokeAll(id, transaction);
  }

  async update(id: string, input: any): Promise<UserInterface> {
    this.logger.debug('UserService.update: Called');
    const user = await this.repository.findOne({ id });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const updateData = Object.entries(input)
      .filter(([_, value]) => value !== undefined)
      .reduce((acc, [key, value]) => ({ ...acc, [key]: value }), {});

    if (Object.keys(updateData).length === 0) {
      return user;
    }

    return this.repository.update(id, updateData);
  }

  async requestChangeEmail({ email, id }: RequestChangeEmailInput): Promise<void> {
    this.logger.debug('UserService.updateEmail: Called');
    const hasUser = await this.repository.findOne({ email });
    if (hasUser) {
      throw new UnauthorizedException('Email already in use');
    }
    const user = await this.repository.findOne({ id });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    const secret = this.secretService.generateSecret();
    await this.secretService.createSecret({
      secret,
      type: 'EMAIL',
      userId: user.id,
    });
    await this.mailerService.sendMail({
      to: email,
      subject: 'Change your email',
      template: './change-email',
      context: {
        link: `${this.configService.get('FRONTEND_URL')}/change-email/${secret}`,
      },
    });
  }

  async changeEmail({ secret, email, id }: ChangeEmailInput): Promise<void> {
    this.logger.debug('UserService.changeEmail: Called');
    // A failed update rolls back, so the secret stays usable.
    await this.sequelize.transaction(async (transaction) => {
      await this.consumeEmailSecret(id, secret, transaction);
      try {
        await this.repository.update(id, { email }, transaction);
      } catch (error) {
        this.logger.error('Failed to update email:', error.message);
        throw new Error('Failed to update email');
      }
    });
  }

  private async consumeEmailSecret(userId: string, secret: string, transaction: Transaction) {
    const owner = await this.secretService.consumeSecret(
      { secret, type: 'EMAIL', userId },
      transaction,
    );
    if (!owner) {
      throw new UnauthorizedException('Invalid or expired secret');
    }
  }

  async create(input: any, transaction?: Transaction): Promise<UserInterface> {
    this.logger.debug('UserService.createUser: Called');
    return this.repository.create(input, transaction);
  }

  async delete(id: string): Promise<void> {
    this.logger.debug('UserService.remove: Called');
    await this.repository.delete(id);
    await this.sessions.revokeAll(id);
  }
}
