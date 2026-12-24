import { Subscription } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { allPages } from '../../../core/services/all-pages';
import { LiveService } from '../../../core/services/live.service';
import { StoreSettingsService } from '../../../core/services/store-settings.service';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal, DestroyRef } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { saveFile, today } from '../../../shared/save-file';
import { ProductService } from '../../../core/services/product.service';
import { CategoryService } from '../../../core/services/category.service';
import { BrandService } from '../../../core/services/brand.service';
import { UploadService } from '../../../core/services/upload.service';
import { Brand, Category, Product } from '../../../core/models';
import { IconComponent } from '../ui/icon.component';
import { DrawerComponent } from '../ui/drawer.component';
import { PaginationComponent } from '../ui/pagination.component';
import { RichEditorComponent } from '../ui/rich-editor.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { ProductOptions, VariantEditorComponent, optionsOf, optionsProblem } from './variant-editor.component';
import { ProductImportComponent } from './product-import.component';
import { debounce, stockTone } from '../ui/labels';

interface ProductForm {
  name: string; sku: string; barcode: string; description: string; price: number | null; discountPrice: number | null; stockQuantity: number | null;
  categoryId: string; brandId: string; images: string[]; isActive: boolean; isFeatured: boolean; costPrice: number | null; lowStockThreshold: number | null; options: ProductOptions | null;
}
const emptyForm = (): ProductForm => ({ name: '', sku: '', barcode: '', description: '', price: null, discountPrice: null, stockQuantity: 0, categoryId: '', brandId: '', images: [], isActive: true, isFeatured: false, costPrice: null, lowStockThreshold: null, options: null });

@Component({
  selector: 'app-admin-products',
  standalone: true,
  imports: [VariantEditorComponent, ProductImportComponent, CurrencyPipe, FormsModule, IconComponent, DrawerComponent, PaginationComponent, RichEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-products.component.html'
})
export class AdminProductsComponent implements OnInit {
  private store = inject(StoreSettingsService);
  readonly currencySymbol = this.store.currencySymbol;
  /** The store's own warning level, for products without one. */
  readonly usualLow = computed(() => this.store.settings().lowStockThreshold);
  tone(p: Product) { return stockTone(p.stockQuantity, p.lowStockThreshold ?? this.usualLow()); }
  private svc = inject(ProductService);
  private categoriesSvc = inject(CategoryService);
  private brandsSvc = inject(BrandService);
  private upload = inject(UploadService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  items = signal<Product[]>([]);
  total = signal(0);
  loading = signal(true);
  categories = signal<Category[]>([]);
  brands = signal<Brand[]>([]);

  // filters
  search = signal('');
  categoryId = signal('');
  status = signal<'' | 'true' | 'false'>('');
  stock = signal<'' | 'in' | 'low' | 'out'>('');
  sort = signal('newest');
  page = signal(1);
  pageSize = signal(20);
  hasFilters = computed(() => !!(this.search() || this.categoryId() || this.status() || this.stock()));

  // selection
  selected = signal<Set<string>>(new Set());
  allSelected = computed(() => this.items().length > 0 && this.items().every(p => this.selected().has(p.id)));
  busyIds = signal<Set<string>>(new Set());

  // editor
  drawerOpen = signal(false);
  editing = signal<Product | null>(null);
  form = signal<ProductForm>(emptyForm());
  private snapshot = '';
  saving = signal(false);
  submitted = signal(false);
  uploading = signal(false);
  imageUrl = '';
  errors = computed(() => {
    const f = this.form(), e: Record<string, string> = {};
    if (!f.name.trim()) e['name'] = 'Give the product a name.';
    if (!f.sku.trim()) e['sku'] = 'A SKU is required.';
    if (!f.categoryId) e['categoryId'] = 'Choose a category.';
    if (f.price === null || f.price < 0) e['price'] = 'Enter a price of 0 or more.';
    if (f.discountPrice !== null && f.price !== null && (f.discountPrice < 0 || f.discountPrice >= f.price)) e['discountPrice'] = 'Sale price must be lower than the price.';
    if (f.costPrice !== null && f.costPrice < 0) e['costPrice'] = 'Enter a cost of 0 or more.';
    if (f.options) { const problem = optionsProblem(f.options); if (problem) e['options'] = problem; }
    else if (f.stockQuantity === null || f.stockQuantity < 0 || !Number.isInteger(f.stockQuantity)) e['stockQuantity'] = 'Enter a whole number of 0 or more.';
    return e;
  });
  saving$ = computed(() => this.form().price && this.form().discountPrice ? Math.round((1 - this.form().discountPrice! / this.form().price!) * 100) : 0);

  readonly Math = Math;
  readonly isAdmin = inject(AuthService).isAdmin;
  importing = signal(false);
  margin = computed(() => { const f = this.form(), price = f.discountPrice ?? f.price; return price && f.costPrice !== null ? Math.round((1 - f.costPrice / price) * 100) : null; });
  exporting = signal(false);
  exportCsv() {
    this.exporting.set(true);
    this.svc.exportCsv().subscribe({
      next: file => { this.exporting.set(false); saveFile(file, `products-${today()}.csv`); },
      error: () => { this.exporting.set(false); this.toast.show('The products could not be exported.', 'error'); }
    });
  }
  /** Em-space indent so native <option>s show the category hierarchy. */
  pad(depth: number) { return ' '.repeat(Math.max(0, (depth || 1) - 1)); }
  clearSelection() { this.selected.set(new Set()); }
  readonly sorts = [
    { value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' },
    { value: 'name', label: 'Name A–Z' }, { value: 'name_desc', label: 'Name Z–A' },
    { value: 'price_asc', label: 'Price: low to high' }, { value: 'price_desc', label: 'Price: high to low' },
    { value: 'stock_asc', label: 'Stock: lowest first' }, { value: 'stock_desc', label: 'Stock: highest first' }
  ];

  private searchLater = debounce(() => { this.page.set(1); this.load(); }, 300);

  constructor() { inject(LiveService).on(['products', 'catalog'], inject(DestroyRef), () => { if (!this.selected().size) this.load(); }); }
  ngOnInit() {
    allPages(p => this.categoriesSvc.getAll(p)).subscribe({ next: list => this.categories.set(list), error: () => undefined });
    allPages(p => this.brandsSvc.getAll(p)).subscribe({ next: list => this.brands.set(list), error: () => undefined });
    // Also when a link or the command palette points here while the page is already open.
    let first = true;
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(q => { if (first || q.keys.length) this.open(q, first); first = false; });
  }
  private destroy = inject(DestroyRef);
  private open(q: ParamMap, first: boolean) {
    if (q.has('stock') || q.has('category')) { this.search.set(''); this.status.set(''); this.page.set(1); this.stock.set((q.get('stock') ?? '') as 'low'); this.categoryId.set(q.get('category') ?? ''); }
    if (first || q.has('stock') || q.has('category')) this.load();
    if (q.get('new')) { this.openCreate(); this.router.navigate([], { queryParams: {}, replaceUrl: true }); }
    const editId = q.get('edit');
    if (editId) {
      this.svc.get(editId).subscribe({ next: p => this.openEdit(p), error: () => this.toast.show('That product could not be found.', 'error') });
      this.router.navigate([], { queryParams: {}, replaceUrl: true });
    }
  }

  private request?: Subscription;
  load() {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.request = this.svc.getAll({ page: this.page(), pageSize: this.pageSize(), search: this.search().trim(), categoryId: this.categoryId(), active: this.status(), stock: this.stock(), sort: this.sort() })
      .subscribe({
        next: r => { this.items.set(r.items); this.total.set(r.totalCount); this.loading.set(false); this.selected.set(new Set()); },
        error: err => { this.loading.set(false); this.toast.error(err, 'Products could not be loaded.'); }
      });
  }
  onSearch(v: string) { this.search.set(v); this.searchLater(); }
  setFilter(fn: () => void) { fn(); this.page.set(1); this.load(); }
  clearFilters() { this.search.set(''); this.categoryId.set(''); this.status.set(''); this.stock.set(''); this.page.set(1); this.load(); }
  goTo(p: number) { this.page.set(p); this.load(); }
  setPageSize(s: number) { this.pageSize.set(s); this.page.set(1); this.load(); }

  // ---- selection & bulk
  toggleOne(id: string) { const s = new Set(this.selected()); s.has(id) ? s.delete(id) : s.add(id); this.selected.set(s); }
  toggleAll() { this.selected.set(this.allSelected() ? new Set() : new Set(this.items().map(p => p.id))); }
  async bulk(action: 'activate' | 'deactivate' | 'delete') {
    const targets = this.items().filter(p => this.selected().has(p.id));
    if (!targets.length) return;
    if (action === 'delete' && !await this.confirm.ask({ title: `Delete ${targets.length} product${targets.length > 1 ? 's' : ''}?`, message: 'They’ll be removed from the store and from this list. Past orders keep their details.', confirmLabel: 'Delete', danger: true })) return;
    const calls = targets.map(p => action === 'delete' ? this.svc.delete(p.id) : this.svc.update(p.id, this.payload(p, { isActive: action === 'activate' })));
    forkJoin(calls).subscribe({
      next: () => { this.toast.success(`${targets.length} product${targets.length > 1 ? 's' : ''} ${action === 'delete' ? 'deleted' : action === 'activate' ? 'published' : 'hidden'}.`); if (action === 'delete' && targets.length === this.items().length && this.page() > 1) this.page.update(x => x - 1); this.load(); },
      error: err => { this.toast.error(err, 'Some products could not be updated.'); this.load(); }
    });
  }

  // ---- inline toggles
  quickToggle(p: Product, field: 'isActive' | 'isFeatured') {
    const ids = new Set(this.busyIds()); ids.add(p.id); this.busyIds.set(ids);
    const value = !p[field];
    this.svc.update(p.id, this.payload(p, { [field]: value })).subscribe({
      next: updated => {
        this.items.update(list => list.map(x => x.id === p.id ? updated : x));
        this.toast.success(field === 'isActive' ? `${p.name} is now ${value ? 'live in the store' : 'hidden from the store'}.` : `${p.name} ${value ? 'added to' : 'removed from'} featured.`);
        this.unbusy(p.id);
      },
      error: err => { this.toast.error(err); this.unbusy(p.id); }
    });
  }
  private unbusy(id: string) { const ids = new Set(this.busyIds()); ids.delete(id); this.busyIds.set(ids); }

  async remove(p: Product) {
    if (!await this.confirm.ask({ title: `Delete “${p.name}”?`, message: 'It will be removed from the store. Past orders keep their details.', confirmLabel: 'Delete product', danger: true })) return;
    this.svc.delete(p.id).subscribe({
      next: () => { this.toast.success(`${p.name} deleted.`); if (this.items().length === 1 && this.page() > 1) this.page.update(x => x - 1); this.load(); },
      error: err => this.toast.error(err, 'The product could not be deleted.')
    });
  }

  // ---- editor
  openCreate() { this.editing.set(null); this.setForm(emptyForm()); this.drawerOpen.set(true); }
  openEdit(p: Product) {
    this.editing.set(p);
    this.setForm({ name: p.name, sku: p.sku, barcode: p.barcode ?? '', description: p.description ?? '', price: p.price, discountPrice: p.discountPrice ?? null, stockQuantity: p.stockQuantity,
      categoryId: p.categoryId, brandId: p.brandId ?? '', images: [...(p.images ?? [])].sort((a, b) => a.sortOrder - b.sortOrder).map(i => i.url), isActive: p.isActive, isFeatured: p.isFeatured, costPrice: p.costPrice ?? null, lowStockThreshold: p.lowStockThreshold ?? null, options: optionsOf(p) });
    this.drawerOpen.set(true);
  }
  duplicate(p: Product) {
    this.openEdit(p);
    this.editing.set(null);
    this.form.update(f => ({ ...f, name: `${f.name} (copy)`, sku: `${f.sku}-COPY`, barcode: '', isActive: false, options: optionsOf(p, true) }));
  }
  private setForm(f: ProductForm) { this.form.set(f); this.snapshot = JSON.stringify(f); this.submitted.set(false); this.imageUrl = ''; this.uploads?.unsubscribe(); this.uploading.set(false); }
  /** Belongs to the form on screen: opening another product drops it. */
  private uploads?: Subscription;
  patch(change: Partial<ProductForm>) { this.form.update(f => ({ ...f, ...change })); }
  num(v: unknown): number | null { return v === '' || v === null || v === undefined || Number.isNaN(+v!) ? null : +v!; }

  async closeDrawer() {
    if (JSON.stringify(this.form()) !== this.snapshot && !await this.confirm.ask({ title: 'Discard changes?', message: 'You have unsaved changes to this product.', confirmLabel: 'Discard', danger: true })) return;
    this.drawerOpen.set(false);
  }

  save(publish?: boolean) {
    if (this.uploading()) return;
    this.submitted.set(true);
    if (publish !== undefined) this.patch({ isActive: publish });
    if (Object.keys(this.errors()).length) { this.toast.show('Please fix the highlighted fields.', 'error'); return; }
    const f = this.form();
    const body = { name: f.name.trim(), sku: f.sku.trim(), barcode: f.barcode.trim() || null, description: f.description.trim() || null, price: f.price, discountPrice: f.discountPrice, stockQuantity: f.stockQuantity,
      categoryId: f.categoryId, brandId: f.brandId || null, imageUrls: f.images, isActive: f.isActive, isFeatured: f.isFeatured, costPrice: f.costPrice, lowStockThreshold: f.lowStockThreshold,
      stockWas: this.editing()?.stockQuantity, option1Name: f.options?.option1Name.trim() || null, option2Name: f.options?.option2Name.trim() || null,
      variants: (f.options?.variants ?? []).map(v => ({ ...v, option2: v.option2 || null, sku: v.sku.trim() || null, barcode: v.barcode.trim() || null, priceExtra: v.priceExtra ?? 0, imageUrl: v.imageUrl || null })) };
    const edit = this.editing();
    this.saving.set(true);
    (edit ? this.svc.update(edit.id, body) : this.svc.create(body)).subscribe({
      next: p => { this.saving.set(false); this.snapshot = JSON.stringify(this.form()); this.drawerOpen.set(false); this.toast.success(edit ? `${p.name} saved.` : `${p.name} created.`); this.load(); },
      error: err => { this.saving.set(false); this.toast.error(err, 'The product could not be saved.'); }
    });
  }

  // ---- images
  addImageUrl() {
    const url = this.imageUrl.trim();
    if (!/^(https?:\/\/|\/)/.test(url)) { this.toast.show('Enter an image URL starting with https:// or /', 'error'); return; }
    if (this.form().images.includes(url)) return;
    this.patch({ images: [...this.form().images, url] }); this.imageUrl = '';
  }
  onFiles(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    this.uploading.set(true);
    this.uploads = forkJoin(files.map(f => this.upload.image(f))).subscribe({
      next: urls => { this.patch({ images: [...this.form().images, ...urls] }); this.uploading.set(false); this.toast.success(`${urls.length} image${urls.length > 1 ? 's' : ''} uploaded.`); },
      error: err => { this.uploading.set(false); this.toast.error(err, 'The image could not be uploaded.'); }
    });
  }
  moveImage(i: number, delta: number) {
    const imgs = [...this.form().images]; const j = i + delta;
    if (j < 0 || j >= imgs.length) return;
    [imgs[i], imgs[j]] = [imgs[j], imgs[i]]; this.patch({ images: imgs });
  }
  makePrimary(i: number) { const imgs = [...this.form().images]; const [img] = imgs.splice(i, 1); this.patch({ images: [img, ...imgs] }); }
  removeImage(i: number) { this.patch({ images: this.form().images.filter((_, k) => k !== i) }); }

  toggleOptions() { this.patch({ options: this.form().options ? null : optionsOf(this.editing()) ?? { option1Name: 'Size', option2Name: '', variants: [] } }); }

  storeLink(p: Product) { return `/products/${p.slug}`; }

  private payload(p: Product, change: Partial<{ isActive: boolean; isFeatured: boolean }>) {
    return { name: p.name, sku: p.sku, barcode: p.barcode ?? null, description: p.description ?? null, price: p.price, discountPrice: p.discountPrice ?? null, stockQuantity: p.stockQuantity,
      categoryId: p.categoryId, brandId: p.brandId ?? null, imageUrls: [...(p.images ?? [])].sort((a, b) => a.sortOrder - b.sortOrder).map(i => i.url),
      // Without `variants` the API leaves the options as they are.
      isActive: p.isActive, isFeatured: p.isFeatured, costPrice: p.costPrice ?? null, lowStockThreshold: p.lowStockThreshold ?? null, stockWas: p.stockQuantity, option1Name: p.option1Name ?? null, option2Name: p.option2Name ?? null, ...change };
  }
}
