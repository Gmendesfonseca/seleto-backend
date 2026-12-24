import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { parsePage } from './pagination';

/** Rejects an out-of-range `page`/`limit` on every GET, also on routes that take only `limit`. */
@Injectable()
export class PaginationMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    parsePage(req.query);
    next();
  }
}
