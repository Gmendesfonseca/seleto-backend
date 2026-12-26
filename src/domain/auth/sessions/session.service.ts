import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { RefreshTokenRepository } from '../repositories/refresh-token.repository.interface';
import { hashToken } from './token-hash';

/** How long a rotated token is still honoured, so two browser tabs refreshing at once both succeed. */
export const ROTATION_GRACE_MS = 10_000;

export interface IssuedToken {
  token: string;
  sessionId: string;
  expiresAt: Date;
}

@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    private readonly repository: RefreshTokenRepository,
    @InjectConnection() private readonly sequelize: Sequelize,
  ) {}

  // Every write holds the user's row lock: a revocation can never miss a token that a concurrent
  // sign-in or refresh is about to insert.
  private locked<T>(
    userId: string,
    work: (passwordHash: string | null, transaction: Transaction) => Promise<T>,
    outer?: Transaction,
  ): Promise<T> {
    const run = async (transaction: Transaction) =>
      work(await this.repository.lockUser(userId, transaction), transaction);
    return outer ? run(outer) : this.sequelize.transaction(run);
  }

  /** Returns false when the password changed after it was checked. */
  async open(userId: string, passwordHash: string, issued: IssuedToken): Promise<boolean> {
    const opened = await this.locked(userId, async (current, transaction) => {
      if (current !== passwordHash) return false;
      await this.insert(userId, issued, transaction);
      return true;
    });
    await this.repository
      .deleteExpired()
      .catch((error) => this.logger.warn(`Could not delete expired sessions: ${error.message}`));
    return opened;
  }

  /**
   * Exchanges `presented` for `next`. A token rotated longer than the grace window ago is a replay:
   * it revokes its whole session.
   */
  rotate(userId: string, presented: string, next: IssuedToken): Promise<boolean> {
    return this.locked(userId, async (current, transaction) => {
      if (current === null) return false;
      const row = await this.repository.findByHash(hashToken(presented), transaction);
      if (!row || row.user_id !== userId || row.revokedAt) return false;

      const now = new Date();
      if (!row.rotatedAt) {
        await this.repository.markRotated(row.id, now, transaction);
      } else if (now.getTime() - row.rotatedAt.getTime() > ROTATION_GRACE_MS) {
        this.logger.warn(`Rotated refresh token reused, revoking session ${row.sessionId}`);
        await this.repository.revokeSession(userId, row.sessionId, now, transaction);
        return false;
      }
      await this.insert(userId, { ...next, sessionId: row.sessionId }, transaction);
      return true;
    });
  }

  revoke(userId: string, sessionId: string): Promise<void> {
    return this.locked(userId, (_hash, transaction) =>
      this.repository.revokeSession(userId, sessionId, new Date(), transaction),
    );
  }

  revokeAll(userId: string, outer?: Transaction): Promise<void> {
    return this.locked(
      userId,
      (_hash, transaction) => this.repository.revokeUser(userId, new Date(), transaction),
      outer,
    );
  }

  private insert(userId: string, issued: IssuedToken, transaction: Transaction): Promise<void> {
    const { token, sessionId, expiresAt } = issued;
    return this.repository.create(
      { userId, sessionId, tokenHash: hashToken(token), expiresAt },
      transaction,
    );
  }
}
