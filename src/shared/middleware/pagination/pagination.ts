import {
  applyDecorators,
  BadRequestException,
  createParamDecorator,
  ExecutionContext,
} from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';
import { PaginatedList } from '../../interfaces/entities/pagination.interface';

export const MAX_PAGE_SIZE = 30;
// The maximum, so that a client which does not page loses as little as possible.
export const DEFAULT_PAGE_SIZE = MAX_PAGE_SIZE;

export interface Page {
  page: number;
  limit: number;
}

export const FIRST_PAGE: Page = { page: 1, limit: DEFAULT_PAGE_SIZE };

export function parsePage(query: Record<string, unknown>): Page {
  const page = parseInt(query.page as string, 10) || FIRST_PAGE.page;
  const limit = parseInt(query.limit as string, 10) || FIRST_PAGE.limit;
  if (page < 1 || limit < 1) {
    throw new BadRequestException('Page and limit must be positive');
  }
  if (limit > MAX_PAGE_SIZE) {
    throw new BadRequestException(`Limit must be less than or equal to ${MAX_PAGE_SIZE}`);
  }
  return { page, limit };
}

/** The `limit`/`offset` pair of a page, for a Sequelize query. */
export function pageWindow({ page, limit }: Page): { limit: number; offset: number } {
  return { limit, offset: (page - 1) * limit };
}

export function toPaginatedList<T>(data: T[], total: number, page: Page): PaginatedList<T> {
  return {
    data,
    meta: {
      total,
      currentPage: page.page,
      lastPage: Math.max(1, Math.ceil(total / page.limit)),
      perPage: page.limit,
    },
  };
}

export const RequestedPage = createParamDecorator((_: unknown, context: ExecutionContext) =>
  parsePage(context.switchToHttp().getRequest().query),
);

export const ApiPagination = () =>
  applyDecorators(
    ApiQuery({ name: 'page', required: false, type: Number }),
    ApiQuery({
      name: 'limit',
      required: false,
      type: Number,
      description: `Page size, ${DEFAULT_PAGE_SIZE} by default and at most ${MAX_PAGE_SIZE}`,
    }),
  );
