import { EMPTY, Observable, expand, map, reduce } from 'rxjs';
import { PagedResult } from '../models';

/** Reads a whole list, for pages that search and sort it in the browser. The API gives at most 100 at a time. */
export const allPages = <T>(get: (paging: { page: number; pageSize: number }) => Observable<PagedResult<T>>): Observable<T[]> => {
  const pageSize = 100;
  return get({ page: 1, pageSize }).pipe(
    expand((r, i) => r.items.length === pageSize && (i + 1) * pageSize < r.totalCount ? get({ page: i + 2, pageSize }) : EMPTY),
    map(r => r.items), reduce((all, items) => [...all, ...items], [] as T[]));
};
