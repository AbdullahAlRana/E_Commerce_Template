import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SeoService } from '../../shared/seo.service';

/** Shown for unknown URLs instead of silently sending people to the home page. */
@Component({
  selector: 'app-not-found',
  standalone: true,
  imports: [RouterLink, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="nf">
      <span class="nf-code" aria-hidden="true">404</span>
      <span class="eyebrow">Page not found</span>
      <h1>We couldn’t find that page.</h1>
      <p>The link may be old, or the page may have moved. Try a search, or head back to the shop.</p>
      <form class="nf-search" (ngSubmit)="search()" role="search">
        <input class="field" name="q" [(ngModel)]="q" placeholder="Search the collection" aria-label="Search products" type="search" />
        <button class="button-primary" type="submit">Search</button>
      </form>
      <div class="nf-links"><a routerLink="/" class="button-secondary">Home</a><a routerLink="/products" class="button-secondary">Shop all</a><a routerLink="/account/orders" class="button-secondary">Your orders</a></div>
    </section>`,
  styles: [`
    .nf { max-width: 560px; margin: 40px auto 20px; text-align: center; }
    .nf-code { display: block; font-size: clamp(72px, 14vw, 128px); font-weight: 800; letter-spacing: -.06em; line-height: 1; color: var(--accent); }
    .nf h1 { margin: 10px 0 10px; }
    .nf p { color: var(--muted); }
    .nf-search { display: flex; gap: 8px; margin: 24px 0 18px; }
    .nf-search .field { flex: 1; }
    .nf-links { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; }
  `]
})
export class NotFoundComponent {
  private router = inject(Router);
  q = '';
  constructor() { const seo = inject(SeoService); seo.set({ title: 'Page not found', noindex: true }); seo.notFound(); }
  search() { this.router.navigate(['/products'], { queryParams: { search: this.q.trim() || null } }); }
}
