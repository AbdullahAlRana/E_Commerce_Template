import { Pipe, PipeTransform } from '@angular/core';
import { UrlMatchResult, UrlSegment } from '@angular/router';

/**
 * A category's address, e.g. "/category/home-living-19e41ee3". The name is for people and search engines;
 * the last part is the start of the category's id, so links keep working after a rename.
 * The API builds the same address for the sitemap (SearchFeedService.CategoryPath).
 */
export function categoryPath(id: string, name = '') {
  const slug = name.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100).replace(/-+$/, '');
  return `/category/${slug ? slug + '-' : ''}${id.replace(/-/g, '').slice(0, 8)}`;
}

@Pipe({ name: 'categoryLink', standalone: true })
export class CategoryLinkPipe implements PipeTransform {
  transform(id: string, name?: string) { return categoryPath(id, name); }
}

/** One route for /products and /category/…, so filtering doesn't rebuild the page. */
export function catalogMatcher(url: UrlSegment[]): UrlMatchResult | null {
  if (url.length === 1 && url[0].path === 'products') return { consumed: url };
  if (url.length === 2 && url[0].path === 'category') return { consumed: url, posParams: { category: url[1] } };
  return null;
}
