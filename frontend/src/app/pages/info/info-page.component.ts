import { ChangeDetectionStrategy, Component, LOCALE_ID, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { CURRENCIES, StoreSettingsService, moneyText } from '../../core/services/store-settings.service';
import { SITE } from '../../core/site.config';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { SeoService } from '../../shared/seo.service';
import { NotFoundComponent } from '../not-found/not-found.component';
import { INFO_PAGES } from './info-content';

/** Help and legal pages (/help/:page, /legal/:page) with a sidebar of related pages. */
@Component({
  selector: 'app-info-page',
  standalone: true,
  imports: [RouterLink, BreadcrumbsComponent, NotFoundComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (page(); as p) {
      <app-breadcrumbs [items]="[{ label: p.eyebrow }, { label: p.title }]" />
      <div class="info">
        <aside class="side" aria-label="Help and policies">
          <span class="side-title">Help</span>
          @for (l of helpLinks; track l.path) { <a [routerLink]="'/' + l.path" [class.on]="key() === l.path">{{ l.label }}</a> }
          <a routerLink="/contact">Contact us</a>
          <span class="side-title">Legal</span>
          @for (l of legalLinks; track l.path) { <a [routerLink]="'/' + l.path" [class.on]="key() === l.path">{{ l.label }}</a> }
        </aside>
        <article class="body">
          <span class="eyebrow">{{ p.eyebrow }}</span>
          <h1>{{ p.title }}</h1>
          <p class="intro">{{ fill(p.intro) }}</p>
          @if (p.legal && auth.isAdmin) { <p class="admin-note">Admin: this is template wording. Have it reviewed for your business and region, then edit <code>pages/info/info-content.ts</code>.</p> }
          @for (sec of p.sections; track $index) {
            <section>
              @if (sec.heading) { <h2>{{ sec.heading }}</h2> }
              @for (para of sec.body; track $index) { <p>{{ fill(para) }}</p> }
            </section>
          }
          @if (p.faq) {
            <div class="faq">
              @for (f of p.faq; track f.q; let i = $index) {
                <details [open]="i === 0"><summary>{{ f.q }}</summary><p>{{ f.a }}</p></details>
              }
            </div>
          }
          <div class="still">
            <strong>Still need help?</strong>
            <span>Email <a [href]="'mailto:' + site.supportEmail">{{ site.supportEmail }}</a> or call {{ site.supportPhone }} ({{ site.supportHours }}).</span>
          </div>
        </article>
      </div>
    } @else { <app-not-found /> }
  `,
  styleUrl: './info-page.component.css'
})
export class InfoPageComponent {
  private route = inject(ActivatedRoute);
  private seo = inject(SeoService);
  private store = inject(StoreSettingsService);
  private locale = inject(LOCALE_ID);
  auth = inject(AuthService);

  private money = (v: number) => moneyText(v, this.store.settings().currency, this.locale);

  /** Fills delivery/currency tokens in the copy from Studio → Settings (see info-content.ts). */
  fill(text: string): string {
    const s = this.store.settings();
    const currencyName = CURRENCIES.find(c => c.code === s.currency.toUpperCase())?.name ?? s.currency;
    const freeDeliveryNote = s.freeShippingThreshold != null && !s.deliveryByArea ? ` Delivery is free on orders over ${this.money(s.freeShippingThreshold)}.` : '';
    const deliveryCosts = s.deliveryByArea ? 'What delivery costs depends on your area. Enter your address at checkout to see the price and the expected date before you order.'
      : s.freeShippingThreshold != null
      ? `Orders over ${this.money(s.freeShippingThreshold)} ship free. Otherwise, standard delivery is a flat ${this.money(s.shippingFlatRate)}.`
      : `Standard delivery is a flat ${this.money(s.shippingFlatRate)} on every order.`;
    return text.replace('{freeDeliveryNote}', freeDeliveryNote).replace('{deliveryCosts}', deliveryCosts).replace('{currencyName}', currencyName);
  }
  readonly site = SITE;
  readonly helpLinks = ['shipping', 'returns', 'faq', 'accessibility'].map(k => ({ path: 'help/' + k, label: INFO_PAGES['help/' + k].title }));
  readonly legalLinks = ['privacy', 'terms', 'cookies'].map(k => ({ path: 'legal/' + k, label: INFO_PAGES['legal/' + k].title }));
  key = toSignal(this.route.url.pipe(map(() => `${this.route.snapshot.data['section']}/${this.route.snapshot.paramMap.get('page')}`)), { initialValue: '' });
  page = computed(() => {
    const p = INFO_PAGES[this.key()];
    if (p) this.seo.set({ title: p.title, description: this.fill(p.intro) });
    return p ?? null;
  });
}
