import { BadRequestException } from '@nestjs/common';
import { pageWindow, parsePage, toPaginatedList } from './pagination';

describe('pagination', () => {
  it('defaults to the first page at the maximum size', () => {
    expect(parsePage({})).toEqual({ page: 1, limit: 30 });
  });

  it('turns a page into limit and offset', () => {
    expect(pageWindow(parsePage({ page: '3', limit: '5' }))).toEqual({ limit: 5, offset: 10 });
  });

  it.each([{ limit: '31' }, { limit: '-1' }, { page: '-2' }])('rejects %o', (query) => {
    expect(() => parsePage(query)).toThrow(BadRequestException);
  });

  it('describes the page against the total', () => {
    expect(toPaginatedList(['a'], 11, { page: 2, limit: 10 }).meta).toEqual({
      total: 11,
      currentPage: 2,
      lastPage: 2,
      perPage: 10,
    });
    expect(toPaginatedList([], 0, { page: 1, limit: 10 }).meta.lastPage).toBe(1);
  });
});
