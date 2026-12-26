import { createHash } from 'node:crypto';

// For high-entropy random tokens only: a fast hash is enough and keeps them indexable.
export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');
