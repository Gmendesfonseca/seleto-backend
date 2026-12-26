import { Transaction } from 'sequelize';
import { SecretType } from './secret.interface';

export interface ValidateSecretInput {
  secret: string;
  type: SecretType;
  /** Restricts the match to secrets issued to this user. */
  userId?: string;
}

export interface CreateSecretInput {
  secret: string;
  type: SecretType;
  userId: string;
}

export interface CreateEmailChangeInput {
  secret: string;
  userId: string;
  email: string;
  /** The hash the current password was checked against. */
  passwordHash: string;
}

export interface EmailChange {
  userId: string;
  email: string;
  previousEmail: string;
}

export abstract class SecretServiceInterface {
  abstract generateSecret(): string;
  abstract validateSecret(input: ValidateSecretInput): Promise<boolean>;
  abstract createSecret(input: CreateSecretInput): Promise<void>;
  /** Uses the secret up and returns its owner, or null when it is unknown, expired or used. */
  abstract consumeSecret(
    input: ValidateSecretInput,
    transaction?: Transaction,
  ): Promise<string | null>;
  /**
   * Stores the new address with its key and cancels the account's earlier change. Returns false
   * when the password changed after it was checked.
   */
  abstract createEmailChange(input: CreateEmailChangeInput): Promise<boolean>;
  /** Uses the key up and locks its account; null when it is unknown, expired or used. */
  abstract consumeEmailChange(
    secret: string,
    transaction: Transaction,
  ): Promise<EmailChange | null>;
  abstract revokeSecrets(
    userId: string,
    type: SecretType,
    transaction?: Transaction,
  ): Promise<void>;
}
