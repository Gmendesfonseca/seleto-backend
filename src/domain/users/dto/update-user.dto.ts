import { IsEmail, IsString, IsUUID, IsOptional, IsNotEmpty, MaxLength } from 'class-validator';

export class UpdateUsernameDto {
  @IsString()
  readonly username: string;
}

export class RequestEmailChangeDto {
  @IsEmail()
  @MaxLength(255)
  readonly email: string;

  @IsString()
  @IsNotEmpty()
  readonly password: string;
}

export class UpdatePasswordDto {
  @IsString()
  readonly password: string;

  @IsString()
  readonly secret: string;
}

export class ActivateUserDto {
  @IsString()
  readonly secret: string;

  @IsUUID()
  readonly id: string;
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  readonly name?: string;

  @IsOptional()
  @IsString()
  readonly username?: string;
}
