import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { CompanyAccountGuard } from './company-account.guard';

const contextWith = (auth: unknown) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ auth }) }) }) as unknown as ExecutionContext;

describe('CompanyAccountGuard', () => {
  const guard = new CompanyAccountGuard();

  it('lets a company account through', () => {
    expect(guard.canActivate(contextWith({ type: 'COMPANY', companyId: 'c-1' }))).toBe(true);
  });

  it.each([
    ['a person account', { type: 'PERSON', profileId: 'p-1', companyId: null }],
    ['a person token that carries a company id', { type: 'PERSON', companyId: 'c-1' }],
    ['a company token without a company', { type: 'COMPANY', companyId: null }],
    ['no verified token', undefined],
  ])('answers 403 for %s', (_name, auth) => {
    expect(() => guard.canActivate(contextWith(auth))).toThrow(ForbiddenException);
  });
});
