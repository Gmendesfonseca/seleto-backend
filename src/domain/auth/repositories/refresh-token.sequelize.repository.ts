import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Op, Transaction } from 'sequelize';
import { User } from '../../users/user.model';
import { RefreshToken } from '../models/refresh-token.model';
import { NewRefreshToken, RefreshTokenRepository } from './refresh-token.repository.interface';

@Injectable()
export class RefreshTokenSequelizeRepository implements RefreshTokenRepository {
  private readonly logger = new Logger(RefreshTokenSequelizeRepository.name);

  constructor(
    @InjectModel(RefreshToken)
    private readonly refreshTokenModel: typeof RefreshToken,
    @InjectModel(User)
    private readonly userModel: typeof User,
  ) {}

  async lockUser(userId: string, transaction: Transaction): Promise<string | null> {
    this.logger.debug('RefreshTokenSequelizeRepository.lockUser: Called');
    const user = await this.userModel.findOne({
      where: { id: userId },
      attributes: ['id', 'password'],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    return user?.password ?? null;
  }

  async create(
    { userId, sessionId, tokenHash, expiresAt }: NewRefreshToken,
    transaction: Transaction,
  ): Promise<void> {
    this.logger.debug('RefreshTokenSequelizeRepository.create: Called');
    await this.refreshTokenModel.create(
      { user_id: userId, sessionId, tokenHash, expiresAt } as any,
      { transaction },
    );
  }

  async findByHash(tokenHash: string, transaction: Transaction): Promise<RefreshToken | null> {
    this.logger.debug('RefreshTokenSequelizeRepository.findByHash: Called');
    return this.refreshTokenModel.findOne({ where: { tokenHash }, transaction });
  }

  async markRotated(id: string, at: Date, transaction: Transaction): Promise<void> {
    this.logger.debug('RefreshTokenSequelizeRepository.markRotated: Called');
    await this.refreshTokenModel.update({ rotatedAt: at }, { where: { id }, transaction });
  }

  async revokeSession(
    userId: string,
    sessionId: string,
    at: Date,
    transaction: Transaction,
  ): Promise<void> {
    this.logger.debug('RefreshTokenSequelizeRepository.revokeSession: Called');
    await this.refreshTokenModel.update(
      { revokedAt: at },
      { where: { user_id: userId, sessionId, revokedAt: null }, transaction },
    );
  }

  async revokeUser(userId: string, at: Date, transaction: Transaction): Promise<void> {
    this.logger.debug('RefreshTokenSequelizeRepository.revokeUser: Called');
    await this.refreshTokenModel.update(
      { revokedAt: at },
      { where: { user_id: userId, revokedAt: null }, transaction },
    );
  }

  async deleteExpired(): Promise<void> {
    this.logger.debug('RefreshTokenSequelizeRepository.deleteExpired: Called');
    await this.refreshTokenModel.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } });
  }
}
