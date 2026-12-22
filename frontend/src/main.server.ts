import 'zone.js/node';
import { DEFAULT_CURRENCY_CODE, LOCALE_ID } from '@angular/core';
import { BootstrapContext, bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { config } from './app/app.config.server';
import { DEFAULT_STORE_SETTINGS, INITIAL_STORE_SETTINGS, StoreSettings } from './app/core/services/store-settings.service';
import { registerLocale, resolveLanguage } from './app/core/i18n/languages';
import { loadTranslations } from './app/core/i18n/translations';
import { API_URL } from './server.config';

let cached: { settings: StoreSettings; until: number } | null = null;

/** Store settings, re-read at most once a minute. Keeps the last known ones when the API is briefly away. */
async function storeSettings(): Promise<StoreSettings> {
  if (cached && cached.until > Date.now()) return cached.settings;
  try {
    const res = await fetch(`${API_URL}/api/settings`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(String(res.status));
    cached = { settings: { ...DEFAULT_STORE_SETTINGS, ...(await res.json()) }, until: Date.now() + 60_000 };
    return cached.settings;
  } catch {
    return cached?.settings ?? DEFAULT_STORE_SETTINGS;
  }
}

export default async function bootstrap(context: BootstrapContext) {
  const settings = await storeSettings();
  const language = resolveLanguage(settings.language);
  await Promise.all([registerLocale(language.code), loadTranslations(language.code)]);
  return bootstrapApplication(App, {
    ...config,
    providers: [
      ...config.providers,
      { provide: INITIAL_STORE_SETTINGS, useValue: settings },
      { provide: LOCALE_ID, useValue: language.code },
      { provide: DEFAULT_CURRENCY_CODE, useValue: settings.currency }
    ]
  }, context);
}
