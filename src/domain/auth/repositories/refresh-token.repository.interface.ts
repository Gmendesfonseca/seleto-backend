import { Transaction } from 'sequelize';
import { RefreshToken } from '../models/refresh-token.model';

export interface NewRefreshToken {
  userId: string;
  sessionId: string;
  tokenHash: string;
  expiresAt: Date;
}

export abstract class RefreshTokenRepository {
  /** Locks the user row until the transaction ends; null when the account no longer exists. */
  abstract lockUser(userId: string, transaction: Transaction): Promise<string | null>;
  abstract create(token: NewRefreshToken, transaction: Transaction): Promise<void>;
  abstract findByHash(tokenHash: string, transaction: Transaction): Promise<RefreshToken | null>;
  abstract markRotated(id: string, at: Date, transaction: Transaction): Promise<void>;
  abstract revokeSession(
    userId: string,
    sessionId: string,
    at: Date,
    transaction: Transaction,
  ): Promise<void>;
  abstract revokeUser(userId: string, at: Date, transaction: Transaction): Promise<void>;
  abstract deleteExpired(): Promise<void>;
}
