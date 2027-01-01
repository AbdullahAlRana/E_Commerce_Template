import { ChangeDetectionStrategy, Component, LOCALE_ID, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { CURRENCIES, DEFAULT_STORE_SETTINGS, StoreSettings, StoreSettingsService, currencySymbol } from '../../../core/services/store-settings.service';
import { I18nService } from '../../../core/i18n/i18n.service';
import { TranslatePipe } from '../../../core/i18n/t.pipe';
import { LANGUAGES } from '../../../core/i18n/languages';
import { ToastService } from '../ui/feedback';
import { IconComponent } from '../ui/icon.component';

const CONTACT_FIELDS = ['legalName', 'supportEmail', 'supportPhone', 'supportHours', 'address', 'instagram', 'facebook', 'pinterest', 'tikTok'] as const;

@Component({
  selector: 'app-admin-settings', standalone: true,
  imports: [FormsModule, DatePipe, TranslatePipe, IconComponent],
  templateUrl: './admin-settings.component.html', styleUrl: './admin-settings.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AdminSettingsComponent implements OnInit {
  private http = inject(HttpClient);
  private store = inject(StoreSettingsService);
  private toast = inject(ToastService);
  readonly i18n = inject(I18nService);
  readonly locale = inject(LOCALE_ID);
  readonly languages = LANGUAGES;
  readonly currencies = CURRENCIES;

  original = signal<StoreSettings>(this.store.settings());
  form = signal<StoreSettings>({ ...this.store.settings() });
  loading = signal(true);
  saving = signal(false);
  freeShippingOn = signal(this.store.settings().freeShippingThreshold != null);
  deviceLanguage = signal<string>(this.i18n.deviceOverride ?? '');

  /** Field-by-field comparison (JSON key order would make this unreliable). */
  dirty = computed(() => {
    const a = this.payload(); const b = this.normalize(this.original());
    return a.storeName !== b.storeName || a.currency !== b.currency || a.language !== b.language
      || a.taxRate !== b.taxRate || a.taxLabel !== b.taxLabel || a.shippingFlatRate !== b.shippingFlatRate
      || a.freeShippingThreshold !== b.freeShippingThreshold || a.loyaltySpendPerPoint !== b.loyaltySpendPerPoint
      || a.loyaltyPointValue !== b.loyaltyPointValue || a.posMaxCashierDiscountPercent !== b.posMaxCashierDiscountPercent || a.posCashierCanRefund !== b.posCashierCanRefund
      || a.lowStockThreshold !== b.lowStockThreshold || a.receiptFooter !== b.receiptFooter
      || a.bagReminderHours !== b.bagReminderHours || a.bagReminderSms !== b.bagReminderSms || a.requireStaffTwoStep !== b.requireStaffTwoStep
      || CONTACT_FIELDS.some(k => a[k] !== b[k]);
  });
  taxPercent = computed(() => Math.round(this.form().taxRate * 10000) / 100);
  symbol = computed(() => currencySymbol(this.form().currency, this.locale));
  storeLanguageName = computed(() => LANGUAGES.find(l => l.code === this.original().language)?.native ?? 'English');
  /** Example order showing how tax and delivery rules combine. */
  example = computed(() => {
    const f = this.form(); const subtotal = 80;
    const shipping = this.freeShippingOn() && f.freeShippingThreshold != null && subtotal > f.freeShippingThreshold ? 0 : f.shippingFlatRate;
    const tax = Math.round(subtotal * f.taxRate * 100) / 100;
    return { subtotal, shipping, tax, total: subtotal + shipping + tax };
  });

  async ngOnInit() {
    try {
      const s = await firstValueFrom(this.http.get<StoreSettings>(`${environment.apiUrl}/settings`));
      const merged = { ...DEFAULT_STORE_SETTINGS, ...s };
      this.original.set(merged); this.form.set({ ...merged }); this.freeShippingOn.set(merged.freeShippingThreshold != null);
    } catch (e) { this.toast.error(e, this.i18n.t('settings.loadError')); }
    finally { this.loading.set(false); }
  }

  patch(p: Partial<StoreSettings>) { this.form.update(f => ({ ...f, ...p })); }
  setLink(key: 'instagram' | 'facebook' | 'pinterest' | 'tikTok', url: string) { this.patch({ [key]: url }); }
  setTaxPercent(v: number) { this.patch({ taxRate: Math.min(100, Math.max(0, Number(v) || 0)) / 100 }); }
  readonly socials = [{ key: 'instagram', label: 'Instagram' }, { key: 'facebook', label: 'Facebook' }, { key: 'pinterest', label: 'Pinterest' }, { key: 'tikTok', label: 'TikTok' }] as const;
  readonly reminderHours = [0, 1, 2, 4, 8, 24, 48];
  toggleFreeShipping() {
    const on = !this.freeShippingOn(); this.freeShippingOn.set(on);
    if (on && this.form().freeShippingThreshold == null) this.patch({ freeShippingThreshold: 100 });
  }
  money(v: number, currency = this.form().currency) {
    try { return new Intl.NumberFormat(this.locale, { style: 'currency', currency }).format(v); } catch { return `${v.toFixed(2)} ${currency}`; }
  }
  reset() { this.form.set({ ...this.original() }); this.freeShippingOn.set(this.original().freeShippingThreshold != null); }

  private normalize(s: StoreSettings): StoreSettings {
    return { ...s, currency: s.currency.toUpperCase(), receiptFooter: s.receiptFooter?.trim() || null, updatedAt: undefined,
      ...Object.fromEntries(CONTACT_FIELDS.map(k => [k, s[k]?.trim() || null])) };
  }
  private payload(): StoreSettings {
    const f = this.form();
    return this.normalize({ ...f, freeShippingThreshold: this.freeShippingOn() ? (f.freeShippingThreshold ?? 0) : null });
  }

  async save() {
    if (this.saving() || !this.dirty()) return;
    // Same rules the API enforces, checked here so typos fail with a clear message instead of a 400.
    const p = this.payload();
    const valid = p.storeName.trim().length > 0 && p.taxLabel.trim().length > 0
      && p.shippingFlatRate >= 0 && (p.freeShippingThreshold == null || p.freeShippingThreshold >= 0)
      && p.loyaltySpendPerPoint > 0 && p.loyaltyPointValue >= 0 && p.posMaxCashierDiscountPercent >= 0 && p.posMaxCashierDiscountPercent <= 100 && Number.isInteger(p.lowStockThreshold) && p.lowStockThreshold >= 0;
    if (!valid) { this.toast.error(null, this.i18n.t('settings.invalid')); return; }
    const wrong = p.supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.supportEmail) ? 'Enter a valid support email address.'
      : p.supportPhone && !/^[0-9+() .\-]*$/.test(p.supportPhone) ? 'A phone number can have digits, spaces, +, - and brackets.'
      : this.socials.some(x => p[x.key] && !/^https:\/\/\S+$/.test(p[x.key]!)) ? 'Social links must start with https://' : '';
    if (wrong) { this.toast.error(null, wrong); return; }
    this.saving.set(true);
    const before = this.original();
    try {
      const saved = await this.store.save(p);
      this.original.set(saved); this.form.set({ ...saved }); this.freeShippingOn.set(saved.freeShippingThreshold != null);
      const needsReload = saved.currency !== before.currency || (saved.language !== before.language && !this.i18n.deviceOverride);
      if (needsReload) { this.toast.success(this.i18n.t('settings.savedReload')); setTimeout(() => location.reload(), 900); }
      else this.toast.success(this.i18n.t('settings.saved'));
    } catch (e) { this.toast.error(e); }
    finally { this.saving.set(false); }
  }

  applyDeviceLanguage(code: string) { this.deviceLanguage.set(code); this.i18n.useOnThisDevice(code || null); }
}
