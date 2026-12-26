import { Transaction } from 'sequelize';
import { UserInterface } from './user.interface';

export interface ActivateInput {
  id: string;
  secret: string;
}

export interface CreateUserInput {
  email: string;
  password: string;
  username: string;
  name: string;
  type: string;
}

export interface UpdateUsernameInput {
  id: string;
  username: string;
}

export interface UpdateUserInput {
  username?: string;
  email?: string;
  status?: string;
  isVerified?: boolean;
}

export interface UserFilters {
  id?: string;
  email?: string;
  username?: string;
  status?: string;
  type?: string;
  companyId?: string;
  isVerified?: boolean;
  page?: number;
  limit?: number;
}

export interface RequestChangeEmailInput {
  id: string;
  email: string;
}

export interface ChangeEmailInput {
  id: string;
  secret: string;
  email: string;
}

export abstract class UsersServiceInterface {
  abstract findById(id: string): Promise<UserInterface | null>;
  abstract findAll(filters?: UserFilters): Promise<{ users: UserInterface[]; total: number }>;
  abstract findByEmail(email: string): Promise<UserInterface | null>;
  abstract findByCredentials(credentials: {
    email: string;
    password: string;
  }): Promise<UserInterface | null>;
  abstract create(input: CreateUserInput, transaction?: Transaction): Promise<UserInterface>;
  abstract activate(input: ActivateInput): Promise<void>;
  abstract updateUsername(input: UpdateUsernameInput): Promise<void>;
  abstract update(id: string, input: UpdateUserInput): Promise<UserInterface>;
  abstract changeEmail(input: ChangeEmailInput): Promise<void>;
  abstract requestChangeEmail(input: RequestChangeEmailInput): Promise<void>;
  abstract delete(id: string): Promise<void>;
  abstract updatePassword(id: string, password: string, transaction?: Transaction): Promise<void>;
}
