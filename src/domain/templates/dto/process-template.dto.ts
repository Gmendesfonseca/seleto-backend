import { Allow } from 'class-validator';

export class CreateProcessTemplateDto {
  @Allow()
  name: string;

  @Allow()
  description?: string;

  @Allow()
  category?: string;

  @Allow()
  isDefault?: boolean;

  @Allow()
  isActive?: boolean;

  @Allow()
  stages?: {
    name: string;
    description?: string;
    estimatedDuration?: string;
    type?: string;
  }[];
}

export class UpdateProcessTemplateDto {
  @Allow()
  name?: string;

  @Allow()
  description?: string;

  @Allow()
  category?: string;

  @Allow()
  isDefault?: boolean;

  @Allow()
  isActive?: boolean;
}
