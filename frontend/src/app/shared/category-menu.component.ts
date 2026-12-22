import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CategoryLinkPipe, categoryPath } from './category-link';
import { CategoryNode, Product } from '../core/models';
import { ProductService } from '../core/services/product.service';
import { TranslatePipe } from '../core/i18n/t.pipe';

type Preview = Product[] | 'loading' | 'failed';
/** Moving diagonally from the list to the preview crosses other rows; only a pause on a row switches to it. */
const HOVER_MS = 90;

/** The storefront category browser: a panel with a live preview under the header, or a full-screen sheet on phones. */
@Component({
  selector: 'app-category-menu',
  standalone: true,
  imports: [RouterLink, CurrencyPipe, TranslatePipe, CategoryLinkPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './category-menu.component.html',
  styleUrl: './category-menu.component.css'
})
export class CategoryMenuComponent {
  private ps = inject(ProductService);
  private router = inject(Router);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private destroyRef = inject(DestroyRef);

  readonly categories = input.required<CategoryNode[]>();
  readonly mobile = input(false);
  /** Opened with the keyboard: move focus into the list. */
  readonly takeFocus = input(false);
  /** `true` when focus should go back to the button that opened the menu. */
  readonly closed = output<boolean>();
  /** The mouse is over the panel (true) or has left it (false). */
  readonly hovering = output<boolean>();

  private dialog = viewChild<ElementRef<HTMLDialogElement>>('sheet');
  readonly active = linkedSignal<CategoryNode | undefined>(() => this.categories()[0]);
  /** Phone sheet: the categories opened so far, one per level. */
  readonly trail = signal<CategoryNode[]>([]);
  readonly level = computed(() => this.trail().at(-1));
  private previews = signal<Record<string, Preview>>({});
  readonly preview = computed<Preview>(() => this.previews()[this.active()?.id ?? ''] ?? 'loading');
  readonly products = computed(() => { const p = this.preview(); return Array.isArray(p) ? p : []; });
  private broken = signal<ReadonlySet<string>>(new Set());
  private hoverTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    afterNextRender(() => {
      if (this.mobile()) { this.dialog()?.nativeElement.showModal(); return; }
      this.load(this.active());
      if (this.takeFocus()) this.rows()[0]?.focus();
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.hoverTimer));
  }

  hover(c: CategoryNode, e: PointerEvent) {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(this.hoverTimer);
    this.hoverTimer = setTimeout(() => this.show(c), HOVER_MS);
  }
  cancelHover() { clearTimeout(this.hoverTimer); }
  show(c: CategoryNode) { this.active.set(c); this.load(c); }

  /** There is no hover on touch screens, so the first tap previews a category and the second opens it. */
  pick(c: CategoryNode, e: MouseEvent) {
    const touch = (e as PointerEvent).pointerType === 'touch';
    if (touch && this.touched !== c.id) { this.touched = c.id; this.show(c); e.preventDefault(); return; }
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    this.router.navigateByUrl(categoryPath(c.id, c.name));
    this.closed.emit(false);
  }
  private touched = '';

  onListKey(e: KeyboardEvent) {
    const rows = this.rows(), i = rows.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? (i + 1) % rows.length : e.key === 'ArrowUp' ? (i - 1 + rows.length) % rows.length
      : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    rows[to]?.focus();
    const c = this.categories()[to];
    if (c) this.show(c);
  }

  onFocusOut(e: FocusEvent) {
    const to = e.relatedTarget as HTMLElement | null;
    if (to && !this.host.nativeElement.contains(to) && !to.closest('.cat-trigger')) this.closed.emit(false);
  }

  open(c: CategoryNode) { this.trail.update(t => [...t, c]); this.toTop(); }
  back() { this.trail.update(t => t.slice(0, -1)); this.toTop(); }
  /** Esc steps back one level before it closes the sheet. */
  onCancel(e: Event) { e.preventDefault(); if (this.trail().length) this.back(); else this.closed.emit(true); }
  private toTop() { this.dialog()?.nativeElement.querySelector('.sheet-body')?.scrollTo(0, 0); this.dialog()?.nativeElement.querySelector<HTMLElement>('h2')?.focus(); }

  /** A category's own photo, or one from its products once those are loaded. */
  photo(c: CategoryNode, width: number): string {
    const loaded = this.previews()[c.id];
    const options = [c.imageUrl, ...(Array.isArray(loaded) ? loaded.map(p => this.source(p)) : [])];
    const url = options.find(u => u && !this.broken().has(u));
    return url ? this.sized(url, width) : '';
  }
  productPhoto(p: Product, width: number) { const u = this.source(p); return u && !this.broken().has(u) ? this.sized(u, width) : ''; }
  /** A photo that doesn't load is replaced by the next option or a plain tile. */
  onBroken(...urls: (string | undefined)[]) { this.broken.update(s => new Set([...s, ...urls.filter((u): u is string => !!u)])); }
  photoFailed(c: CategoryNode) {
    const loaded = this.previews()[c.id];
    const shown = [c.imageUrl, ...(Array.isArray(loaded) ? loaded.map(p => this.source(p)) : [])].find(u => u && !this.broken().has(u));
    this.onBroken(shown);
  }
  source(p: Product) { return p.primaryImageUrl ?? p.images?.find(i => i.isPrimary)?.url ?? p.images?.[0]?.url; }
  /** Unsplash can resize; other addresses are used as they are. */
  private sized(url: string, width: number) { return url.startsWith('https://images.unsplash.com/') ? url.replace(/([?&]w=)\d+/, `$1${width}`) : url; }

  private rows() { return [...this.host.nativeElement.querySelectorAll<HTMLElement>('.row')]; }

  private load(c?: CategoryNode) {
    if (!c) return;
    const have = this.previews()[c.id];
    if (have && have !== 'failed') return;
    const set = (v: Preview) => this.previews.update(p => ({ ...p, [c.id]: v }));
    set('loading');
    this.ps.getAll({ categoryId: c.id, page: 1, pageSize: 4 }).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: r => set(r.items), error: () => set('failed') });
  }
}
