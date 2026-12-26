import { Allow } from 'class-validator';
import { DateTime } from 'luxon';
export class CreateAddressDto {
  @Allow()
  userId: string;
  @Allow()
  street: string;
  @Allow()
  number: string;
  @Allow()
  complement?: string;
  @Allow()
  city: string;
  @Allow()
  state: string;
  @Allow()
  country: string;
  @Allow()
  postalCode: string;
  @Allow()
  isPrimary?: boolean;
}

export class UpdateAddressDto {
  @Allow()
  street?: string;
  @Allow()
  number?: string;
  @Allow()
  complement?: string;
  @Allow()
  city?: string;
  @Allow()
  state?: string;
  @Allow()
  country?: string;
  @Allow()
  postalCode?: string;
  @Allow()
  isPrimary?: boolean;
}

export class AddressResponseDto {
  id: string;
  userId: string;
  street: string;
  number: string;
  complement?: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  isPrimary: boolean;
  createdAt: DateTime;
  updatedAt: DateTime;
}
