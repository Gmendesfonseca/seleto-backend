import { randomBytes } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  CreateEmailChangeInput,
  CreateSecretInput,
  EmailChange,
  SecretServiceInterface,
  ValidateSecretInput,
} from './interface/secret.service.interface';
import { SecretType } from './interface/secret.interface';
import { InjectModel } from '@nestjs/sequelize';
import { Secret } from './secret.model';
import { Op, Transaction } from 'sequelize';
import { hashToken } from '../auth/sessions/token-hash';
import { User } from '../users/user.model';

const LIFETIME_MS: Record<SecretType, number> = {
  PASSWORD: 60 * 60 * 1000,
  EMAIL: 24 * 60 * 60 * 1000,
};

@Injectable()
export class SecretService implements SecretServiceInterface {
  private readonly logger = new Logger(SecretService.name);

  constructor(@InjectModel(Secret) private secretModel: typeof Secret) {}

  public generateSecret(): string {
    return randomBytes(16).toString('hex');
  }

  public async validateSecret(input: ValidateSecretInput): Promise<boolean> {
    this.logger.debug('SecretService.validateSecret: Called');
    return Boolean(await this.findLive(input));
  }

  // One live secret per user and type: asking again retires the previous one.
  public async createSecret({ secret, type, userId }: CreateSecretInput): Promise<void> {
    this.logger.debug('SecretService.createSecret: Called');
    await this.secretModel.destroy({
      where: { [Op.or]: [{ userId, type }, { expiresAt: { [Op.lt]: new Date() } }] },
      force: true,
    });
    await this.secretModel.create({
      secret: hashToken(secret),
      type,
      userId,
      expiresAt: new Date(Date.now() + LIFETIME_MS[type]),
    } as Secret);
  }

  public async consumeSecret(
    input: ValidateSecretInput,
    transaction?: Transaction,
  ): Promise<string | null> {
    this.logger.debug('SecretService.consumeSecret: Called');
    const found = await this.findLive(input, transaction);
    if (!found) return null;
    // Whoever writes an account's secrets locks its row first, so two writers cannot deadlock.
    if (transaction) await this.lockOwner(found.userId, transaction);
    return (await this.spend(found, transaction)) ? found.userId : null;
  }

  public async createEmailChange({
    secret,
    userId,
    email,
    passwordHash,
  }: CreateEmailChangeInput): Promise<boolean> {
    this.logger.debug('SecretService.createEmailChange: Called');
    // The lock makes two requests take turns, so only the later key survives.
    return this.secretModel.sequelize!.transaction(async (transaction) => {
      const owner = await this.lockOwner(userId, transaction);
      if (owner?.password !== passwordHash) return false;
      await this.secretModel.destroy({
        where: { userId, type: 'EMAIL', email: { [Op.ne]: null } },
        force: true,
        transaction,
      });
      await this.secretModel.create(
        {
          secret: hashToken(secret),
          type: 'EMAIL',
          userId,
          email,
          expiresAt: new Date(Date.now() + LIFETIME_MS.EMAIL),
        } as Secret,
        { transaction },
      );
      return true;
    });
  }

  public async consumeEmailChange(
    secret: string,
    transaction: Transaction,
  ): Promise<EmailChange | null> {
    this.logger.debug('SecretService.consumeEmailChange: Called');
    const found = await this.secretModel.findOne({
      where: {
        secret: hashToken(secret),
        type: 'EMAIL',
        email: { [Op.ne]: null },
        expiresAt: { [Op.gt]: new Date() },
      },
      transaction,
    });
    if (!found) return null;
    const owner = await this.lockOwner(found.userId, transaction);
    if (!owner || !(await this.spend(found, transaction))) return null;
    return { userId: found.userId, email: found.email!, previousEmail: owner.email };
  }

  public async revokeSecrets(
    userId: string,
    type: SecretType,
    transaction?: Transaction,
  ): Promise<void> {
    this.logger.debug('SecretService.revokeSecrets: Called');
    await this.secretModel.destroy({ where: { userId, type }, force: true, transaction });
  }

  private lockOwner(userId: string, transaction: Transaction): Promise<User | null> {
    return User.findByPk(userId, {
      attributes: ['id', 'email', 'password'],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }

  // The delete count decides between two requests that both found the row.
  private async spend({ id }: Secret, transaction?: Transaction): Promise<boolean> {
    const deleted = await this.secretModel.destroy({ where: { id }, force: true, transaction });
    return deleted === 1;
  }

  private findLive(
    { secret, type, userId }: ValidateSecretInput,
    transaction?: Transaction,
  ): Promise<Secret | null> {
    return this.secretModel.findOne({
      where: {
        secret: hashToken(secret),
        type,
        // A change-of-email key only confirms its address: it activates nothing.
        email: null,
        expiresAt: { [Op.gt]: new Date() },
        ...(userId && { userId }),
      },
      transaction,
    });
  }
}
