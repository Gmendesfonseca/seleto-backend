import { Jwt } from './jwt.interface';

declare module 'express' {
  export interface Request {
    auth?: Jwt;
    // Set by AuthGuard from the verified token; never from a request header.
    companyId?: string;
  }
}
