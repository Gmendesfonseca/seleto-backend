import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Request } from 'express';

// Runs after the global AuthGuard, which fills request.auth from the verified JWT.
@Injectable()
export class CompanyAccountGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const auth = context.switchToHttp().getRequest<Request>().auth;
    if (auth?.type !== 'COMPANY' || !auth.companyId) {
      throw new ForbiddenException('Only company accounts can perform this action');
    }
    return true;
  }
}
