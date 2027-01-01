import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, OnInit, computed, inject, input, signal, viewChild } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { NavigationEnd, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, distinctUntilChanged, filter, map, of, switchMap, tap } from 'rxjs';
import { ProductService } from '../core/services/product.service';
import { categoryPath } from './category-link';
import { CategoryNode, Product } from '../core/models';

const RECENT_KEY = 'everyday.recentSearches';
const FALLBACK = '/no-photo.svg';

interface CategoryHit { id: string; name: string; path: string; count: number; }
type Option = { kind: 'recent'; text: string } | { kind: 'category'; hit: CategoryHit } | { kind: 'product'; product: Product } | { kind: 'all' };

/**
 * Header search: live product suggestions, matching categories, recent searches and keyboard navigation.
 * "/" or Ctrl/⌘+K focuses it from anywhere. On small screens it opens full screen.
 */
@Component({
  selector: 'app-global-search',
  standalone: true,
  imports: [CurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './global-search.component.html',
  styleUrl: './global-search.component.css'
})
export class GlobalSearchComponent implements OnInit {
  categories = input<CategoryNode[]>([]);
  private products = inject(ProductService);
  private router = inject(Router);
  private host = inject(ElementRef<HTMLElement>);
  private destroyRef = inject(DestroyRef);
  private inputEl = viewChild<ElementRef<HTMLInputElement>>('field');
  readonly fallback = FALLBACK;
  readonly isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  query = signal('');
  open = signal(false);
  mobileOpen = signal(false);
  loading = signal(false);
  failed = signal(false);
  results = signal<Product[]>([]);
  total = signal(0);
  active = signal(-1);
  recent = signal<string[]>(this.readRecent());
  /** What the suggestions are for, when nothing matches what was typed. */
  shownFor = signal('');
  private search$ = new Subject<string>();

  trimmed = computed(() => this.query().trim());
  /** Every category flattened with its path, for matching by name. */
  private allCategories = computed(() => {
    const out: CategoryHit[] = [];
    const walk = (list: CategoryNode[], path: string[]) => list.forEach(n => { const p = [...path, n.name]; out.push({ id: n.id, name: n.name, path: p.join(' › '), count: n.totalProductCount }); walk(n.children, p); });
    walk(this.categories(), []);
    return out;
  });
  categoryHits = computed(() => {
    const q = this.trimmed().toLowerCase();
    if (q.length < 2) return [];
    return this.allCategories().filter(c => c.name.toLowerCase().includes(q)).sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q))).slice(0, 4);
  });
  topCategories = computed(() => this.categories().slice(0, 6));
  /** Options in visual order, for arrow-key navigation. */
  options = computed<Option[]>(() => {
    if (this.trimmed().length < 2) return this.recent().map(text => ({ kind: 'recent', text }) as Option);
    return [
      ...this.categoryHits().map(hit => ({ kind: 'category', hit }) as Option),
      ...this.results().map(product => ({ kind: 'product', product }) as Option),
      { kind: 'all' } as Option
    ];
  });

  ngOnInit() {
    this.search$.pipe(
      map(q => q.trim()), debounceTime(220), distinctUntilChanged(),
      tap(q => { this.active.set(-1); if (q.length < 2) { this.results.set([]); this.shownFor.set(''); this.total.set(0); this.loading.set(false); } }),
      filter(q => q.length >= 2),
      tap(() => { this.loading.set(true); this.failed.set(false); }),
      // switchMap drops responses for queries the user has already typed past.
      switchMap(q => this.products.getAll({ search: q, pageSize: 6 }).pipe(catchError(() => { this.failed.set(true); return of({ items: [] as Product[], totalCount: 0, shownFor: '' }); }))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(r => { this.results.set(r.items); this.shownFor.set(r.shownFor ?? ''); this.total.set(r.totalCount); this.loading.set(false); });

    this.router.events.pipe(filter(e => e instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.close());
  }

  onInput(v: string) { this.query.set(v); this.open.set(true); this.search$.next(v); }
  focus() {
    // On small screens the field is invisible until opened; reaching it (e.g. with Tab) opens it properly.
    if (matchMedia('(max-width: 900px)').matches && !this.mobileOpen()) { this.mobileOpen.set(true); document.body.style.overflow = 'hidden'; }
    this.open.set(true);
  }

  /** Keyboard: arrows move, Enter opens the highlighted option (or searches), Esc closes. */
  onKey(e: KeyboardEvent) {
    const n = this.options().length;
    if (e.key === 'ArrowDown') { e.preventDefault(); this.open.set(true); this.active.set(n ? (this.active() + 1) % n : -1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.active.set(n ? (this.active() - 1 + n) % n : -1); }
    else if (e.key === 'Enter') { e.preventDefault(); const o = this.options()[this.active()]; o ? this.choose(o) : this.submit(); }
    else if (e.key === 'Escape') { e.preventDefault(); this.query() && this.open() ? this.clear(false) : this.close(true); }
  }

  choose(o: Option) {
    if (o.kind === 'recent') { this.onInput(o.text); this.submit(o.text); return; }
    if (o.kind === 'category') { this.remember(this.trimmed()); this.openCategory(o.hit.id, o.hit.name); return; }
    if (o.kind === 'product') { this.remember(this.trimmed()); this.router.navigate(['/products', o.product.slug]); return; }
    this.submit();
  }
  openCategory(id: string, name: string) { this.router.navigateByUrl(categoryPath(id, name)); }
  submit(q = this.trimmed()) {
    if (!q) return;
    this.remember(q);
    this.router.navigate(['/products'], { queryParams: { search: q } });
  }
  clear(refocus = true) { this.onInput(''); if (refocus) this.inputEl()?.nativeElement.focus(); }
  close(blur = false) { this.open.set(false); if (this.mobileOpen()) document.body.style.overflow = ''; this.mobileOpen.set(false); this.active.set(-1); if (blur) this.inputEl()?.nativeElement.blur(); }
  /** Focus synchronously inside the tap: mobile browsers only show the keyboard when focus happens in the gesture. */
  openMobile() { this.inputEl()?.nativeElement.focus(); this.mobileOpen.set(true); this.open.set(true); document.body.style.overflow = 'hidden'; }

  optionIndex(o: Option) { return this.options().indexOf(o); }
  categoryOption(hit: CategoryHit) { return this.options().find(o => o.kind === 'category' && o.hit === hit)!; }
  productOption(p: Product) { return this.options().find(o => o.kind === 'product' && o.product === p)!; }
  recentOption(text: string) { return this.options().find(o => o.kind === 'recent' && o.text === text)!; }
  allOption() { return this.options().find(o => o.kind === 'all')!; }

  /** Splits text around the query so matches can be highlighted without innerHTML. */
  parts(text: string) {
    // Each word on its own ("car vacuum" marks both), or the words shown instead of what was typed.
    const words = (this.shownFor() || this.trimmed()).toLowerCase().split(/\s+/).filter(Boolean).sort((a, b) => b.length - a.length);
    if (!words.length) return [{ t: text, m: false }];
    const find = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    return text.split(find).filter(Boolean).map(t => ({ t, m: words.includes(t.toLowerCase()) }));
  }

  removeRecent(text: string, e: Event) { e.stopPropagation(); this.saveRecent(this.recent().filter(r => r !== text)); }
  clearRecent() { this.saveRecent([]); }
  private remember(q: string) { if (q.length >= 2) this.saveRecent([q, ...this.recent().filter(r => r.toLowerCase() !== q.toLowerCase())].slice(0, 6)); }
  private saveRecent(list: string[]) { this.recent.set(list); try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* storage unavailable */ } }
  private readRecent(): string[] { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 6) : []; } catch { return []; } }

  @HostListener('document:keydown', ['$event'])
  shortcut(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      if (matchMedia('(max-width: 900px)').matches) this.openMobile(); else { this.inputEl()?.nativeElement.focus(); this.open.set(true); }
    }
  }
  @HostListener('document:mousedown', ['$event'])
  outside(e: MouseEvent) { if (this.open() && !this.mobileOpen() && !this.host.nativeElement.contains(e.target as Node)) this.close(); }
}
