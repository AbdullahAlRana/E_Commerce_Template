import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { environment } from '../../environments/environment';
import { CategoryLinkPipe } from './category-link';
import { CategoryNode } from '../core/models';
import { SITE } from '../core/site.config';
import { I18nService } from '../core/i18n/i18n.service';
import { TranslatePipe } from '../core/i18n/t.pipe';
import { StoreSettingsService } from '../core/services/store-settings.service';
import { LANGUAGES } from '../core/i18n/languages';

const SOCIAL_ICONS: Record<string, string> = {
  instagram: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zm5 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm5.5-1.5h.01',
  facebook: 'M14 9h3V5h-3a4 4 0 0 0-4 4v2H7v4h3v6h4v-6h3l1-4h-4V9a1 1 0 0 1 1-1z',
  pinterest: 'M12 3a9 9 0 0 0-3.3 17.4c-.1-.8-.1-2 .1-2.8l1.2-5s-.3-.6-.3-1.5c0-1.4.8-2.5 1.8-2.5.9 0 1.3.6 1.3 1.4 0 .9-.5 2.2-.8 3.4-.2 1 .5 1.9 1.6 1.9 1.9 0 3.3-2 3.3-4.9 0-2.5-1.8-4.3-4.4-4.3-3 0-4.8 2.3-4.8 4.6 0 .9.3 1.9.8 2.4.1.1.1.2.1.3l-.3 1.2c0 .2-.2.3-.4.2-1.4-.6-2.2-2.6-2.2-4.2 0-3.4 2.5-6.6 7.2-6.6 3.8 0 6.7 2.7 6.7 6.3 0 3.7-2.4 6.8-5.6 6.8-1.1 0-2.2-.6-2.5-1.3l-.7 2.6c-.2.9-.9 2.1-1.4 2.8A9 9 0 1 0 12 3z',
  tiktok: 'M15 3c.4 2.2 1.8 3.7 4 4v3a7 7 0 0 1-4-1.3V15a6 6 0 1 1-6-6v3.2a2.8 2.8 0 1 0 2.8 2.8V3H15z'
};

/** Storefront footer: newsletter, shop/help/company links, contact, payments, legal. */
@Component({
  selector: 'app-site-footer',
  standalone: true,
  imports: [FormsModule, RouterLink, TranslatePipe, CurrencyPipe, CategoryLinkPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './site-footer.component.html',
  styleUrl: './site-footer.component.css'
})
export class SiteFooterComponent {
  categories = input<CategoryNode[]>([]);
  private http = inject(HttpClient);
  readonly site = SITE;
  readonly i18n = inject(I18nService);
  /** Delivery settings from Studio → Settings, for the promises strip. */
  readonly settings = inject(StoreSettingsService).settings;
  readonly storeLanguage = LANGUAGES.find(l => l.code === inject(StoreSettingsService).settings().language)?.native ?? 'English';
  readonly year = new Date().getFullYear();
  readonly tel = 'tel:' + SITE.supportPhone.replace(/[^\d+]/g, '');
  readonly socials = Object.entries(SITE.social).filter(([, url]) => !!url).map(([name, url]) => ({ name, url, path: SOCIAL_ICONS[name] }));

  email = '';
  consent = false;
  status = signal<'idle' | 'sending' | 'done' | 'error'>('idle');
  message = signal('');
  /** Which column is expanded on phones (columns collapse into an accordion). */
  openCol = signal<string | null>(null);

  subscribe() {
    const email = this.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { this.status.set('error'); this.message.set('Enter a valid email address.'); return; }
    if (!this.consent) { this.status.set('error'); this.message.set('Please tick the box to agree to receive emails.'); return; }
    this.status.set('sending'); this.message.set('');
    this.http.post<{ message: string }>(`${environment.apiUrl}/newsletter`, { email, source: 'footer' }).subscribe({
      next: r => { this.status.set('done'); this.message.set(r.message); this.email = ''; this.consent = false; },
      error: e => { this.status.set('error'); this.message.set(e?.status === 429 ? 'Too many attempts. Please try again in a few minutes.' : e?.error?.message || 'We couldn’t sign you up right now. Please try again.'); }
    });
  }
  toggle(col: string) { this.openCol.set(this.openCol() === col ? null : col); }
  toTop() { scrollTo({ top: 0, behavior: 'smooth' }); }
}
