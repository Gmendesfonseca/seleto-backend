import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { Jwt } from 'src/shared/interfaces/jwt.interface';
import { SECURED_KEY, TokenType } from 'src/shared/utils/constants';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    this.logger.debug('AuthGuard.canActivate: called');

    const isPublic = this.reflector.getAllAndOverride<boolean>(SECURED_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      this.logger.debug('AuthGuard.canActivate: public endpoint, skipping authentication');
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractTokenFromHeader(request);
    if (!token) {
      this.logger.debug('AuthGuard.canActivate: no token found');
      throw new UnauthorizedException({
        code: 401,
        icTrace: 'T001',
        message: 'Auth?',
      });
    }
    try {
      const payload = await this.jwtService.verifyAsync<Jwt>(token);
      if (payload.typ !== TokenType.ACCESS) {
        throw new UnauthorizedException('Not an access token');
      }
      request.auth = payload;
      this.logger.debug('AuthGuard.canActivate: authenticated');
    } catch (e) {
      console.error(e);
      this.logger.debug('AuthGuard.canActivate: token invalid');
      throw new UnauthorizedException({
        code: 401,
        icTrace: 'T002',
        message: 'Token Invalid',
      });
    }
    this.bindCompanyContext(request);
    return true;
  }

  // The company comes from the verified token. A companyid header is tolerated only when it
  // names that same company; anything else is a spoof attempt.
  private bindCompanyContext(request: Request): void {
    const tokenCompanyId = request.auth?.companyId ?? undefined;
    const headerCompanyId = request.headers['companyid'];
    if (headerCompanyId !== undefined && headerCompanyId !== tokenCompanyId) {
      throw new ForbiddenException('companyid header does not match the authenticated company');
    }
    request.companyId = tokenCompanyId;
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const authHeader = request.headers['authorization'] || request.headers.authorization;
    const [type, token] = authHeader?.split(' ') ?? [];
    this.logger.debug(
      `AuthGuard.extractTokenFromHeader: type=${type}, token=${token ? '[REDACTED]' : 'undefined'}`,
    );
    return type === 'Bearer' ? token : undefined;
  }
}
