import { Component, OnInit } from '@angular/core';
import { RouterLink, ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ProductService, CategoryService } from '../../core/services';
import { Product, Category, PagedResult } from '../../core/models';
import { CurrencyPipe, NgFor, NgIf } from '@angular/common';

@Component({
  selector: 'app-products', standalone: true,
  imports: [RouterLink, FormsModule, CurrencyPipe, NgFor, NgIf],
  template: `
  <section class="catalog-intro"><div><span class="eyebrow">Find your everyday</span><h1>Shop the collection</h1><p>Useful, beautiful things for home and life.</p></div><span class="result-count" *ngIf="result">{{result.totalCount}} thoughtfully chosen pieces</span></section>
  <div class="catalog-layout">
    <aside class="filters surface"><h2>Refine your search</h2><label class="field-label" for="catalog-search">Search</label><input id="catalog-search" [(ngModel)]="search" (keyup.enter)="applyFilters()" placeholder="What are you looking for?" class="field search-field" /><label class="field-label" for="catalog-category">Category</label><select id="catalog-category" [(ngModel)]="categoryId" class="field"><option value="">All categories</option><option *ngFor="let c of categories" [value]="c.id">{{c.name}}</option></select><button (click)="applyFilters()" class="button-primary apply-button">Show results</button><button *ngIf="search || categoryId" (click)="clearFilters()" class="button-quiet clear-button">Clear filters</button></aside>
    <section class="catalog-results" aria-live="polite">
      <div class="results-toolbar"><span>{{search ? 'Results for “' + search + '”' : categoryName || 'All products'}}</span><span *ngIf="result">{{result.totalCount}} items</span></div>
      <div *ngIf="loading" class="loading-panel">Curating your results…</div>
      <div *ngIf="error && !loading" class="empty-state"><p>{{error}}</p><button class="button-secondary" (click)="load()">Try again</button></div>
      <div *ngIf="!loading && !error && result?.items?.length" class="product-grid">
        <a *ngFor="let p of result?.items" [routerLink]="['/products', p.id]" class="product-card"><div class="product-image-wrap"><span class="product-badge" *ngIf="p.isFeatured">Featured</span><img [src]="p.primaryImageUrl || fallbackImage" [alt]="p.name" class="product-image" loading="lazy" /></div><div class="product-title">{{p.name}}</div><div class="product-meta" *ngIf="p.categoryName">{{p.categoryName}}</div><div class="product-price">{{p.effectivePrice | currency}}<span class="product-price-old" *ngIf="p.discountPrice && p.discountPrice < p.price">{{p.price | currency}}</span></div></a>
      </div>
      <div *ngIf="!loading && !error && !result?.items?.length" class="empty-state"><h3>No pieces found</h3><p>Try another search or clear your filters to explore the full collection.</p><button (click)="clearFilters()" class="button-secondary">See all products</button></div>
      <div class="pagination" *ngIf="!loading && result && result.totalPages > 1"><button (click)="prev()" [disabled]="page<=1" class="button-secondary">← Previous</button><span>Page {{page}} of {{result.totalPages}}</span><button (click)="next()" [disabled]="page>=result.totalPages" class="button-secondary">Next →</button></div>
    </section>
  </div>
  `,
  styles: [`
    .catalog-intro{display:flex;justify-content:space-between;align-items:flex-end;padding:24px 0 34px}.catalog-intro h1{margin:7px 0 5px}.catalog-intro p{color:var(--muted);margin:0}.result-count{font-size:12px;color:var(--muted);padding-bottom:5px}.catalog-layout{display:grid;grid-template-columns:225px 1fr;gap:32px}.filters{padding:20px;height:max-content}.filters h2{font-size:16px;margin:0 0 18px}.filters .field-label:not(:first-of-type){margin-top:17px}.apply-button{width:100%;margin-top:20px}.clear-button{width:100%;margin-top:5px}.results-toolbar{height:43px;display:flex;align-items:flex-start;justify-content:space-between;font-size:12px;color:var(--muted)}.loading-panel{padding:70px 0;text-align:center;color:var(--muted)}.pagination{display:flex;justify-content:center;align-items:center;gap:18px;margin-top:34px}.pagination span{font-size:12px;color:var(--muted)}@media(max-width:760px){.catalog-intro{padding:12px 0 22px}.catalog-layout{grid-template-columns:1fr;gap:20px}.filters{display:grid;grid-template-columns:1fr 1fr;gap:0 12px;padding:15px}.filters h2{grid-column:1/-1;margin-bottom:12px}.filters .field-label:not(:first-of-type){margin-top:0}.filters .search-field,.filters .field-label:first-of-type{grid-column:1}.filters .search-field{grid-row:3}.filters .field-label:nth-of-type(2){grid-column:2;grid-row:2}.filters select{grid-column:2;grid-row:3}.apply-button{grid-column:1;margin-top:12px}.clear-button{grid-column:2;margin-top:12px}.result-count{display:none}}
  `]
})
export class ProductsComponent implements OnInit {
  result: PagedResult<Product> | null = null;
  categories: Category[] = [];
  search = ''; categoryId = ''; page = 1; pageSize = 12;
  loading = true; error = ''; featuredOnly = false;
  readonly fallbackImage = 'https://images.unsplash.com/photo-1490312278390-ab64016e0aa9?auto=format&fit=crop&w=800&q=80';
  constructor(private ps: ProductService, private cs: CategoryService, private route: ActivatedRoute) {}
  get categoryName() { return this.categories.find(c => c.id === this.categoryId)?.name ?? ''; }
  ngOnInit() {
    this.cs.getAll({ pageSize: 100 }).subscribe({ next: r => this.categories = r.items, error: () => this.categories = [] });
    this.route.queryParamMap.subscribe(params => {
      this.search = params.get('search') ?? '';
      this.featuredOnly = params.get('featured') === 'true';
      this.page = 1;
      this.load();
    });
  }
  applyFilters() { this.page = 1; this.load(); }
  clearFilters() { this.search = ''; this.categoryId = ''; this.page = 1; this.load(); }
  load() {
    this.loading = true; this.error = '';
    this.ps.getAll({ page: this.page, pageSize: this.pageSize, search: this.search || undefined, categoryId: this.categoryId || undefined, featured: this.featuredOnly || undefined }).subscribe({
      next: r => { this.result = r; this.loading = false; },
      error: () => { this.error = 'We couldn’t load products right now.'; this.loading = false; }
    });
  }
  prev() { if (this.page > 1) { this.page--; this.load(); } }
  next() { if (this.result && this.page < this.result.totalPages) { this.page++; this.load(); } }
}
