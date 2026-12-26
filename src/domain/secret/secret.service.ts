import { randomBytes } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  CreateSecretInput,
  SecretServiceInterface,
  ValidateSecretInput,
} from './interface/secret.service.interface';
import { SecretType } from './interface/secret.interface';
import { InjectModel } from '@nestjs/sequelize';
import { Secret } from './secret.model';
import { Op, Transaction } from 'sequelize';
import { hashToken } from '../auth/sessions/token-hash';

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
    // The delete count decides between two requests that both found the row.
    const deleted = await this.secretModel.destroy({
      where: { id: found.id },
      force: true,
      transaction,
    });
    return deleted === 1 ? found.userId : null;
  }

  private findLive(
    { secret, type, userId }: ValidateSecretInput,
    transaction?: Transaction,
  ): Promise<Secret | null> {
    return this.secretModel.findOne({
      where: {
        secret: hashToken(secret),
        type,
        expiresAt: { [Op.gt]: new Date() },
        ...(userId && { userId }),
      },
      transaction,
    });
  }
}
