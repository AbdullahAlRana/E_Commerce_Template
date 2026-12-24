import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Product } from '../core/models';
import { CartService } from '../core/services/cart.service';
import { LiveService } from '../core/services/live.service';
import { PhotoDirective } from './photo.directive';
import { TranslatePipe } from '../core/i18n/t.pipe';

/** A product with its photo, price and a one-tap "add to bag". Put it on a dark background with class="on-dark". */
@Component({
  selector: 'app-product-tile',
  standalone: true,
  imports: [CurrencyPipe, PhotoDirective, RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = product();
    <div class="shot">
      <a [routerLink]="['/products', p.slug]" tabindex="-1" aria-hidden="true">
        @if (p.primaryImageUrl && !broken()) { <img [photo]="p.primaryImageUrl" sizes="(max-width: 860px) 50vw, 300px" [alt]="p.name" loading="lazy" (error)="broken.set(true)" /> } @else { <b>{{ p.name[0] }}</b> }
      </a>
      @if (off()) { <span class="off">−{{ off() }}%</span> }
      @if (p.stockQuantity < 1) { <span class="gone">Sold out</span> }
      @else if (p.variants?.length) { <a class="add" [routerLink]="['/products', p.slug]" [attr.aria-label]="('home.choose' | t) + ': ' + p.name">{{ 'home.choose' | t }}</a> } @else {
      <button type="button" class="add" [class.done]="state() === 'added'" [disabled]="state() === 'adding'" (click)="add()" [attr.aria-label]="('home.addNamed' | t:{ name: p.name })">
        @if (state() === 'added') { <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>{{ 'home.added' | t }} }
        @else { <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>{{ 'home.add' | t }} }
      </button> }
    </div>
    <a class="name" [routerLink]="['/products', p.slug]">{{ p.name }}</a>
    <p class="price"><span>@if (p.priceVaries) { {{ 'home.from' | t }}&ngsp; }{{ p.effectivePrice | currency }}</span>@if (off()) { <s>{{ p.price | currency }}</s> }
      @if (p.reviewCount > 0) { <span class="stars"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.2L12 17.1l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z"/></svg>{{ p.averageRating.toFixed(1) }}</span> }</p>
    <p class="msg" role="status">{{ error() }}</p>`,
  styles: [`
    :host{display:block;min-width:0}p{margin:0}
    .shot{position:relative;aspect-ratio:4/5;overflow:hidden;border-radius:14px;background:#e6eae0}
    .shot a:not(.add){display:grid;place-items:center;height:100%}.shot a.add{padding:0 16px}.shot b{font-size:56px;font-weight:500;color:var(--brand)}
    img{width:100%;height:100%;object-fit:cover;transition:transform .6s cubic-bezier(.2,.8,.2,1)}:host(:hover) img{transform:scale(1.04)}
    .off{position:absolute;top:12px;inset-inline-start:12px;padding:3px 9px;border-radius:99px;background:#a9432f;color:#fff;font-size:12.5px;font-weight:700}
    .gone{position:absolute;bottom:12px;inset-inline-end:12px;padding:10px 16px;border-radius:99px;background:#fff;color:#4a524b;font-size:13.5px;font-weight:650}
    .add{position:absolute;bottom:12px;inset-inline-end:12px;display:inline-flex;align-items:center;gap:6px;height:44px;padding:0 16px 0 12px;border:0;border-radius:99px;background:#fff;color:var(--ink);font-size:13.5px;font-weight:650;box-shadow:0 4px 16px rgba(20,28,22,.18);transition:background .2s,color .2s}
    .add svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
    .add:hover,.add.done{background:var(--brand);color:#fff}
    .name{display:block;margin-top:13px;font-size:15px;font-weight:600;line-height:1.35}.name:hover{text-decoration:underline;text-underline-offset:3px}
    .price{display:flex;align-items:center;gap:8px;margin-top:3px;font-size:14.5px;font-variant-numeric:tabular-nums}.price s{color:#6b7267}
    .stars{display:inline-flex;align-items:center;gap:4px;margin-inline-start:auto;font-size:13px;color:#5a6157}.stars svg{width:14px;height:14px;fill:#c08a2b}
    .msg:not(:empty){margin-top:4px;color:var(--danger);font-size:13px}
    :host(.on-dark) .price s,:host(.on-dark) .stars{color:#c3cfc3}:host(.on-dark) .stars svg{fill:#e8bd6a}:host(.on-dark) .msg{color:#ffc9bd}
    @media(prefers-reduced-motion:reduce){img{transition:none}}
  `]
})
export class ProductTileComponent {
  private cart = inject(CartService);
  private live = inject(LiveService);
  readonly item = input.required<Product>({ alias: 'product' });
  /** With the price and stock of this moment. */
  readonly product = computed(() => this.live.current(this.item()));
  broken = signal(false);
  state = signal<'idle' | 'adding' | 'added'>('idle');
  error = signal('');
  off = computed(() => { const p = this.product(); return p.effectivePrice < p.price ? Math.round((1 - p.effectivePrice / p.price) * 100) : 0; });

  add() {
    this.state.set('adding'); this.error.set('');
    this.cart.add(this.product().id, 1).subscribe({
      next: () => { this.state.set('added'); setTimeout(() => this.state.set('idle'), 2200); },
      error: e => { this.state.set('idle'); this.error.set(e?.error?.message || e?.message || 'We couldn’t add this item. Please try again.'); }
    });
  }
}
