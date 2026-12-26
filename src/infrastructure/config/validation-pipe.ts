import { ValidationPipe } from '@nestjs/common';

export const createValidationPipe = () =>
  new ValidationPipe({
    transform: true,
    // Undeclared fields never reach services or models. Every input DTO field needs a decorator.
    whitelist: true,
    errorHttpStatusCode: 422,
    enableDebugMessages: true,
  });
