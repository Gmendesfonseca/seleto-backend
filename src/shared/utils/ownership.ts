import { ForbiddenException, NotFoundException } from '@nestjs/common';

type Id = string | null | undefined;

// The id in the path is an account: naming someone else's answers 403 whether or not it exists.
export function assertSelf(targetId: Id, callerId: Id, message: string): void {
  if (!callerId || targetId !== callerId) {
    throw new ForbiddenException(message);
  }
}

// Another tenant's resource answers 404 so its existence is not disclosed.
export function assertOwner(ownerId: Id, callerId: Id, resource: string): void {
  if (!ownerId || !callerId || ownerId !== callerId) {
    throw new NotFoundException(`${resource} not found`);
  }
}

const OWNER_FIELDS = ['id', 'userId', 'user_id', 'companyId', 'company_id'];

// Update bodies are not whitelisted, so a resource could otherwise be moved to another account.
export function withoutOwnerFields<T extends object>(body: T): T {
  return Object.fromEntries(
    Object.entries(body).filter(([key]) => !OWNER_FIELDS.includes(key)),
  ) as T;
}
