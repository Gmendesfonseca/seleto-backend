import { Allow } from 'class-validator';
import { DateTime } from 'luxon';
import { PhoneType } from '../phone.model';

export class CreatePhoneDto {
  @Allow()
  userId: string;
  @Allow()
  number: string;
  @Allow()
  type: PhoneType;
  @Allow()
  isPrimary?: boolean;
}

export class UpdatePhoneDto {
  @Allow()
  number?: string;
  @Allow()
  type?: PhoneType;
  @Allow()
  isPrimary?: boolean;
}

export class PhoneResponseDto {
  id: string;
  userId: string;
  number: string;
  type: PhoneType;
  isPrimary: boolean;
  createdAt: DateTime;
  updatedAt: DateTime;
}
