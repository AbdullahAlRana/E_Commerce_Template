import { Injectable, InjectionToken, inject, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface StoreSettings {
  storeName: string;
  currency: string;
  language: string;
  taxRate: number;
  taxLabel: string;
  shippingFlatRate: number;
  freeShippingThreshold: number | null;
  /** Delivery areas are set up, so what delivery costs depends on the address. */
  deliveryByArea?: boolean;
  loyaltySpendPerPoint: number;
  loyaltyPointValue: number;
  posMaxCashierDiscountPercent: number;
  posCashierCanRefund: boolean;
  lowStockThreshold: number;
  /** Hours before a forgotten bag is mentioned by email; 0 turns it off. */
  bagReminderHours: number;
  bagReminderSms: boolean;
  requireStaffTwoStep: boolean;
  receiptFooter: string | null;
  // How shoppers reach the store. Empty ones aren't shown.
  legalName: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
  supportHours: string | null;
  address: string | null;
  instagram: string | null;
  facebook: string | null;
  pinterest: string | null;
  tikTok: string | null;
  updatedAt?: string;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Everyday', currency: 'USD', language: 'en', taxRate: 0.1, taxLabel: 'Tax',
  shippingFlatRate: 10, freeShippingThreshold: 100, loyaltySpendPerPoint: 100,
  loyaltyPointValue: 0, posMaxCashierDiscountPercent: 0, posCashierCanRefund: false, lowStockThreshold: 5,
  receiptFooter: 'Thank you for shopping with us!',
  bagReminderHours: 0, bagReminderSms: false, requireStaffTwoStep: false,
  legalName: null, supportEmail: null, supportPhone: null, supportHours: null, address: null, instagram: null, facebook: null, pinterest: null, tikTok: null
};

const CACHE_KEY = 'store.settings';

/** Settings resolved in main.ts before bootstrap, so LOCALE_ID and the default currency are right from the first render. */
export const INITIAL_STORE_SETTINGS = new InjectionToken<StoreSettings>('INITIAL_STORE_SETTINGS');

/** Fetches settings before Angular starts. Falls back to the last cached copy, then defaults, so the app still opens offline. */
export async function preloadStoreSettings(timeoutMs = 4000): Promise<StoreSettings> {
  const cached = readCache();
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`${environment.apiUrl}/settings`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(String(res.status));
    const fresh = { ...DEFAULT_STORE_SETTINGS, ...(await res.json()) } as StoreSettings;
    localStorage.setItem(CACHE_KEY, JSON.stringify(fresh));
    return fresh;
  } catch {
    return cached ?? DEFAULT_STORE_SETTINGS;
  }
}

function readCache(): StoreSettings | null {
  try { const raw = localStorage.getItem(CACHE_KEY); return raw ? { ...DEFAULT_STORE_SETTINGS, ...JSON.parse(raw) } : null; } catch { return null; }
}

@Injectable({ providedIn: 'root' })
export class StoreSettingsService {
  private http = inject(HttpClient);
  readonly settings = signal<StoreSettings>(inject(INITIAL_STORE_SETTINGS, { optional: true }) ?? readCache() ?? DEFAULT_STORE_SETTINGS);
  readonly currency = computed(() => this.settings().currency);
  readonly currencySymbol = computed(() => currencySymbol(this.settings().currency));
  /** How to reach the store, ready to show. Anything not filled in under Studio → Settings is empty. */
  readonly contact = computed(() => contactOf(this.settings()));

  /** What delivery costs where no delivery area says otherwise. */
  shippingFor(subtotal: number) {
    const s = this.settings();
    return s.freeShippingThreshold != null && subtotal > s.freeShippingThreshold ? 0 : s.shippingFlatRate;
  }
  taxFor(taxable: number) { return Math.round(Math.max(0, taxable) * this.settings().taxRate * 100) / 100; }

  async save(next: StoreSettings) {
    return this.apply(await firstValueFrom(this.http.put<StoreSettings>(`${environment.apiUrl}/settings`, next)));
  }

  /** Use settings that were just read from the API and keep them for offline starts. */
  apply(saved: StoreSettings) {
    const merged = { ...DEFAULT_STORE_SETTINGS, ...saved };
    this.settings.set(merged);
    localStorage.setItem(CACHE_KEY, JSON.stringify(merged));
    return merged;
  }
}

/** Money for running text: "$100" for whole amounts, "$49.50" otherwise, so the amount shown is never rounded. */
/** How to reach the store, ready to show. Anything the store hasn't filled in is empty. */
export function contactOf(s: StoreSettings) {
  const phone = s.supportPhone ?? '';
  return {
    name: s.legalName || s.storeName, email: s.supportEmail ?? '', phone, tel: 'tel:' + phone.replace(/[^\d+]/g, ''), hours: s.supportHours ?? '', address: s.address ?? '',
    social: ([['instagram', s.instagram], ['facebook', s.facebook], ['pinterest', s.pinterest], ['tiktok', s.tikTok]] as const).flatMap(([name, url]) => url ? [{ name, url }] : [])
  };
}

export function moneyText(value: number, currency: string, locale?: string) {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, ...(Number.isInteger(value) ? { maximumFractionDigits: 0 } : {}) }).format(value);
  } catch { return `${value} ${currency}`; }
}

export function currencySymbol(code: string, locale?: string) {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0).find(p => p.type === 'currency')?.value ?? code;
  } catch { return code; }
}

/** Currencies offered in the settings picker (any ISO 4217 code is accepted by the API). */
export const CURRENCIES: { code: string; name: string }[] = [
  { code: 'USD', name: 'US Dollar' }, { code: 'EUR', name: 'Euro' }, { code: 'GBP', name: 'British Pound' },
  { code: 'BDT', name: 'Bangladeshi Taka' }, { code: 'INR', name: 'Indian Rupee' }, { code: 'PKR', name: 'Pakistani Rupee' },
  { code: 'AED', name: 'UAE Dirham' }, { code: 'SAR', name: 'Saudi Riyal' }, { code: 'QAR', name: 'Qatari Riyal' },
  { code: 'MYR', name: 'Malaysian Ringgit' }, { code: 'SGD', name: 'Singapore Dollar' }, { code: 'JPY', name: 'Japanese Yen' },
  { code: 'CNY', name: 'Chinese Yuan' }, { code: 'AUD', name: 'Australian Dollar' }, { code: 'CAD', name: 'Canadian Dollar' },
  { code: 'CHF', name: 'Swiss Franc' }, { code: 'TRY', name: 'Turkish Lira' }, { code: 'NGN', name: 'Nigerian Naira' },
  { code: 'ZAR', name: 'South African Rand' }, { code: 'BRL', name: 'Brazilian Real' }, { code: 'MXN', name: 'Mexican Peso' }
];
