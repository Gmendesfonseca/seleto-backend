import { Transaction } from 'sequelize';
import { InjectConnection } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { UniqueConstraintError } from 'sequelize';
import * as bcrypt from 'bcrypt';
import {
  UsersServiceInterface,
  UpdateUsernameInput,
  UserInterface,
  UserRepositoryInterface,
  ActivateInput,
  RequestEmailChangeInput,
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
    // Whoever knew the old password may have asked for a change of address.
    await this.secretService.revokeSecrets(id, 'EMAIL', transaction);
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

  async requestEmailChange({ id, email, password }: RequestEmailChangeInput): Promise<void> {
    this.logger.debug('UserService.requestEmailChange: Called');
    const user = await this.repository.findOne({ id });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new ForbiddenException('Invalid password');
    }
    const secret = this.secretService.generateSecret();
    const stored = await this.secretService.createEmailChange({
      secret,
      userId: user.id,
      email,
      passwordHash: user.password,
    });
    if (!stored) {
      throw new ForbiddenException('Invalid password');
    }
    // The new address is not looked up and no email is awaited, so neither the answer nor its
    // timing tells whether another account has that address.
    void this.send(email, 'Confirm your new email address', './change-email', {
      link: `${this.configService.get('FRONTEND_URL')}/change-email/${secret}`,
    });
    void this.send(user.email, 'Email change requested', './email-change-requested', {
      link: this.configService.get('FRONTEND_URL'),
    });
  }

  async confirmEmailChange(secret: string): Promise<void> {
    this.logger.debug('UserService.confirmEmailChange: Called');
    // A refused change rolls back, so the key, the sessions and the reset keys stay as they were.
    const previousEmail = await this.sequelize.transaction(async (transaction) => {
      const change = await this.secretService.consumeEmailChange(secret, transaction);
      if (!change) {
        throw new UnauthorizedException('Invalid secret key');
      }
      try {
        await this.repository.update(change.userId, { email: change.email }, transaction);
      } catch (error) {
        // The unique index decides, also between two confirmations at once.
        if (error instanceof UniqueConstraintError) {
          throw new ConflictException('Email already in use');
        }
        throw error;
      }
      await this.secretService.revokeSecrets(change.userId, 'PASSWORD', transaction);
      await this.sessions.revokeAll(change.userId, transaction);
      return change.previousEmail;
    });
    void this.send(previousEmail, 'Your email address changed', './email-changed', {
      link: this.configService.get('FRONTEND_URL'),
    });
  }

  private async send(to: string, subject: string, template: string, context: { link?: string }) {
    try {
      await this.mailerService.sendMail({ to, subject, template, context });
    } catch (error) {
      this.logger.warn(`Failed to send the "${subject}" email`, error);
    }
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
