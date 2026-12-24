import { catchError, concat, map, of, toArray } from 'rxjs';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { AccountService } from '../../core/services/account.service';
import { CartService } from '../../core/services/cart.service';
import { Product } from '../../core/models';
import { IconComponent } from '../admin/ui/icon.component';
import { ToastService } from '../admin/ui/feedback';
import { AccountState } from './account-state';

@Component({
  selector: 'app-account-wishlist',
  standalone: true,
  imports: [CurrencyPipe, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="acct-head"><div><h1>Wishlist</h1><p>Pieces you’ve saved for later.</p></div>
      @if (items().length > 1) { <button type="button" class="btn btn-ghost" (click)="addAll()" [disabled]="busy() === 'all'"><s-icon name="cart" [size]="16" />Add all to bag</button> }</header>

    @if (loading()) {
      <div class="wish-grid">@for (i of [1,2,3,4]; track i) { <div class="skeleton" style="height:300px"></div> }</div>
    } @else if (failed()) {
      <div class="card empty" role="alert"><div class="empty-icon"><s-icon name="alert" [size]="22" /></div><h3>Your wishlist couldn’t be loaded</h3><p>Check your connection, then try again.</p><button type="button" class="btn btn-primary" (click)="load()">Try again</button></div>
    } @else if (!items().length) {
      <div class="card empty">
        <div class="empty-icon"><s-icon name="star" [size]="22" /></div>
        <h3>Nothing saved yet</h3><p>Tap “Save” on any product to keep it here for later.</p>
        <a routerLink="/products" class="btn btn-primary">Explore the collection</a>
      </div>
    } @else {
      <div class="wish-grid">
        @for (p of items(); track p.id) {
          <article class="wish-card">
            <a class="wish-media" [routerLink]="['/products', p.slug]">
              <img [src]="p.primaryImageUrl || fallback" [alt]="p.name" loading="lazy" />
              @if (p.stockQuantity <= 0) { <span class="badge badge-neutral wish-flag">Sold out</span> }
              @else if (p.discountPrice && p.discountPrice < p.price) { <span class="badge badge-danger wish-flag">Sale</span> }
            </a>
            <button type="button" class="wish-remove" [attr.aria-label]="'Remove ' + p.name" title="Remove" (click)="remove(p)"><s-icon name="close" [size]="15" /></button>
            <div class="wish-body">
              <a [routerLink]="['/products', p.slug]"><strong>{{ p.name }}</strong></a>
              @if (p.categoryName) { <span class="sub">{{ p.categoryName }}</span> }
              <div class="wish-price">{{ p.effectivePrice | currency }}@if (p.discountPrice && p.discountPrice < p.price) { <span class="sub strike">{{ p.price | currency }}</span> }</div>
              <button type="button" class="btn btn-primary btn-sm" [disabled]="p.stockQuantity <= 0 || busy() === p.id" (click)="addToBag(p)">
                <s-icon name="cart" [size]="15" />{{ p.stockQuantity <= 0 ? 'Out of stock' : p.variants?.length ? 'Choose an option' : 'Move to bag' }}</button>
            </div>
          </article>
        }
      </div>
    }
  `
})
export class AccountWishlistComponent implements OnInit {
  private api = inject(AccountService);
  private cart = inject(CartService);
  private router = inject(Router);
  private toast = inject(ToastService);
  private state = inject(AccountState);
  items = signal<Product[]>([]);
  loading = signal(true);
  failed = signal(false);
  busy = signal<string | null>(null);
  readonly fallback = '/no-photo.svg';

  ngOnInit() { this.load(); }
  load() {
    this.loading.set(true); this.failed.set(false);
    this.api.wishlistProducts().subscribe({
      next: list => { this.items.set(list); this.loading.set(false); },
      error: () => { this.loading.set(false); this.failed.set(true); }
    });
  }

  remove(p: Product, quiet = false) {
    const before = this.items();
    this.items.set(before.filter(x => x.id !== p.id));
    this.api.removeFromWishlist(p.id).subscribe({
      next: () => { this.state.refresh(); if (!quiet) this.toast.success(`${p.name} removed.`, { label: 'Undo', run: () => this.restore(p) }); },
      error: err => { this.items.set(before); this.toast.error(err); }
    });
  }
  private restore(p: Product) {
    this.api.addToWishlist(p.id).subscribe({ next: () => { this.items.update(l => [p, ...l]); this.state.refresh(); }, error: err => this.toast.error(err) });
  }

  addToBag(p: Product) {
    if (p.variants?.length) { void this.router.navigate(['/products', p.slug]); return; }
    this.busy.set(p.id);
    this.cart.add(p.id, 1).subscribe({
      next: () => { this.busy.set(null); this.remove(p, true); this.toast.success(`${p.name} moved to your bag.`); },
      error: err => { this.busy.set(null); this.toast.error(err, 'That item couldn’t be added to your bag.'); }
    });
  }

  addAll() {
    const available = this.items().filter(p => p.stockQuantity > 0 && !p.variants?.length);
    if (!available.length) { this.toast.show('Open a product to choose its size or colour first.', 'error'); return; }
    this.busy.set('all');
    // One after the other: each answer carries the whole bag.
    concat(...available.map(p => this.cart.add(p.id, 1).pipe(map(() => true), catchError(() => of(false))))).pipe(toArray()).subscribe(results => {
      this.busy.set(null);
      const ok = results.filter(Boolean).length;
      if (!ok) this.toast.show('Those items couldn’t be added to your bag. Please try again.', 'error');
      else this.toast.success(ok === available.length ? `Added ${ok} item${ok === 1 ? '' : 's'} to your bag.` : `Added ${ok} of ${available.length} items to your bag.`);
    });
  }
}
